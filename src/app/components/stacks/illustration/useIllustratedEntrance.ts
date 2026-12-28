import { type RefObject, useLayoutEffect, useRef, useState } from "react";

import {
  type EntranceArtwork,
  lateEntranceArtwork,
  prepareEntranceArtwork,
  waitForEntranceStage,
} from "./entranceArtwork";

export type IllustratedEntrancePhase =
  | "shelf"
  | "items"
  | "placing"
  | "complete";
export const ILLUSTRATED_ENTRANCE = {
  assetWaitMs: 2000,
  emptyMs: 180,
  itemMs: 320,
  itemStepMs: 90,
  maxStaggerMs: 1500,
  placementMs: 620,
  nameMs: 850,
  /** Once the room is ready, the most each remaining stage may still take. */
  hurryMs: 360,
} as const;

/** An item this close to its start may already be on screen by the time a new
 * schedule reaches the compositor. */
const HURRY_LEAD_MS = 120;
/** A hurried prop still fades this long. Faster reads as popping in. */
const HURRY_ITEM_MS = 240;

/** Bring the props still waiting for their turn in together, the last within
 * `hurryMs`. One that has started, or is about to, keeps its own timing: a new
 * one could take it back to invisible for a few frames. */
function hurryItems(items: Iterable<Animation>) {
  const waiting = [...items].flatMap((animation) => {
    const delay = animation.effect?.getComputedTiming().delay ?? 0;
    const wait = delay - Number(animation.currentTime ?? 0);
    return animation.playState !== "finished" && wait > HURRY_LEAD_MS
      ? [{ animation, wait }]
      : [];
  });
  const last = Math.max(...waiting.map(({ wait }) => wait));
  const spread = ILLUSTRATED_ENTRANCE.hurryMs - HURRY_ITEM_MS;
  for (const { animation, wait } of waiting) {
    animation.effect?.updateTiming({
      delay: Math.min(wait, (wait / last) * spread),
      duration: HURRY_ITEM_MS,
      easing: "ease-out",
    });
    // Played from a pause, it starts on the frame that first shows it, however
    // long the room holds the main thread before that.
    // A hidden tab has paused it already, and resumes it later.
    const held = animation.playState === "paused";
    animation.pause();
    animation.currentTime = 0;
    if (!held) animation.play();
  }
}

/** Speed the shelf's and the name's moves up together, so the slower ends
 * within `hurryMs`. */
function hurryPlacement(animations: Iterable<Animation>) {
  const moves = [...animations].filter(
    (animation) =>
      typeof animation.updatePlaybackRate === "function" &&
      animation.playState !== "finished",
  );
  const remaining = moves.map(
    (animation) =>
      Number(animation.effect?.getComputedTiming().endTime ?? 0) -
      Number(animation.currentTime ?? 0),
  );
  const rate = Math.max(...remaining) / ILLUSTRATED_ENTRANCE.hurryMs;
  if (rate <= 1) return;
  for (const animation of moves)
    if (animation.playbackRate < rate) animation.updatePlaybackRate(rate);
}

/** One assembly per resident room. Input can settle it immediately without
 * consuming the visitor's gesture. Once the room is ready (`hurry`), whatever
 * is left plays out within `hurryMs` per stage: the owner's trade, the room
 * as soon as it is ready over one full-length read of the drawing
 * (docs/plans/room-boot-speed.md). */
export function useIllustratedEntrance(
  enabled: boolean,
  root: RefObject<HTMLElement | null>,
  identity: string,
  skip = false,
  hurry = false,
) {
  const [phase, setPhase] = useState<IllustratedEntrancePhase>("shelf");
  const completed = useRef(false);
  const hurryRef = useRef(hurry);
  const running = useRef<{ hurry?: () => void } | null>(null);
  // Declared before the entrance's own effect, so the ref is current when it
  // starts in the same commit.
  useLayoutEffect(() => {
    hurryRef.current = hurry;
    if (!hurry) return;
    // The room's last setup often holds the main thread right here, and the
    // animation clock stands still with it. The next frame has a fresh one.
    const frame = requestAnimationFrame(() => running.current?.hurry?.());
    return () => cancelAnimationFrame(frame);
  }, [hurry]);
  useLayoutEffect(() => {
    if (!enabled || completed.current || skip) {
      if (skip) completed.current = true;
      if (completed.current) setPhase("complete");
      return;
    }
    const container = root.current;
    if (!container) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const controller = new AbortController();
    const { signal } = controller;
    const preparation = new AbortController();
    const animations = new Set<Animation>();
    const stageHurry: { hurry?: () => void } = {};
    running.current = stageHurry;
    let disposeArtwork: (() => void) | undefined;
    let started = false;
    let preparationTimer = 0;
    let remainingWait: number = ILLUSTRATED_ENTRANCE.assetWaitMs;
    let waitStarted = performance.now();
    const events = ["pointerdown", "touchstart", "wheel", "keydown"] as const;
    const finish = () => {
      if (signal.aborted) return;
      completed.current = true;
      stop();
      setPhase("complete");
    };
    const onMotionChange = () => {
      if (motion.matches) finish();
    };
    const armPreparationTimeout = () => {
      waitStarted = performance.now();
      preparationTimer = window.setTimeout(
        () => preparation.abort(),
        Math.max(1, remainingWait),
      );
    };
    const onVisibility = () => {
      for (const animation of animations) {
        if (document.hidden && animation.playState === "running")
          animation.pause();
        else if (!document.hidden && animation.playState === "paused")
          animation.play();
      }
      if (started) return;
      if (document.hidden) {
        window.clearTimeout(preparationTimer);
        remainingWait -= performance.now() - waitStarted;
      } else armPreparationTimeout();
    };
    const stop = () => {
      controller.abort();
      preparation.abort();
      window.clearTimeout(preparationTimer);
      for (const animation of animations) animation.cancel();
      animations.clear();
      // A skipped entrance stays skipped when the room becomes ready later.
      stageHurry.hurry = undefined;
      disposeArtwork?.();
      events.forEach((event) =>
        window.removeEventListener(event, finish, true),
      );
      window.removeEventListener("resize", finish);
      window.removeEventListener("popstate", finish);
      window.removeEventListener("hashchange", finish);
      document.removeEventListener("visibilitychange", onVisibility);
      motion.removeEventListener("change", onMotionChange);
    };
    const animate = (
      element: Element,
      frames: Keyframe[],
      options: KeyframeAnimationOptions,
    ) => {
      const animation = element.animate(frames, options);
      animations.add(animation);
      if (document.hidden) animation.pause();
      return animation;
    };
    setPhase("shelf");
    events.forEach((event) =>
      window.addEventListener(event, finish, { capture: true, passive: true }),
    );
    window.addEventListener("resize", finish);
    window.addEventListener("popstate", finish);
    window.addEventListener("hashchange", finish);
    document.addEventListener("visibilitychange", onVisibility);
    motion.addEventListener("change", onMotionChange);
    if (motion.matches || typeof Element.prototype.animate !== "function") {
      finish();
      return stop;
    }
    if (!document.hidden) armPreparationTimeout();
    void (async () => {
      const stage = await waitForEntranceStage(container, preparation.signal);
      let artwork: EntranceArtwork;
      try {
        artwork = await prepareEntranceArtwork(stage, preparation.signal);
      } catch {
        // Late or broken. The shelf still travels to its place, so the card
        // and the drawing fade in instead of replacing it in one frame.
        signal.throwIfAborted();
        artwork = lateEntranceArtwork(stage, ILLUSTRATED_ENTRANCE.itemMs);
      }
      disposeArtwork = artwork.dispose;
      if (signal.aborted) disposeArtwork();
      signal.throwIfAborted();
      window.clearTimeout(preparationTimer);
      started = true;
      const count = artwork.items.length;
      const step = Math.min(
        ILLUSTRATED_ENTRANCE.itemStepMs,
        ILLUSTRATED_ENTRANCE.maxStaggerMs / Math.max(1, count - 1),
      );
      const reveals = artwork.items.flatMap((item, index) => {
        const timing: KeyframeAnimationOptions = {
          delay: ILLUSTRATED_ENTRANCE.emptyMs + index * step,
          duration: ILLUSTRATED_ENTRANCE.itemMs,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "both",
        };
        return [
          animate(
            item,
            [
              { opacity: 0, transform: "translateY(7px) scale(0.96)" },
              { opacity: 1, transform: "none" },
            ],
            timing,
          ),
          ...artwork
            .shadowsOf(item)
            .map((shadow) =>
              animate(shadow, [{ opacity: 0 }, { opacity: 1 }], timing),
            ),
        ];
      });
      for (const grass of artwork.grass)
        reveals.push(
          animate(grass, [{ opacity: 0 }, { opacity: 1 }], {
            duration: ILLUSTRATED_ENTRANCE.itemMs,
            easing: "ease-out",
            fill: "both",
          }),
        );
      stageHurry.hurry = () => hurryItems(reveals);
      if (hurryRef.current) stageHurry.hurry();
      setPhase("items");
      await Promise.all(reveals.map((animation) => animation.finished));
      signal.throwIfAborted();
      const initialTransform = getComputedStyle(stage).transform;
      const name = document.querySelector<HTMLElement>(".room-entry-wordmark");
      const nameArrival = name
        ? animate(
            name,
            [
              { transform: getComputedStyle(name).transform },
              { transform: "none" },
            ],
            {
              duration: ILLUSTRATED_ENTRANCE.nameMs,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "both",
            },
          )
        : null;
      const placement = animate(
        stage,
        [{ transform: initialTransform }, { transform: "none" }],
        {
          duration: ILLUSTRATED_ENTRANCE.placementMs,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "both",
        },
      );
      stageHurry.hurry = () =>
        hurryPlacement(nameArrival ? [placement, nameArrival] : [placement]);
      if (hurryRef.current) stageHurry.hurry();
      setPhase("placing");
      // The name, sheet and navigation arrive together only after every item.
      // Wait for both compositor timelines before the room may dissolve.
      await Promise.all([placement.finished, nameArrival?.finished]);
      signal.throwIfAborted();
      finish();
    })().catch(() => {
      // Entrance preparation never covers the usable reader indefinitely.
      // The ordinary decoder still owns renderer registration and failures.
      if (!signal.aborted) finish();
    });
    return () => {
      stop();
      if (running.current === stageHurry) running.current = null;
      // Shelf/theme changes and resident returns never replay a shown sequence.
      // Strict Mode's pre-start cleanup can retry.
      if (started) completed.current = true;
    };
  }, [enabled, identity, root, skip]);
  return !enabled || skip || completed.current ? "complete" : phase;
}

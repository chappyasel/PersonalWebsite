"use client";

import {
  COORDINATION_ARRIVAL_HREF,
  COORDINATION_HREF,
  CROSSING_BLOCK_ID,
  CROSSING_MARK_SCALE,
  CROSSING_TOKENS,
  type CrossingRun,
  CROSSING_TIMELINE as T,
  coordinationCrossing,
} from "../scene/coordinationCrossing";
import {
  SEA_CROSSING_MS,
  requestSeaFrame,
  tideHour,
} from "../scene/coordinationHandoff";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { CoordinationBlinkerPlate } from "./CoordinationBlinkerPlate";
import { GlassCrossing } from "./GlassCrossing";

const rgb = (color: readonly number[]) => color.join(" ");

/** The rendered water drives the logo, the floating globe and navigation. */
function ActiveOverlay({ run }: { run: CrossingRun }) {
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = stage.current;
    // The full-screen overlay catches taps, but Tab can still reach the room.
    const ui = document.querySelector(".stacks-og-ui:not([inert])");
    ui?.setAttribute("inert", "");
    let rest = 0;
    let frame = 0;
    let hold = 0;
    let finished = false;
    let cancelCapture: (() => void) | undefined;
    const arrive = (captured?: string) => {
      if (finished || coordinationCrossing.getSnapshot().run !== run) return;
      finished = true;
      cancelCapture?.();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(hold);
      if (coordinationCrossing.getSnapshot().leaveRoom) {
        const destination = new URL(COORDINATION_ARRIVAL_HREF);
        if (run.glass)
          destination.searchParams.set("tide", String(tideHour(run.startedAt)));
        if (clock?.globe) destination.searchParams.set("globe", clock.globe);
        if (captured) {
          try {
            destination.hash = captured;
            window.location.assign(destination.href);
            return;
          } catch {
            destination.hash = "#room";
          }
        }
        window.location.assign(destination.href);
        return;
      }
      rest = window.setTimeout(coordinationCrossing.finish, T.previewRest);
    };
    const clock = run.playback;
    // A pathological renderer must not block the link indefinitely. Give
    // the first frame time to start and suspend the limit in a hidden tab.
    const limitFlight = () => {
      window.clearTimeout(hold);
      if (!document.hidden && !finished)
        hold = window.setTimeout(arrive, 12000);
    };
    if (clock) {
      document.addEventListener("visibilitychange", limitFlight);
      const underlay = document.getElementById("cr-underlay");
      const sea = underlay?.querySelector("iframe");
      const origin = new URL(COORDINATION_HREF).origin;
      let seated = false;
      let sent = -1;
      let sentGlobe: string | undefined;
      let last = clock.lastFrameAt;
      let idle = 0;
      let previous = performance.now();
      const tick = () => {
        if (finished) return;
        const now = performance.now();
        // If the canvas never mounts or stops rendering, give the local
        // poster the clock. Only count frames the browser could present.
        if (last === clock.lastFrameAt && !document.hidden)
          idle += Math.min(500, now - previous);
        else idle = 0;
        previous = now;
        if (idle >= 850) clock.fallback = true;
        if (clock.fallback) {
          if (node && !node.dataset.poster) node.dataset.poster = "true";
          if (underlay) delete underlay.dataset.drawing;
          if (!document.hidden) clock.step(now);
        }
        last = clock.lastFrameAt;
        // Sample every display frame, even between slower water draws.
        // A paused CSS timeline cannot run ahead during a long browser task.
        if (!document.hidden)
          node?.style.setProperty("--cr-at", -clock.timeAt(now) + "ms");
        if (!underlay?.dataset.drawing)
          underlay?.style.setProperty("--cr-at", -clock.elapsedMs + "ms");
        if (sea?.dataset.ready) clock.seaReady(!!sea.dataset.dive, now);
        if (
          sea?.dataset.ready &&
          (sent !== clock.surfacing || sentGlobe !== clock.globe)
        ) {
          sentGlobe = clock.globe;
          sent = clock.surfacing;
          sea.contentWindow?.postMessage(
            {
              type: "cr:float",
              amount: sent,
              globe: clock.globe,
              ...(clock.diveAt !== null && { dive: true }),
            },
            origin,
          );
        }
        // The lift and turn settle at 96%. Leave the real, lit hero in
        // place before navigation. A missing reply keeps the flying face.
        if (
          !seated &&
          sea?.dataset.ready &&
          clock.elapsedMs >= SEA_CROSSING_MS * 0.96
        ) {
          seated = true;
          sea.contentWindow?.postMessage({ type: "cr:seat" }, origin);
        }
        if (clock.elapsedMs < SEA_CROSSING_MS) {
          frame = window.requestAnimationFrame(tick);
        } else if (
          sent === 1 &&
          sea?.contentWindow &&
          coordinationCrossing.getSnapshot().leaveRoom
        ) {
          cancelCapture = requestSeaFrame(sea.contentWindow, origin, arrive);
        } else arrive();
      };
      frame = window.requestAnimationFrame(() => {
        limitFlight();
        tick();
      });
    } else {
      hold = window.setTimeout(
        arrive,
        Math.max(0, run.startedAt + T.hold - performance.now()),
      );
    }
    const motion = run.glass
      ? window.matchMedia?.("(prefers-reduced-motion: reduce)")
      : undefined;
    const checkMotion = () => {
      if (motion?.matches) arrive();
    };
    motion?.addEventListener?.("change", checkMotion);
    checkMotion();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) coordinationCrossing.finish();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelCapture?.();
      ui?.removeAttribute("inert");
      window.clearTimeout(hold);
      window.clearTimeout(rest);
      document.getElementById("cr-underlay")?.style.removeProperty("--cr-at");
      document.removeEventListener("visibilitychange", limitFlight);
      motion?.removeEventListener?.("change", checkMotion);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [run]);

  const tokens = CROSSING_TOKENS[run.theme];
  const accent = rgb(tokens.accent);
  return createPortal(
    <div
      ref={stage}
      aria-hidden
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        pointerEvents: "auto",
      }}
    >
      <style>{`
        /* RoomChrome groups the corner controls in display:contents.
           Only the children of those wrappers have a box to fade. */
        .stacks-og-ui > :not(.contents),
        .stacks-og-ui > .contents > * {
          opacity: 0 !important;
          pointer-events: none !important;
          transition: opacity ${run.glass ? 420 : T.chromeFade}ms ease-out;
        }
        @keyframes coordination-crossing-appear {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .coordination-crossing-stage {
          position: absolute;
          inset: 0;
          background: rgb(${rgb(tokens.ground)});
          opacity: 0;
          animation: coordination-crossing-appear ${T.handoff}ms linear ${T.hold - T.handoff}ms forwards;
        }
        .coordination-crossing-mark {
          position: absolute;
          left: 50%;
          top: 50%;
          width: calc(12ch + 0.12em + 0.75em);
          transform: translate(-50%, -50%);
          scale: ${CROSSING_MARK_SCALE};
          white-space: nowrap;
          font: 600 clamp(32px, 8vw, 72px) / 1.5 ui-monospace, "SF Mono", Menlo, monospace;
          letter-spacing: 0.01em;
        }
        .coordination-crossing-block {
          position: relative;
          display: inline-block;
          width: 0.6em;
          height: 1.15em;
          margin-left: 0.15em;
          vertical-align: -0.2em;
          background: rgb(${accent});
        }
        .coordination-crossing-block::after {
          content: "";
          position: absolute;
          inset: 0;
          opacity: 0.74;
          box-shadow:
            0 0 0.16em rgb(${accent} / 0.8),
            0 0 0.56em rgb(${accent} / 0.46),
            0 0 1.5em rgb(${accent} / 0.22);
        }
      `}</style>
      {run.glass ? (
        <GlassCrossing frame={run.glass} hour={tideHour(run.startedAt)} />
      ) : (
        <>
          <div className="coordination-crossing-stage">
            <div className="coordination-crossing-mark">
              <span
                id={CROSSING_BLOCK_ID}
                className="coordination-crossing-block"
              />
            </div>
          </div>
          {/* Over the stage, which covers the room's plate as it fades in. */}
          <CoordinationBlinkerPlate theme={run.theme} />
        </>
      )}
    </div>,
    document.body,
  );
}

export function CoordinationCrossingOverlay() {
  const run = useSyncExternalStore(
    coordinationCrossing.subscribe,
    () => coordinationCrossing.getSnapshot().run,
    () => null,
  );
  return run ? <ActiveOverlay key={run.id} run={run} /> : null;
}

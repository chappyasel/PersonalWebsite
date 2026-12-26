"use client";

import { FIELD_NOTE_BY_ID } from "../fieldNotes/catalog";
import { subscribeFieldNoteAwards } from "../fieldNotes/progress";
import {
  type CrossingRun,
  coordinationCrossing,
} from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { BREAK_AT, CRACK_AT } from "../scene/coordinationSpill";
import { getSceneInteraction } from "../scene/interactionRegistry";
import {
  nearPropApproach,
  subscribePropApproaches,
} from "../scene/propApproachState";
import { sceneArtifactById } from "../sceneArtifacts";
import { useStacks } from "../store";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import {
  DEFAULT_COOLDOWN_MS,
  PREFETCHED_FILES,
  type RoomSoundName,
  approachVoice,
  impactGain,
  impactSound,
  isSkySound,
  massRate,
  propVoice,
  roomSound,
  roomSoundFiles,
  soundsEndedBy,
  takeSound,
} from "./roomSounds";
import { sceneAudio } from "./sceneAudio";
import { type SoundPoint, subscribeSoundCues } from "./soundCue";

/** Landings closer together than this merge: one shelf of props knocked over
 * should read as a clatter, not as every contact the solver found. */
const IMPACT_GAP_MS = 45;
const PROP_IMPACT_GAP_MS = 110;
/** The crossing's clock when the water starts to rise over the view. */
const SEA_AT = 0.26;

/** A show or a chime may start this late on a slow connection. A landing may
 * not, which is why landings are fetched ahead. */
const ON_DEMAND_LATENESS_MS = 900;

const point = new THREE.Vector3();

function placeOf(id: string): SoundPoint | undefined {
  const root = getSceneInteraction(id)?.root;
  if (!root) return undefined;
  root.getWorldPosition(point);
  return { x: point.x, y: point.y, z: point.z };
}

function createPlayer() {
  const playedAt = new Map<RoomSoundName, number>();
  const nextTake = new Map<RoomSoundName, number>();
  return (
    name: RoomSoundName,
    { at, gain = 1, rate }: { at?: SoundPoint; gain?: number; rate?: number },
  ) => {
    // Before the cooldown: the state has changed even when this change is too
    // soon after the last to be heard.
    sceneAudio.dropWaitingEffects(soundsEndedBy(name));
    const sound = roomSound(name);
    const now = performance.now();
    if (
      now - (playedAt.get(name) ?? -Infinity) <
      (sound.cooldownMs ?? DEFAULT_COOLDOWN_MS)
    )
      return;
    const files = roomSoundFiles(name);
    const take = nextTake.get(name) ?? 0;
    sceneAudio.playEffect(files[take % files.length]!, {
      position: at ?? null,
      gain: sound.level * gain,
      rate,
      maxPendingMs:
        sound.lateMs ?? (sound.onDemand ? ON_DEMAND_LATENESS_MS : undefined),
      cue: name,
      // A sound nobody heard spends neither the cooldown nor the take.
      onStart: () => {
        playedAt.set(name, performance.now());
        nextTake.set(name, take + 1);
      },
    });
  };
}

/** Listens to the room and gives what happens in it a sound. Renders nothing,
 * and every source it reads already existed for another reason; only the cues
 * in soundCue.ts were added for it. */
export function SceneSoundscape({
  dark,
  themeChoice,
}: {
  dark: boolean;
  themeChoice: string | undefined;
}) {
  const player = useRef<ReturnType<typeof createPlayer>>(undefined);
  player.current ??= createPlayer();
  const play = player.current;

  useEffect(() => {
    sceneAudio.prefetchEffects(PREFETCHED_FILES);
    let lastImpact = -Infinity;
    const propImpacts = new Map<string, number>();
    return subscribeSoundCues((cue) => {
      if (cue.type === "play") {
        play(cue.name, { at: cue.at, gain: cue.gain });
        return;
      }
      if (cue.type === "tapped") {
        const voice = propVoice(cue.id);
        play(voice ?? takeSound(cue.id), {
          at: placeOf(cue.id),
          gain: voice ? 1 : 0.8,
        });
        return;
      }
      if (cue.type === "activated") {
        const voice = propVoice(cue.id);
        if (voice && !cue.motionSkipped)
          play(voice, { at: isSkySound(cue.id) ? undefined : placeOf(cue.id) });
        return;
      }
      const gain = impactGain(cue.speed);
      const now = performance.now();
      if (
        gain === 0 ||
        now - lastImpact < IMPACT_GAP_MS ||
        now - (propImpacts.get(cue.id) ?? -Infinity) < PROP_IMPACT_GAP_MS
      )
        return;
      lastImpact = now;
      propImpacts.set(cue.id, now);
      play(impactSound(cue.id, cue.ground, cue.massKg), {
        at: cue.at,
        gain,
        rate: massRate(cue.massKg),
      });
    });
  }, [play]);

  useEffect(
    () =>
      useStacks.subscribe((state, before) => {
        if (state.dragging && state.dragging !== before.dragging)
          play(takeSound(state.dragging), { at: placeOf(state.dragging) });
        else if (
          state.focusedInteraction &&
          state.focusedInteraction !== before.focusedInteraction &&
          !state.dragging
        ) {
          // The first tap on a prop selects it. One with nothing behind the
          // tap answers in its own voice; one that leads somewhere is only
          // touched, and speaks when it opens.
          const id = state.focusedInteraction;
          const leads = getSceneInteraction(id)?.activation !== undefined;
          const voice = leads ? null : propVoice(id);
          play(voice ?? takeSound(id), {
            at: placeOf(id),
            gain: voice ? 1 : 0.8,
          });
        }

        if (state.seated !== before.seated)
          play(state.seated ? "chair-sit" : "chair-stand", {
            at: placeOf("egg:chair"),
          });

        if (state.pixelLook !== before.pixelLook)
          play(
            state.pixelLook === "off"
              ? "pixel-off"
              : state.pixelLook === "palette"
                ? "pixel-8"
                : "pixel-16",
            {},
          );

        if (
          (state.pendingBook && !before.pendingBook) ||
          (state.pendingBookId && !before.pendingBookId)
        )
          play("book-open", {});
        if (state.bookModalReturning && !before.bookModalReturning)
          play("book-close", {});

        const opened = state.inspectedArtifact;
        if (opened && opened !== before.inspectedArtifact)
          play(
            sceneArtifactById(opened)?.kind === "image"
              ? "photo-open"
              : "chart-open",
            {},
          );
        const leaving = (phase?: string) =>
          phase === "crossfading-out" || phase === "returning";
        if (
          (before.inspectedArtifact && !opened) ||
          (leaving(state.modelArtifactHandoff?.phase) &&
            !leaving(before.modelArtifactHandoff?.phase))
        )
          play("photo-close", {});

        if (state.activeUnit !== before.activeUnit && !state.modalOpen)
          play("travel", {});
      }),
    [play],
  );

  useEffect(() => {
    let near = nearPropApproach()?.id ?? null;
    return subscribePropApproaches(() => {
      const next = nearPropApproach()?.id ?? null;
      if (next === near) return;
      near = next;
      play(next ? "near-in" : "near-out", {});
      const voice = next ? approachVoice(next) : null;
      if (voice) play(voice, {});
    });
  }, [play]);

  useEffect(
    () =>
      subscribeFieldNoteAwards((ids) => {
        if (ids.some((id) => FIELD_NOTE_BY_ID.has(id)))
          play("stamp-earned", {});
      }),
    [play],
  );

  // The globe breaks on the crossing's own clock, which waits for a stalled
  // frame, so the sounds follow that clock and not a timer.
  useEffect(() => {
    let frame = 0;
    let following: CrossingRun | null = null;
    const follow = (run: CrossingRun) => {
      const due: Array<[number, RoomSoundName]> = [
        [CRACK_AT, "glass-crack"],
        [BREAK_AT, "glass-break"],
        [SEA_AT, "sea-rise"],
      ];
      const step = () => {
        if (following !== run) return;
        const clock = (run.playback?.elapsedMs ?? 0) / SEA_CROSSING_MS;
        while (due[0] && clock >= due[0][0]) play(due.shift()![1], {});
        if (due.length) frame = requestAnimationFrame(step);
      };
      step();
    };
    const sync = () => {
      const { run } = coordinationCrossing.getSnapshot();
      if (run === following) return;
      following = run;
      cancelAnimationFrame(frame);
      if (run?.playback) {
        sceneAudio.prefetchEffects(roomSoundFiles("sea-rise"));
        follow(run);
      }
    };
    const unsubscribe = coordinationCrossing.subscribe(sync);
    return () => {
      unsubscribe();
      following = null;
      cancelAnimationFrame(frame);
    };
  }, [play]);

  // A visitor's switch changes the choice and the color together. The system
  // flipping at sunset, under a choice of "system", changes only the color.
  const lastTheme = useRef({ dark, themeChoice });
  useEffect(() => {
    const before = lastTheme.current;
    lastTheme.current = { dark, themeChoice };
    if (before.dark !== dark && before.themeChoice !== themeChoice)
      play(dark ? "dusk" : "dawn", {});
  }, [dark, play, themeChoice]);

  return null;
}

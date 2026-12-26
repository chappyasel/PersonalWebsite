"use client";

import {
  type CrossingRun,
  coordinationCrossing,
} from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { BREAK_AT, CRACK_AT } from "../scene/coordinationSpill";
import { globeApproach, globeSpin } from "../scene/globeCloseUpState";
import { getSceneInteraction } from "../scene/interactionRegistry";
import {
  nearPropApproach,
  subscribePropApproaches,
} from "../scene/propApproachState";
import { useStacks } from "../store";
import { addEffect } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import {
  DEFAULT_COOLDOWN_MS,
  PREFETCHED_FILES,
  type RoomSoundName,
  TAKE_SOUNDS,
  approachVoice,
  createGlobeSpinVoice,
  impactForce,
  impactGain,
  impactSound,
  isSkySound,
  massRate,
  propVoice,
  roomSound,
  roomSoundFiles,
  soundsEndedBy,
  takeSound,
  voicing,
} from "./roomSounds";
import { sceneAudio } from "./sceneAudio";
import { type SoundPoint, subscribeSoundCues } from "./soundCue";

/** Landings closer together than this merge: one shelf of props knocked over
 * should read as a clatter, not as every contact the solver found. */
const IMPACT_GAP_MS = 45;
const PROP_IMPACT_GAP_MS = 110;
/** The crossing's clock when the water starts to rise over the view. */
const SEA_AT = 0.26;

/** Sounds of a prop held up to the camera, over once it goes back. */
const CLOSE_UP_SOUNDS: readonly RoomSoundName[] = ["camera-shutter"];
const GLOBE_SPIN = roomSoundFiles("globe-spin")[0]!;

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

const oneOf = (files: readonly string[]) =>
  files[Math.floor(Math.random() * files.length)];

/** Any take but the last one heard. Being heard comes first, though: while the
 * one picked is still loading, one already in plays instead. */
function pickTake(files: readonly string[], last: string | undefined) {
  const others = files.filter((file) => file !== last);
  const wanted = oneOf(others) ?? files[0]!;
  if (sceneAudio.effectReady(wanted)) return wanted;
  const ready =
    oneOf(others.filter(sceneAudio.effectReady)) ??
    files.find(sceneAudio.effectReady);
  if (!ready) return files[0]!;
  sceneAudio.prefetchEffects([wanted]);
  return ready;
}

function createPlayer() {
  const playedAt = new Map<RoomSoundName, number>();
  const lastTake = new Map<RoomSoundName, string>();
  return (
    name: RoomSoundName | null,
    {
      at,
      gain = 1,
      rate = 1,
      force,
      landing = false,
    }: {
      at?: SoundPoint;
      gain?: number;
      rate?: number;
      /** How hard it was, 0 to 1, when the room knows. */
      force?: number;
      /** Already spaced by the landing gaps, so it neither waits for the
       * cooldown nor spends it: a mug must not silence a barbell. */
      landing?: boolean;
    },
  ) => {
    if (!name) return;
    // Before the cooldown: the state has changed even when this change is too
    // soon after the last to be heard.
    sceneAudio.dropWaitingEffects(soundsEndedBy(name));
    const sound = roomSound(name);
    const now = performance.now();
    if (
      !landing &&
      now - (playedAt.get(name) ?? -Infinity) <
        (sound.cooldownMs ?? DEFAULT_COOLDOWN_MS)
    )
      return;
    const files = roomSoundFiles(name);
    const file = pickTake(files, lastTake.get(name));
    const voice = voicing(name, force);
    sceneAudio.playEffect(file, {
      ...voice,
      position: at ?? null,
      gain: sound.level * gain * voice.gain,
      rate: rate * voice.rate,
      restarts: sound.restarts,
      maxPendingMs:
        sound.lateMs ?? (sound.onDemand ? ON_DEMAND_LATENESS_MS : undefined),
      cue: name,
      // A sound nobody heard spends neither the cooldown nor the take.
      onStart: () => {
        if (!landing) playedAt.set(name, performance.now());
        lastTake.set(name, file);
      },
    });
  };
}

/** Listens to the room and gives what happens in it a sound. Renders nothing,
 * and every source it reads already existed for another reason; only the cues
 * in soundCue.ts were added for it. */
export function SceneSoundscape() {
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
      sceneAudio.dropWaitingEffects(TAKE_SOUNDS);
      play(impactSound(cue.id, cue.ground), {
        at: cue.at,
        gain,
        rate: massRate(cue.massKg),
        force: impactForce(cue.speed),
        landing: true,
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

        // Standing up is silent, but it ends a sit still waiting for its file.
        if (state.seated && !before.seated)
          play("chair-sit", { at: placeOf("egg:chair") });
        else if (!state.seated && before.seated)
          sceneAudio.dropWaitingEffects(["chair-sit"]);

        if (
          (state.pendingBook && !before.pendingBook) ||
          (state.pendingBookId && !before.pendingBookId)
        )
          play("book-open", {});
        if (state.bookModalReturning && !before.bookModalReturning)
          play("book-close", {});
      }),
    [play],
  );

  useEffect(() => {
    let near = nearPropApproach()?.id ?? null;
    return subscribePropApproaches(() => {
      const next = nearPropApproach()?.id ?? null;
      if (next === near) return;
      near = next;
      sceneAudio.dropWaitingEffects(CLOSE_UP_SOUNDS);
      const voice = next ? approachVoice(next) : null;
      if (voice) play(voice, {});
    });
  }, [play]);

  // The room's own frames turn the globe, so they also shape its sound.
  useEffect(() => {
    let stop: (() => void) | undefined;
    const sync = () => {
      if (globeApproach.near === Boolean(stop)) return;
      if (stop) {
        stop();
        stop = undefined;
        sceneAudio.shapeLoop(GLOBE_SPIN, null);
        return;
      }
      sceneAudio.fetchEffect(GLOBE_SPIN);
      const { level } = roomSound("globe-spin");
      const spinVoice = createGlobeSpinVoice();
      let last: number | undefined;
      // Runs before the frame's own work, so the hand's turn is still pending.
      stop = addEffect((at) => {
        const voice = spinVoice(
          globeSpin.state,
          Math.min(0.1, (at - (last ?? at)) / 1000),
        );
        last = at;
        sceneAudio.shapeLoop(
          GLOBE_SPIN,
          voice && { ...voice, gain: voice.gain * level },
        );
      });
    };
    sync();
    const unsubscribe = subscribePropApproaches(sync);
    return () => {
      unsubscribe();
      stop?.();
      sceneAudio.shapeLoop(GLOBE_SPIN, null);
    };
  }, []);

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

  return null;
}

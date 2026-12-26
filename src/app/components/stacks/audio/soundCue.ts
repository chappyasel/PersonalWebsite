import type { RoomSoundName } from "./roomSounds";

// The room's sound seam. A component or the physics solver says what happened;
// SceneSoundscape decides what that sounds like and plays it. This file imports
// no audio code, so anything on the homepage's first load can call it, and with
// nothing listening (the 2D illustration, a test) a cue is a no-op.

export type SoundPoint = Readonly<{ x: number; y: number; z: number }>;

export type SoundCue =
  /** Play one named sound, at a place in the room or, without one, centred. */
  | Readonly<{
      type: "play";
      name: RoomSoundName;
      at?: SoundPoint;
      gain?: number;
    }>
  /** A click on a prop with nothing behind it. */
  | Readonly<{ type: "tapped"; id: string }>
  /** A registered activation ran (interactionRegistry). */
  | Readonly<{ type: "activated"; id: string; motionSkipped: boolean }>
  /** A prop hit something. The prop's own material picks the sound. */
  | Readonly<{
      type: "impact";
      id: string;
      at: SoundPoint;
      /** Closing speed along the contact, scene units per second. Negative
       * when the two are moving apart. */
      speed: number;
      massKg: number;
      ground: boolean;
    }>;

const listeners = new Set<(cue: SoundCue) => void>();

export function emitSoundCue(cue: SoundCue) {
  for (const listener of listeners) listener(cue);
}

/** Shorthand for a named sound. */
export function playCue(name: RoomSoundName, at?: SoundPoint, gain?: number) {
  emitSoundCue({ type: "play", name, at, gain });
}

export function subscribeSoundCues(listener: (cue: SoundCue) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

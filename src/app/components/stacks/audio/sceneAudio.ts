import type { GolfVec3 } from "../scene/golf/golfTypes";
import { VISION_RIDE_TIMELINE } from "../visionRide/visionRideTransitionTimeline";

export type SceneSoundEvent =
  | "coordination-boom"
  | "golf-strike"
  | "golf-turf"
  | "golf-cup"
  | "golf-win"
  | "flagstick";

export type SceneAudioState = {
  unlocked: boolean;
  ambienceRequested: boolean;
  suspended: boolean;
  muted: boolean;
  voices: number;
  windLevel: number;
  rideRequested: boolean;
  rideStatus: "idle" | "loading" | "ready" | "playing" | "failed";
};

const VOICE_CAP = 12;
/** Room effects (props, pages, landings) never take the last voices, so a
 * shelf thrown over by the shockwave cannot cut off the boom that threw it. */
const EFFECT_VOICE_CAP = 8;
/** An effect whose file is still on its way plays if it lands within this. */
const MAX_PENDING_EFFECT_MS = 450;
const EFFECT_PREFETCH_LANES = 3;
/** How long a sound cut short takes to go: quick, but not a click. */
const FADE_OUT_SECONDS = 0.25;
/** A loop not reshaped for this long fades out by itself, then stops, so a
 * room that stops drawing frames cannot leave one running. */
const LOOP_HOLD_SECONDS = 0.25;
const LOOP_STOP_SECONDS = 0.6;
/** Above this a filter changes nothing worth a node. */
const OPEN_CUTOFF_HZ = 16_000;
// The ambient bed is scenery, not feedback. It was halved on 2026-09-11 after
// the owner heard the beds compete with the room, and the wind takes a further
// quarter off on top so a full gust stays under the birds rather than over
// them (peak wind sum ~0.019 against a 0.035 meadow bed).
export const SCENE_AUDIO_MIX = {
  windAudibleThreshold: 0.4,
  windMotionRange: 0.013,
  windCrossfadeFloor: 0.44,
  windResponseSeconds: 0.85,
  meadow: 0.035,
} as const;

export function windGainForMotion(motion: number) {
  const level = Math.min(1, Math.max(0, motion));
  if (level <= SCENE_AUDIO_MIX.windAudibleThreshold) return 0;
  const audible =
    (level - SCENE_AUDIO_MIX.windAudibleThreshold) /
    (1 - SCENE_AUDIO_MIX.windAudibleThreshold);
  const eased = audible * audible * (3 - 2 * audible);
  return eased * SCENE_AUDIO_MIX.windMotionRange;
}
const EVENT_COOLDOWN_MS: Partial<Record<SceneSoundEvent, number>> = {
  "coordination-boom": 900,
  "golf-turf": 80,
  flagstick: 100,
};

const FILES = {
  windA: "/audio/stacks/wind-meadow-a.ogg",
  windB: "/audio/stacks/wind-meadow-b.ogg",
  meadow: "/audio/stacks/spring-birds-meadow.ogg",
  "coordination-boom": "/audio/stacks/coordination-boom.ogg",
  "golf-strike": "/audio/stacks/golf-strike.ogg",
  golfStrikeB: "/audio/stacks/golf-strike-b.ogg",
  golfStrikeC: "/audio/stacks/golf-strike-c.ogg",
  golfStrikeD: "/audio/stacks/golf-strike-d.ogg",
  "golf-turf": "/audio/stacks/golf-turf.ogg",
  "golf-cup": "/audio/stacks/golf-cup.ogg",
  "golf-win": "/audio/stacks/golf-win.ogg",
  flagstick: "/audio/stacks/flagstick.ogg",
} as const;

type SoundName = keyof typeof FILES;
type ActiveVoice = {
  source: AudioBufferSourceNode;
  level: GainNode;
  /** The effect's cue; core sounds have none. */
  cue?: string;
  started: number;
  /** From here it is left to finish by itself. */
  settlesAt: number;
  effect: boolean;
};
export type EffectOptions = {
  /** What it stands for. A cue waits for one file at a time. */
  cue: string;
  /** Called if and when it is actually heard. */
  onStart?: () => void;
  /** Where in the room it happens. Null plays it centred. */
  position: GolfVec3 | null;
  gain: number;
  rate?: number;
  /** Softens everything above it, as a gentle touch does. */
  cutoffHz?: number;
  /** Share of the recording to hear; it fades out by then. */
  length?: number;
  /** Fades out the last play of this cue rather than overlapping it. */
  restarts?: boolean;
  maxPendingMs?: number;
};
/** What a loop should sound like this frame. */
export type LoopShape = Readonly<{
  gain: number;
  rate: number;
  cutoffHz?: number;
}>;
type ActiveLoop = {
  source: AudioBufferSourceNode;
  level: GainNode;
  tone: BiquadFilterNode;
};
type PendingPlay = {
  soundName: SoundName;
  position: GolfVec3;
  gain: number;
  requestedAt: number;
};
type Subscriber = (state: SceneAudioState) => void;

const FIRST_STRIKE: SoundName = "golf-strike";
const COORDINATION_BOOM: SoundName = "coordination-boom";
const CORE_AMBIENCE: SoundName[] = ["windA", "windB", "meadow"];
const DEFERRED_SOUNDS = (Object.keys(FILES) as SoundName[]).filter(
  (name) =>
    name !== FIRST_STRIKE &&
    name !== COORDINATION_BOOM &&
    !CORE_AMBIENCE.includes(name),
);
const MAX_PENDING_PLAY_MS = 600;
export const VISION_RIDE_SOUNDTRACK =
  "/audio/vision-ride/synthwave-loop.ogg" as const;

// Whoosh envelope lengths, exported so the transition timeline test can pin
// the audio/visual sync: the donning whoosh resolves as the headset seats,
// while the removal whoosh spans the CRT flicker + collapse.
// Each whoosh opens with a short attack from silence to peak rather than
// slamming in at full gain, then releases over the remainder.
export const VISION_RIDE_ENTRY_WHOOSH_SECONDS = 1.5;
/** Flicker + vertical collapse + line hold + dot shrink of the exit. */
export const VISION_RIDE_EXIT_WHOOSH_SECONDS =
  VISION_RIDE_TIMELINE.exit.flickerSeconds +
  VISION_RIDE_TIMELINE.exit.collapseSeconds +
  VISION_RIDE_TIMELINE.exit.lineHoldSeconds +
  VISION_RIDE_TIMELINE.exit.dotSeconds;
export const VISION_RIDE_WHOOSH_ATTACK_SECONDS = 0.12;
// Broadcast static hiss under the set switching on and off. Entry begins only
// after the headset is seated and follows the visible snow through the CRT
// aperture opening. Exit spans the removal whoosh. Both are band-passed noise
// that ends when the matching picture noise disappears.
export const VISION_RIDE_ENTRY_STATIC_SECONDS =
  VISION_RIDE_TIMELINE.entry.flickerSeconds +
  VISION_RIDE_TIMELINE.entry.apertureSeconds;
export const VISION_RIDE_EXIT_STATIC_SECONDS =
  VISION_RIDE_TIMELINE.exit.flickerSeconds +
  VISION_RIDE_TIMELINE.exit.collapseSeconds +
  VISION_RIDE_TIMELINE.exit.lineHoldSeconds +
  VISION_RIDE_TIMELINE.exit.dotSeconds;
export const VISION_RIDE_SOUNDTRACK_GAIN = 0.22;
export const VISION_RIDE_STATIC_PEAK = 0.07;
const VISION_RIDE_STATIC_ATTACK_SECONDS = 0.015;

export function spatialGain(distance: number, maxDistance = 42) {
  if (distance <= 1) return 1;
  if (distance >= maxDistance) return 0;
  const normalized = Math.max(1, distance) / maxDistance;
  return Math.min(1, 1 / (1 + 7 * normalized * normalized));
}

export class SceneAudioRuntime {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private ambienceBus: GainNode | null = null;
  private windBus: GainNode | null = null;
  private rideBus: GainNode | null = null;
  private rideSoundtrack: AudioBuffer | null = null;
  private rideSoundtrackSource: AudioBufferSourceNode | null = null;
  private rideOscillators: OscillatorNode[] = [];
  private rideStaticSources: AudioBufferSourceNode[] = [];
  private rideLoad: Promise<void> | null = null;
  private rideStopTimer = 0;
  private rideEntryEffectsAllowed = false;
  private rideReducedMotion = false;
  private rideExitSoundPlayed = false;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading: Promise<void> | null = null;
  // Teardown-only cancellation for all requests owned by this context.
  private loadAbort: AbortController | null = null;
  private loadComplete = false;
  private pendingPlays: PendingPlay[] = [];
  private effectBuffers = new Map<string, AudioBuffer>();
  private effectLoads = new Map<string, Promise<AudioBuffer | null>>();
  private effectPrefetch: readonly string[] = [];
  private prefetchQueue: string[] = [];
  private prefetching = new Set<string>();
  private loops = new Map<string, ActiveLoop>();
  private waitingEffects = new Map<string, EffectOptions>();
  private ambience: AudioBufferSourceNode[] = [];
  private ambienceGains: GainNode[] = [];
  private crossfadeTimer = 0;
  private suspendTimer = 0;
  private voices: ActiveVoice[] = [];
  private cooldowns = new Map<SceneSoundEvent, number>();
  // The tiny base strike is decoded first. Begin there deterministically so
  // the first physical impact can never select a deferred variant.
  private strikeCursor = 0;
  private subscribers = new Set<Subscriber>();
  private listener = {
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
  };
  private state: SceneAudioState = {
    unlocked: false,
    ambienceRequested: false,
    suspended: false,
    muted: false,
    voices: 0,
    windLevel: 0.56,
    rideRequested: false,
    rideStatus: "idle",
  };

  snapshot = () => ({ ...this.state });

  subscribe = (subscriber: Subscriber) => {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  };

  unlock = () => {
    if (this.context) {
      if (this.context.state === "suspended") void this.context.resume();
      return;
    }
    if (
      typeof window === "undefined" ||
      !(window.AudioContext || window.webkitAudioContext)
    )
      return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    const master = context.createGain();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 14;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    // One-shots must be audible immediately. Only the ambience bus fades in;
    // fading this master also faded the first club strike almost to silence.
    master.gain.value = this.state.muted ? 0 : 1;
    master.connect(limiter).connect(context.destination);
    this.context = context;
    this.master = master;
    this.limiter = limiter;
    this.state.unlocked = true;
    this.publish();
    this.loadComplete = false;
    const loadAbort = new AbortController();
    this.loadAbort = loadAbort;
    this.loading = this.loadBuffers(context, loadAbort.signal);
    if (this.state.rideRequested && !this.state.muted)
      this.ensureVisionRideAudio();
    void this.loading.finally(() => {
      if (this.context !== context) return;
      this.loadComplete = true;
      this.pendingPlays = [];
      this.resumeEffectPrefetch();
    });
  };

  startAmbience = () => {
    this.state.ambienceRequested = true;
    if (this.buffers.size) this.ensureAmbience();
    this.publish();
  };

  setWindLevel = (level: number) => {
    const next = Math.min(1, Math.max(0, level));
    if (Math.abs(next - this.state.windLevel) < 0.003) return;
    this.state.windLevel = next;
    if (!this.context || !this.windBus) return;
    const now = this.context.currentTime;
    const gain = this.windBus.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(
      windGainForMotion(next),
      now,
      SCENE_AUDIO_MIX.windResponseSeconds,
    );
  };

  stopAmbience = () => {
    this.state.ambienceRequested = false;
    this.stopAmbientSources();
    this.publish();
  };

  setMuted = (muted: boolean) => {
    if (this.state.muted === muted) return;
    this.state.muted = muted;
    if (this.context?.state === "suspended" && !muted)
      void this.context.resume();
    this.fadeMaster(muted ? 0 : 1, muted ? 0.08 : 0.25);
    if (!muted && this.state.rideRequested) this.ensureVisionRideAudio();
    if (muted) this.waitingEffects.clear();
    else this.resumeEffectPrefetch();
    this.publish();
  };

  startVisionRide = (reducedMotion = false) => {
    this.state.rideRequested = true;
    this.rideReducedMotion = reducedMotion;
    this.rideExitSoundPlayed = false;
    this.rideEntryEffectsAllowed = true;
    this.fadeAmbience(0.0001, 0.5);
    if (!this.state.muted) this.ensureVisionRideAudio();
    this.publish();
  };

  /** Start the television hiss when the black visor switches on. Keeping this
   * separate from startVisionRide prevents static from playing while the
   * physical headset is still flying in from the shelf. */
  beginVisionRideSwitchOn = () => {
    if (
      !this.context ||
      !this.rideBus ||
      this.state.muted ||
      this.rideReducedMotion ||
      !this.rideEntryEffectsAllowed
    )
      return;
    this.startVisionRideStatic(
      VISION_RIDE_ENTRY_STATIC_SECONDS,
      VISION_RIDE_TIMELINE.entry.apertureSeconds,
    );
  };

  /** End the one-shot switch-on noise independently of the continuous
   * soundtrack and engine layers. The gate also prevents a delayed sound
   * unlock from replaying entry static after the road is already visible. */
  finishVisionRideEntry = () => {
    this.rideEntryEffectsAllowed = false;
    this.stopVisionRideStaticSources();
  };

  beginVisionRideExit = () => {
    if (
      !this.context ||
      !this.rideBus ||
      this.state.muted ||
      this.rideExitSoundPlayed
    )
      return;
    this.rideExitSoundPlayed = true;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    const now = this.context.currentTime;
    oscillator.type = "sawtooth";
    oscillator.frequency.setValueAtTime(520, now);
    oscillator.frequency.exponentialRampToValueAtTime(
      58,
      now + VISION_RIDE_EXIT_WHOOSH_SECONDS * 0.94,
    );
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(
      this.rideReducedMotion ? 0.004 : 0.022,
      now + VISION_RIDE_WHOOSH_ATTACK_SECONDS,
    );
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      now + VISION_RIDE_EXIT_WHOOSH_SECONDS,
    );
    oscillator.connect(gain).connect(this.rideBus);
    oscillator.start();
    oscillator.stop(now + VISION_RIDE_EXIT_WHOOSH_SECONDS + 0.01);
    this.rideOscillators.push(oscillator);
    if (!this.rideReducedMotion)
      this.startVisionRideStatic(
        VISION_RIDE_EXIT_STATIC_SECONDS,
        VISION_RIDE_TIMELINE.exit.dotSeconds,
      );
    // The soundtrack sinks under the static and the collapse; the last of
    // it goes with the curtain in stopVisionRide.
    this.fadeRide(0.3, VISION_RIDE_EXIT_WHOOSH_SECONDS);
  };

  stopVisionRide = () => {
    if (!this.state.rideRequested && !this.rideBus) return;
    this.state.rideRequested = false;
    this.rideEntryEffectsAllowed = false;
    this.fadeRide(0.0001, 0.5);
    this.fadeAmbience(1, 0.9);
    window.clearTimeout(this.rideStopTimer);
    this.rideStopTimer = window.setTimeout(() => {
      this.stopVisionRideSources();
      this.state.rideStatus = this.rideSoundtrack ? "ready" : "idle";
      this.publish();
    }, 520);
    this.publish();
  };

  updateListener = (position: GolfVec3, forward: GolfVec3) => {
    this.listener = { position: { ...position }, forward: { ...forward } };
    const listener = this.context?.listener;
    if (!listener || !this.context) return;
    const now = this.context.currentTime;
    listener.positionX?.setValueAtTime(position.x, now);
    listener.positionY?.setValueAtTime(position.y, now);
    listener.positionZ?.setValueAtTime(position.z, now);
    listener.forwardX?.setValueAtTime(forward.x, now);
    listener.forwardY?.setValueAtTime(forward.y, now);
    listener.forwardZ?.setValueAtTime(forward.z, now);
    listener.upX?.setValueAtTime(0, now);
    listener.upY?.setValueAtTime(1, now);
    listener.upZ?.setValueAtTime(0, now);
  };

  play = (event: SceneSoundEvent, position: GolfVec3, gain = 1) => {
    const context = this.context;
    const master = this.master;
    const strikes: SoundName[] = [
      "golf-strike",
      "golfStrikeB",
      "golfStrikeC",
      "golfStrikeD",
    ];
    const soundName =
      event === "golf-strike"
        ? strikes[this.strikeCursor++ % strikes.length]!
        : event;
    if (!context || !master || context.state !== "running" || this.state.muted)
      return false;
    const nowMs = performance.now();
    const cooldown = EVENT_COOLDOWN_MS[event] ?? 0;
    if (nowMs - (this.cooldowns.get(event) ?? -Infinity) < cooldown)
      return false;
    this.cooldowns.set(event, nowMs);
    const buffer = this.buffers.get(soundName);
    if (!buffer) {
      if (this.loadComplete) return false;
      this.pendingPlays.push({
        soundName,
        position: { ...position },
        gain,
        requestedAt: nowMs,
      });
      // Accepted for playback as soon as the priority decode completes.
      return true;
    }
    this.startVoice(buffer, position, gain);
    return true;
  };

  /** Effect files to fetch quietly once the core pack is in. Anything not
   * listed is fetched the first time it plays. */
  prefetchEffects = (files: readonly string[]) => {
    // Added to the list, not swapped for it: the core pack may still be
    // loading, with the first list yet to start. The newest request goes first.
    this.effectPrefetch = [...new Set([...files, ...this.effectPrefetch])];
    this.resumeEffectPrefetch();
  };

  /** For a sound about to be needed: ahead of the queue and of the core pack
   * when audio is running, otherwise first in line once it is. */
  fetchEffect = (file: string) => {
    this.prefetchEffects([file]);
    const signal = this.loadAbort?.signal;
    if (this.context && signal?.aborted === false && !this.state.muted)
      void this.loadEffect(file, this.context, signal);
  };

  effectReady = (file: string) => this.effectBuffers.has(file);

  /** Play one of the room's effect files, now or, while its file is on the
   * way, as soon as it is in. `onStart` is the only word that it was heard. A
   * cue has one place in the waiting list, so asking again replaces it. */
  playEffect = (file: string, options: EffectOptions) => {
    this.waitingEffects.delete(options.cue);
    if (!this.effectsAudible(options)) return;
    const buffer = this.effectBuffers.get(file);
    if (buffer) {
      this.startEffect(buffer, options);
      return;
    }
    const context = this.context;
    const signal = this.loadAbort?.signal;
    if (!context || signal?.aborted !== false) return;
    const requestedAt = performance.now();
    // The caller may reuse its vector before the file arrives.
    const { cue, position: at } = options;
    const waiting = {
      ...options,
      position: at && { x: at.x, y: at.y, z: at.z },
    };
    this.waitingEffects.set(cue, waiting);
    void this.loadEffect(file, context, signal).then((loaded) => {
      if (this.waitingEffects.get(cue) !== waiting) return;
      this.waitingEffects.delete(cue);
      const waited = performance.now() - requestedAt;
      if (loaded && waited <= (options.maxPendingMs ?? MAX_PENDING_EFFECT_MS))
        this.startEffect(loaded, waiting);
    });
  };

  /** Forget these cues if they are still waiting for a file. */
  dropWaitingEffects = (cues: readonly string[]) => {
    for (const cue of cues) this.waitingEffects.delete(cue);
  };

  private effectsAudible({ cue, restarts }: EffectOptions) {
    return (
      this.context?.state === "running" &&
      !this.state.muted &&
      !this.state.suspended &&
      // One about to be replaced does not count against its replacement.
      this.voices.filter(
        (voice) => voice.effect && !(restarts && voice.cue === cue),
      ).length < EFFECT_VOICE_CAP
    );
  }

  private startEffect(buffer: AudioBuffer, options: EffectOptions) {
    if (!this.effectsAudible(options)) return;
    if (options.restarts)
      for (const voice of this.voices)
        if (voice.cue === options.cue) this.release(voice);
    const { rate = 1, cutoffHz, length, cue } = options;
    const started = this.startVoice(buffer, options.position, options.gain, {
      effect: true,
      rate,
      cutoffHz,
      length,
      cue,
    });
    if (started) options.onStart?.();
  }

  /** Out of the pool at once, so its tail takes nobody's place. One already
   * settling is left alone: a new fade would lift it or outlast its end. */
  private release(voice: ActiveVoice) {
    this.voices = this.voices.filter((other) => other !== voice);
    if ((this.context?.currentTime ?? 0) < voice.settlesAt) this.fadeOut(voice);
  }

  private fadeOut({ source, level }: Pick<ActiveVoice, "source" | "level">) {
    const now = this.context?.currentTime ?? 0;
    level.gain.cancelScheduledValues(now);
    level.gain.setTargetAtTime(0, now, 0.04);
    source.stop(now + FADE_OUT_SECONDS);
  }

  /** Keep an effect file running and give it this frame's shape, or null to
   * end it. Call it every frame. It starts anywhere in the recording, and only
   * once the file is in: fetchEffect is what asks for that. */
  shapeLoop = (file: string, shape: LoopShape | null) => {
    const context = this.context;
    const master = this.master;
    let loop = this.loops.get(file);
    if (
      !shape ||
      !context ||
      !master ||
      context.state !== "running" ||
      this.state.muted ||
      this.state.suspended
    ) {
      if (!loop) return;
      this.loops.delete(file);
      this.fadeOut(loop);
      return;
    }
    const now = context.currentTime;
    const cutoff = shape.cutoffHz ?? OPEN_CUTOFF_HZ;
    if (!loop) {
      const buffer = this.effectBuffers.get(file);
      if (!buffer) return;
      loop = {
        source: context.createBufferSource(),
        level: context.createGain(),
        tone: context.createBiquadFilter(),
      };
      loop.source.buffer = buffer;
      loop.source.loop = true;
      loop.source.playbackRate.value = shape.rate;
      loop.tone.type = "lowpass";
      loop.tone.frequency.value = cutoff;
      loop.level.gain.value = 0;
      loop.source.connect(loop.tone).connect(loop.level).connect(master);
      loop.source.start(0, Math.random() * buffer.duration);
      const started = loop;
      loop.source.onended = () => {
        if (this.loops.get(file) === started) this.loops.delete(file);
      };
      this.loops.set(file, loop);
    }
    // Each frame puts the end off again.
    loop.source.stop(now + LOOP_STOP_SECONDS);
    const { gain } = loop.level;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(Math.min(1, Math.max(0, shape.gain)), now, 0.04);
    gain.setTargetAtTime(0, now + LOOP_HOLD_SECONDS, 0.05);
    loop.source.playbackRate.setTargetAtTime(shape.rate, now, 0.06);
    loop.tone.frequency.setTargetAtTime(cutoff, now, 0.06);
  };

  private loadEffect(
    file: string,
    context: AudioContext,
    signal: AbortSignal,
  ): Promise<AudioBuffer | null> {
    const pending = this.effectLoads.get(file);
    if (pending) return pending;
    const load = (async () => {
      try {
        const response = await fetch(file, { signal });
        if (!response.ok || signal.aborted) return null;
        const data = await response.arrayBuffer();
        if (signal.aborted) return null;
        const buffer = await context.decodeAudioData(data);
        if (this.context !== context) return null;
        this.effectBuffers.set(file, buffer);
        return buffer;
      } catch {
        // Same rule as loadBuffer: a missing sound never affects the room.
        return null;
      }
    })();
    this.effectLoads.set(file, load);
    void load.then((buffer) => {
      // A failed fetch may be retried by the next play.
      if (!buffer && this.effectLoads.get(file) === load)
        this.effectLoads.delete(file);
    });
    return load;
  }

  private resumeEffectPrefetch() {
    if (!this.loadComplete) return;
    this.prefetchQueue = this.effectPrefetch.filter(
      (file) => !this.effectLoads.has(file),
    );
    this.fillPrefetchLanes();
  }

  /** Every request shares one set of lanes. Teardown replaces the set, so a
   * download from before it cannot start another. */
  private fillPrefetchLanes() {
    const context = this.context;
    const signal = this.loadAbort?.signal;
    const lanes = this.prefetching;
    while (
      context &&
      signal?.aborted === false &&
      !this.state.muted &&
      lanes.size < EFFECT_PREFETCH_LANES
    ) {
      const file = this.prefetchQueue.shift();
      if (!file) return;
      if (this.effectLoads.has(file)) continue;
      lanes.add(file);
      void this.loadEffect(file, context, signal).then(() => {
        lanes.delete(file);
        if (this.prefetching === lanes) this.fillPrefetchLanes();
      });
    }
  }

  private startVoice(
    buffer: AudioBuffer,
    position: GolfVec3 | null,
    gain: number,
    {
      effect = false,
      rate = 0.94 + Math.random() * 0.12,
      cutoffHz = OPEN_CUTOFF_HZ,
      length = 1,
      cue,
    }: {
      effect?: boolean;
      rate?: number;
      cutoffHz?: number;
      length?: number;
      cue?: string;
    } = {},
  ) {
    const context = this.context;
    const master = this.master;
    if (!context || !master || context.state !== "running") return false;
    this.pruneVoices();
    if (this.voices.length >= VOICE_CAP) {
      // An effect gives way first, so a landing never cuts off a golf strike
      // or the boom.
      this.voices.sort((a, b) => a.started - b.started);
      const oldest =
        this.voices.find((voice) => voice.effect) ??
        (effect ? undefined : this.voices[0]);
      if (!oldest) return false;
      this.release(oldest);
    }
    const source = context.createBufferSource();
    const voiceGain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = Math.min(1, Math.max(0, gain));
    voiceGain.gain.value = level;
    let tail: AudioNode = source;
    if (cutoffHz < OPEN_CUTOFF_HZ) {
      const tone = context.createBiquadFilter();
      tone.type = "lowpass";
      tone.frequency.value = cutoffHz;
      tail = tail.connect(tone);
    }
    if (position) tail = tail.connect(this.voicePanner(context, position));
    tail.connect(voiceGain).connect(master);
    const now = context.currentTime;
    const end = now + (buffer.duration / rate) * length;
    const fadesAt = length < 1 ? now + (end - now) * 0.6 : Infinity;
    const voice = {
      source,
      level: voiceGain,
      started: now,
      settlesAt: Math.min(fadesAt, end - FADE_OUT_SECONDS),
      effect,
      cue,
    };
    this.voices.push(voice);
    source.onended = () => {
      this.voices = this.voices.filter((candidate) => candidate !== voice);
      this.state.voices = this.voices.length;
      this.publish();
    };
    source.start();
    if (length < 1) {
      voiceGain.gain.setValueAtTime(level, fadesAt);
      voiceGain.gain.linearRampToValueAtTime(0, end);
      source.stop(end);
    }
    this.state.voices = this.voices.length;
    this.publish();
    return true;
  }

  private voicePanner(context: AudioContext, position: GolfVec3) {
    const panner = context.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    // The cup is roughly 23 scene metres from the standing camera. A normal
    // close-room inverse curve made every cup, flag and win recording nearly
    // inaudible; this field-scale curve retains direction without erasing the
    // event at the far green.
    panner.refDistance = 3.5;
    panner.maxDistance = 42;
    panner.rolloffFactor = 0.7;
    panner.positionX.value = position.x;
    panner.positionY.value = position.y;
    panner.positionZ.value = position.z;
    return panner;
  }

  visibility = (hidden: boolean) => {
    if (!this.context) return;
    window.clearTimeout(this.suspendTimer);
    this.state.suspended = hidden;
    if (hidden) {
      this.waitingEffects.clear();
      this.fadeMaster(0, 0.12);
      this.suspendTimer = window.setTimeout(
        () => void this.context?.suspend(),
        150,
      );
    } else {
      void this.context
        .resume()
        .then(() => this.fadeMaster(this.state.muted ? 0 : 1, 1));
    }
    this.publish();
  };

  teardown = () => {
    this.loadAbort?.abort();
    this.loadAbort = null;
    window.clearTimeout(this.suspendTimer);
    window.clearTimeout(this.rideStopTimer);
    this.stopVisionRideSources();
    this.stopAmbientSources();
    for (const voice of this.voices) {
      try {
        voice.source.stop();
      } catch {}
    }
    this.voices = [];
    for (const { source } of this.loops.values()) {
      try {
        source.stop();
      } catch {}
    }
    this.loops.clear();
    const context = this.context;
    this.context = null;
    this.master = null;
    this.limiter = null;
    this.ambienceBus = null;
    this.windBus = null;
    this.rideBus = null;
    this.rideSoundtrack = null;
    this.rideLoad = null;
    this.rideExitSoundPlayed = false;
    this.rideEntryEffectsAllowed = false;
    this.buffers.clear();
    this.effectBuffers.clear();
    this.effectLoads.clear();
    this.waitingEffects.clear();
    this.prefetchQueue = [];
    this.prefetching = new Set();
    this.loading = null;
    this.loadComplete = false;
    this.pendingPlays = [];
    this.state = {
      ...this.state,
      unlocked: false,
      ambienceRequested: false,
      suspended: false,
      voices: 0,
      rideRequested: false,
      rideStatus: "idle",
    };
    if (context) void context.close();
    this.publish();
  };

  private async loadBuffers(context: AudioContext, signal: AbortSignal) {
    // The interaction-critical strike wins the decode queue. The orb boom is
    // next so a first visit to About does not wait behind the ambient beds;
    // effect variants never hold either path hostage.
    // Every stage belongs to the context that unlocked it. A teardown followed
    // by another unlock must not restart the old pipeline in the new context.
    await this.loadBuffer(FIRST_STRIKE, context, signal);
    if (signal.aborted) return;
    await this.loadBuffer(COORDINATION_BOOM, context, signal);
    if (signal.aborted) return;
    await Promise.all(
      CORE_AMBIENCE.map((name) => this.loadBuffer(name, context, signal)),
    );
    if (signal.aborted) return;
    if (this.state.ambienceRequested) this.ensureAmbience();
    await Promise.all(
      DEFERRED_SOUNDS.map((name) => this.loadBuffer(name, context, signal)),
    );
  }

  private async loadBuffer(
    name: SoundName,
    context: AudioContext,
    signal: AbortSignal,
  ) {
    if (signal.aborted) return;
    try {
      const response = await fetch(FILES[name], { signal });
      if (!response.ok || signal.aborted) return;
      const data = await response.arrayBuffer();
      if (signal.aborted) return;
      const buffer = await context.decodeAudioData(data);
      if (this.context !== context) return;
      this.buffers.set(name, buffer);
      this.flushPending(name);
    } catch {
      // Audio is enhancement-only; a missing codec or asset never affects the
      // scene or interactions.
    }
  }

  private ensureVisionRideAudio() {
    const context = this.context;
    const master = this.master;
    if (!context || !master || this.state.muted || !this.state.rideRequested)
      return;
    window.clearTimeout(this.rideStopTimer);
    if (!this.rideBus) {
      const bus = context.createGain();
      bus.gain.value = 0.0001;
      bus.connect(master);
      this.rideBus = bus;
      this.startVisionRideEntryWhoosh();
      this.fadeRide(1, 0.7);
    }
    if (this.rideSoundtrack) {
      this.startVisionRideSoundtrack();
      return;
    }
    if (this.rideLoad) return;
    const signal = this.loadAbort?.signal;
    if (!signal || signal.aborted) return;
    this.state.rideStatus = "loading";
    this.publish();
    this.rideLoad = fetch(VISION_RIDE_SOUNDTRACK, { signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (signal.aborted) return;
        const data = await response.arrayBuffer();
        if (signal.aborted) return;
        const buffer = await context.decodeAudioData(data);
        if (this.context !== context) return;
        this.rideSoundtrack = buffer;
        this.state.rideStatus = "ready";
        if (this.state.rideRequested && !this.state.muted)
          this.startVisionRideSoundtrack();
      })
      .catch(() => {
        if (this.context === context) this.state.rideStatus = "failed";
      })
      .finally(() => {
        if (this.context !== context) return;
        this.rideLoad = null;
        this.publish();
      });
  }

  private startVisionRideSoundtrack() {
    if (
      !this.context ||
      !this.rideBus ||
      !this.rideSoundtrack ||
      this.rideSoundtrackSource
    )
      return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = this.rideSoundtrack;
    source.loop = true;
    const now = this.context.currentTime;
    gain.gain.value = 0.0001;
    gain.gain.exponentialRampToValueAtTime(
      VISION_RIDE_SOUNDTRACK_GAIN,
      now + 0.85,
    );
    source.connect(gain).connect(this.rideBus);
    source.start();
    this.rideSoundtrackSource = source;
    this.state.rideStatus = "playing";
  }

  private startVisionRideEntryWhoosh() {
    if (!this.context || !this.rideBus || this.rideOscillators.length) return;
    if (this.rideEntryEffectsAllowed) {
      const whoosh = this.context.createOscillator();
      const whooshGain = this.context.createGain();
      const now = this.context.currentTime;
      whoosh.type = "sine";
      whoosh.frequency.setValueAtTime(90, now);
      whoosh.frequency.exponentialRampToValueAtTime(
        440,
        now + VISION_RIDE_ENTRY_WHOOSH_SECONDS * 0.93,
      );
      whooshGain.gain.setValueAtTime(0.0001, now);
      whooshGain.gain.exponentialRampToValueAtTime(
        this.rideReducedMotion ? 0.004 : 0.018,
        now + VISION_RIDE_WHOOSH_ATTACK_SECONDS,
      );
      whooshGain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + VISION_RIDE_ENTRY_WHOOSH_SECONDS,
      );
      whoosh.connect(whooshGain).connect(this.rideBus);
      whoosh.start();
      whoosh.stop(now + VISION_RIDE_ENTRY_WHOOSH_SECONDS + 0.01);
      this.rideOscillators.push(whoosh);
    }
  }

  /**
   * Broadband noise with a near-instant gate, a steady hold, then a release
   * that follows the visual aperture or dot. Lives on the ride bus so mute and
   * ride fades govern it. Noise buffers and filters are optional on the audio
   * context this runtime is handed; without them the hiss is skipped.
   */
  private startVisionRideStatic(seconds: number, releaseSeconds: number) {
    const context = this.context;
    if (
      !context ||
      !this.rideBus ||
      typeof context.createBuffer !== "function" ||
      typeof context.createBiquadFilter !== "function"
    )
      return;
    const length = Math.max(1, Math.floor(context.sampleRate * 0.5));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x2545f491;
    for (let index = 0; index < length; index += 1) {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      data[index] = seed / 0x8000_0000 - 1;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 320;
    highpass.Q.value = 0.55;
    const lowpass = context.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 10_500;
    lowpass.Q.value = 0.4;
    const gain = context.createGain();
    const now = context.currentTime;
    const holdUntil = Math.max(
      VISION_RIDE_STATIC_ATTACK_SECONDS,
      seconds - releaseSeconds,
    );
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(
      VISION_RIDE_STATIC_PEAK,
      now + VISION_RIDE_STATIC_ATTACK_SECONDS,
    );
    gain.gain.setValueAtTime(VISION_RIDE_STATIC_PEAK, now + holdUntil);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    source
      .connect(highpass)
      .connect(lowpass)
      .connect(gain)
      .connect(this.rideBus);
    source.start();
    source.stop(now + seconds + 0.02);
    this.rideStaticSources.push(source);
  }

  private stopVisionRideSources() {
    try {
      this.rideSoundtrackSource?.stop();
    } catch {}
    this.rideSoundtrackSource = null;
    this.stopVisionRideStaticSources();
    for (const oscillator of this.rideOscillators) {
      try {
        oscillator.stop();
      } catch {}
    }
    this.rideOscillators = [];
    this.rideBus = null;
  }

  private stopVisionRideStaticSources() {
    for (const source of this.rideStaticSources) {
      try {
        source.stop();
      } catch {}
    }
    this.rideStaticSources = [];
  }

  private fadeAmbience(target: number, seconds: number) {
    if (!this.context || !this.ambienceBus) return;
    const gain = this.ambienceBus.gain;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(0.0001, gain.value), now);
    gain.exponentialRampToValueAtTime(Math.max(0.0001, target), now + seconds);
  }

  private fadeRide(target: number, seconds: number) {
    if (!this.context || !this.rideBus) return;
    const gain = this.rideBus.gain;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(0.0001, gain.value), now);
    gain.exponentialRampToValueAtTime(Math.max(0.0001, target), now + seconds);
  }

  private flushPending(name: SoundName) {
    const now = performance.now();
    const ready = this.pendingPlays.filter(
      (pending) =>
        pending.soundName === name &&
        now - pending.requestedAt <= MAX_PENDING_PLAY_MS,
    );
    this.pendingPlays = this.pendingPlays.filter(
      (pending) => pending.soundName !== name,
    );
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    for (const pending of ready)
      this.startVoice(buffer, pending.position, pending.gain);
  }

  private ensureAmbience() {
    if (
      !this.context ||
      !this.master ||
      this.ambience.length ||
      !this.state.ambienceRequested
    )
      return;
    const ambienceBus = this.context.createGain();
    ambienceBus.gain.value = 0.0001;
    ambienceBus.connect(this.master);
    this.ambienceBus = ambienceBus;
    const now = this.context.currentTime;
    ambienceBus.gain.exponentialRampToValueAtTime(1, now + 2);
    const windGain = windGainForMotion(this.state.windLevel);
    const windBus = this.context.createGain();
    windBus.gain.value = windGain;
    windBus.connect(ambienceBus);
    this.windBus = windBus;
    const beds: Array<[SoundName, number, number]> = [
      ["windA", 1, -4],
      ["windB", SCENE_AUDIO_MIX.windCrossfadeFloor, 4],
      ["meadow", SCENE_AUDIO_MIX.meadow, 0],
    ];
    for (const [name, gain, x] of beds) {
      const buffer = this.buffers.get(name);
      if (!buffer) continue;
      const source = this.context.createBufferSource();
      const bedGain = this.context.createGain();
      source.buffer = buffer;
      source.loop = true;
      bedGain.gain.value = gain;
      if (name === "meadow") {
        // This field recording is already stereo and should read as the broad
        // world bed. Sending it through a PannerNode would collapse that image
        // into a single point and make the birds seem attached to the camera.
        source.connect(bedGain).connect(ambienceBus);
      } else {
        const panner = this.context.createPanner();
        panner.panningModel = "equalpower";
        panner.distanceModel = "linear";
        panner.refDistance = 1;
        panner.maxDistance = 60;
        panner.rolloffFactor = 0.4;
        panner.positionX.value = x;
        panner.positionY.value = 0;
        panner.positionZ.value = -8;
        source.connect(panner).connect(bedGain).connect(windBus);
      }
      source.start(0, Math.random() * Math.max(0.01, buffer.duration - 0.1));
      this.ambience.push(source);
      this.ambienceGains.push(bedGain);
    }
    this.crossfadeBeds();
  }

  private crossfadeBeds() {
    if (!this.context || this.ambienceGains.length < 2) return;
    const a = this.ambienceGains[0]!.gain;
    const bValue = this.ambienceGains[1]!.gain.value;
    this.rampWindBeds(!(a.value > bValue), 8);
    window.clearTimeout(this.crossfadeTimer);
    this.crossfadeTimer = window.setTimeout(() => this.crossfadeBeds(), 8_000);
  }

  private rampWindBeds(aHigh: boolean, seconds: number) {
    if (!this.context || this.ambienceGains.length < 2) return;
    const now = this.context.currentTime;
    const a = this.ambienceGains[0]!.gain;
    const b = this.ambienceGains[1]!.gain;
    a.cancelScheduledValues(now);
    b.cancelScheduledValues(now);
    a.linearRampToValueAtTime(
      aHigh ? 1 : SCENE_AUDIO_MIX.windCrossfadeFloor,
      now + seconds,
    );
    b.linearRampToValueAtTime(
      aHigh ? SCENE_AUDIO_MIX.windCrossfadeFloor : 1,
      now + seconds,
    );
  }

  private stopAmbientSources() {
    window.clearTimeout(this.crossfadeTimer);
    for (const source of this.ambience) {
      try {
        source.stop();
      } catch {}
    }
    this.ambience = [];
    this.ambienceGains = [];
    this.ambienceBus = null;
    this.windBus = null;
  }

  private fadeMaster(target: number, seconds: number) {
    if (!this.context || !this.master) return;
    const gain = this.master.gain;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(Math.max(0.0001, gain.value), now);
    gain.exponentialRampToValueAtTime(
      Math.max(0.0001, target),
      now + Math.max(0.01, seconds),
    );
    if (target === 0)
      gain.setValueAtTime(0, now + Math.max(0.01, seconds) + 0.001);
  }

  private pruneVoices() {
    this.voices = this.voices.filter((voice) => voice.source.buffer != null);
  }

  private publish() {
    for (const subscriber of this.subscribers) subscriber(this.snapshot());
  }
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

export const sceneAudio = new SceneAudioRuntime();

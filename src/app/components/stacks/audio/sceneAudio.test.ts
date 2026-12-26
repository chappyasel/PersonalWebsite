import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SCENE_AUDIO_MIX,
  SceneAudioRuntime,
  VISION_RIDE_ENTRY_WHOOSH_SECONDS,
  VISION_RIDE_EXIT_WHOOSH_SECONDS,
  VISION_RIDE_SOUNDTRACK_GAIN,
  VISION_RIDE_STATIC_PEAK,
  VISION_RIDE_WHOOSH_ATTACK_SECONDS,
  spatialGain,
  windGainForMotion,
} from "./sceneAudio";

class FakeParam {
  value = 1;
  schedule: Array<{
    method: "set" | "ramp" | "target";
    value: number;
    time?: number;
    timeConstant?: number;
  }> = [];
  setValueAtTime(value: number, time?: number) {
    this.value = value;
    this.schedule.push({ method: "set", value, time });
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
  exponentialRampToValueAtTime(value: number, time?: number) {
    this.value = value;
    this.schedule.push({ method: "ramp", value, time });
    return this;
  }
  linearRampToValueAtTime(value: number, time?: number) {
    this.value = value;
    this.schedule.push({ method: "ramp", value, time });
    return this;
  }
  setTargetAtTime(value: number, time?: number, timeConstant?: number) {
    this.value = value;
    this.schedule.push({ method: "target", value, time, timeConstant });
    return this;
  }
}

class FakeNode {
  connect<T>(target: T): T {
    return target;
  }
}

class FakeSource extends FakeNode {
  buffer: { duration: number } | null = null;
  playbackRate = new FakeParam();
  loop = false;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = "sine";
  frequency = new FakeParam();
  start = vi.fn();
  stop = vi.fn();
}

class FakePanner extends FakeNode {
  panningModel = "HRTF";
  distanceModel = "inverse";
  refDistance = 1;
  maxDistance = 30;
  rolloffFactor = 1;
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
}

class FakeFilter extends FakeNode {
  type: BiquadFilterType = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakeAudioContext {
  static latest: FakeAudioContext | null = null;
  static decodeImpl:
    | ((data: ArrayBuffer) => Promise<{ duration: number }>)
    | null = null;
  state: AudioContextState = "running";
  currentTime = 0;
  destination = {};
  sources: FakeSource[] = [];
  oscillators: FakeOscillator[] = [];
  filters: FakeFilter[] = [];
  listener = {
    positionX: new FakeParam(),
    positionY: new FakeParam(),
    positionZ: new FakeParam(),
    forwardX: new FakeParam(),
    forwardY: new FakeParam(),
    forwardZ: new FakeParam(),
    upX: new FakeParam(),
    upY: new FakeParam(),
    upZ: new FakeParam(),
  };
  suspend = vi.fn(async () => {
    this.state = "suspended";
  });
  resume = vi.fn(async () => {
    this.state = "running";
  });
  close = vi.fn(async () => {
    this.state = "closed";
  });
  constructor() {
    FakeAudioContext.latest = this;
  }
  gains: Array<{ gain: FakeParam }> = [];
  createGain() {
    const gain = Object.assign(new FakeNode(), { gain: new FakeParam() });
    this.gains.push(gain);
    return gain;
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(),
      knee: new FakeParam(),
      ratio: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam(),
    });
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    const channel = new Float32Array(length);
    return {
      duration: length / sampleRate,
      getChannelData: () => channel,
    };
  }
  createBiquadFilter() {
    const filter = new FakeFilter();
    this.filters.push(filter);
    return filter;
  }
  createOscillator() {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }
  createPanner() {
    return new FakePanner();
  }
  async decodeAudioData(data: ArrayBuffer) {
    if (FakeAudioContext.decodeImpl)
      return await FakeAudioContext.decodeImpl(data);
    return { duration: 2 };
  }
}

function installAudioBrowser(
  arrayBufferForPath: (path: string) => ArrayBuffer = () => new ArrayBuffer(1),
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => ({
      ok: true,
      arrayBuffer: async () => arrayBufferForPath(path),
    })),
  );
  vi.stubGlobal("window", {
    AudioContext: FakeAudioContext,
    webkitAudioContext: undefined,
    setTimeout,
    clearTimeout,
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FakeAudioContext.latest = null;
  FakeAudioContext.decodeImpl = null;
});

describe("scene audio policy", () => {
  it("keeps the ambient beds subordinate to physical scene sounds", () => {
    const loudestWindSum =
      windGainForMotion(1) * (1 + SCENE_AUDIO_MIX.windCrossfadeFloor);
    expect(loudestWindSum).toBeLessThan(0.02);
    expect(SCENE_AUDIO_MIX.meadow).toBeLessThan(0.04);
    expect(loudestWindSum).toBeLessThan(SCENE_AUDIO_MIX.meadow);
  });

  it("makes normal grass motion audible and gives stronger gusts more presence", () => {
    const baseline = windGainForMotion(0.56);
    const revealGust = windGainForMotion(0.7);
    expect(windGainForMotion(0.4)).toBe(0);
    expect(baseline).toBeGreaterThan(0);
    expect(revealGust).toBeGreaterThan(baseline * 2);
    expect(windGainForMotion(1)).toBeLessThanOrEqual(0.013);
  });

  it("eases the shared wind gain instead of stepping both loops every frame", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    runtime.startAmbience();
    await vi.waitFor(() =>
      expect(FakeAudioContext.latest!.sources).toHaveLength(3),
    );

    const context = FakeAudioContext.latest!;
    const schedulesBefore = context.gains.map(
      (node) => node.gain.schedule.length,
    );
    runtime.setWindLevel(0.9);
    const windEnvelope = context.gains
      .map((node) => node.gain.schedule)
      .find(
        (schedule, index) =>
          schedule.length > schedulesBefore[index]! &&
          schedule.at(-1)?.method === "target",
      );

    expect(windEnvelope?.at(-1)).toMatchObject({
      method: "target",
      value: windGainForMotion(0.9),
      timeConstant: SCENE_AUDIO_MIX.windResponseSeconds,
    });
    runtime.teardown();
  });

  it("uses a bounded spatial falloff", () => {
    expect(spatialGain(0)).toBe(1);
    expect(spatialGain(5)).toBeGreaterThan(spatialGain(15));
    expect(spatialGain(42)).toBe(0);
  });

  it("unlocks enabled, suspends while hidden and tears down", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    runtime.startAmbience();
    runtime.setWindLevel(0.2);
    expect(runtime.snapshot()).toMatchObject({
      unlocked: true,
      ambienceRequested: true,
      windLevel: 0.2,
    });

    runtime.visibility(true);
    await vi.advanceTimersByTimeAsync(151);
    expect(FakeAudioContext.latest?.suspend).toHaveBeenCalledOnce();
    expect(runtime.snapshot().suspended).toBe(true);

    runtime.visibility(false);
    await Promise.resolve();
    expect(FakeAudioContext.latest?.resume).toHaveBeenCalledOnce();
    const context = FakeAudioContext.latest;
    runtime.teardown();
    expect(context?.close).toHaveBeenCalledOnce();
    expect(runtime.snapshot()).toMatchObject({
      unlocked: false,
      ambienceRequested: false,
      voices: 0,
    });
  });

  it("mutes the authoritative mix without accepting hidden one-shots", () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.setMuted(true);
    runtime.unlock();

    expect(runtime.snapshot().muted).toBe(true);
    expect(runtime.play("golf-strike", { x: 0, y: 0, z: 0 })).toBe(false);

    runtime.setMuted(false);
    expect(runtime.snapshot().muted).toBe(false);
    expect(runtime.play("golf-strike", { x: 0, y: 0, z: 0 })).toBe(true);
    runtime.teardown();
  });

  it("does not fetch the ride soundtrack while muted and starts it after unmute", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.setMuted(true);
    runtime.unlock();
    runtime.startVisionRide();
    await Promise.resolve();
    const fetchMock = vi.mocked(fetch);
    expect(
      fetchMock.mock.calls.some(([url]) =>
        (typeof url === "string"
          ? url
          : url instanceof URL
            ? url.href
            : url.url
        ).includes("synthwave"),
      ),
    ).toBe(false);

    runtime.setMuted(false);
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          (typeof url === "string"
            ? url
            : url instanceof URL
              ? url.href
              : url.url
          ).includes("synthwave"),
        ),
      ).toBe(true),
    );
    await vi.waitFor(() =>
      expect(runtime.snapshot().rideStatus).toBe("playing"),
    );
    runtime.teardown();
  });

  it("never replays entry static when audio unlocks after the road is visible", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.setMuted(true);
    runtime.unlock();
    runtime.startVisionRide();

    // The visual transition has finished before the user enables sound.
    runtime.finishVisionRideEntry();
    await vi.advanceTimersByTimeAsync(1);
    runtime.setMuted(false);
    await vi.advanceTimersByTimeAsync(1);

    await vi.waitFor(() =>
      expect(runtime.snapshot().rideStatus).toBe("playing"),
    );
    // The decoded soundtrack loops, but no second looping source (static)
    // may appear after the picture is already open.
    expect(
      FakeAudioContext.latest!.sources.filter((source) => source.loop),
    ).toHaveLength(1);
    runtime.teardown();
  });

  it("stops opening static synchronously at the visual boundary", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    await vi.advanceTimersByTimeAsync(1);
    runtime.startVisionRide(false);
    await vi.advanceTimersByTimeAsync(1);

    const loopsBeforeSwitchOn = FakeAudioContext.latest!.sources.filter(
      (source) => source.loop,
    );
    expect(loopsBeforeSwitchOn).toHaveLength(1); // soundtrack only
    runtime.beginVisionRideSwitchOn();
    const staticSource = FakeAudioContext.latest!.sources.find(
      (source) => source.loop && !loopsBeforeSwitchOn.includes(source),
    );
    expect(staticSource).toBeDefined();
    runtime.finishVisionRideEntry();
    expect(staticSource!.stop).toHaveBeenCalled();
    runtime.teardown();
  });

  it("crossfades the ride bus, softens reduced-motion transitions, and tears down", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    runtime.startAmbience();
    await vi.advanceTimersByTimeAsync(1);
    runtime.startVisionRide(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(runtime.snapshot().rideRequested).toBe(true);
    expect(FakeAudioContext.latest?.oscillators).toHaveLength(1);

    runtime.beginVisionRideExit();
    expect(FakeAudioContext.latest?.oscillators).toHaveLength(2);
    runtime.stopVisionRide();
    // The ride bus fades over 0.5 s under the return curtain; sources stop
    // once the fade has landed.
    await vi.advanceTimersByTimeAsync(521);
    expect(runtime.snapshot().rideRequested).toBe(false);
    expect(
      FakeAudioContext.latest?.oscillators.every(
        (oscillator) => oscillator.stop.mock.calls.length > 0,
      ),
    ).toBe(true);
    runtime.teardown();
  });

  it("does not leave synthesized engine noise running under the drive", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    await vi.advanceTimersByTimeAsync(1);
    runtime.startVisionRide(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(
      FakeAudioContext.latest!.oscillators.filter(
        (oscillator) => oscillator.stop.mock.calls.length === 0,
      ),
    ).toHaveLength(0);
    runtime.teardown();
  });

  it("keeps transition static audible over the soundtrack without overpowering it", () => {
    expect(VISION_RIDE_STATIC_PEAK).toBeGreaterThanOrEqual(
      VISION_RIDE_SOUNDTRACK_GAIN * 0.25,
    );
    expect(VISION_RIDE_STATIC_PEAK).toBeLessThan(
      VISION_RIDE_SOUNDTRACK_GAIN * 0.5,
    );
  });

  it("gates broadband television static instead of swelling like a puff", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    await vi.advanceTimersByTimeAsync(1);
    runtime.startVisionRide(false);
    await vi.advanceTimersByTimeAsync(1);
    runtime.beginVisionRideSwitchOn();

    expect(
      FakeAudioContext.latest!.filters.map((filter) => filter.type),
    ).toEqual(["highpass", "lowpass"]);
    const staticEnvelope = FakeAudioContext.latest!.gains.map(
      (node) => node.gain.schedule,
    ).find((schedule) =>
      schedule.some((event) => event.value === VISION_RIDE_STATIC_PEAK),
    );
    expect(staticEnvelope).toBeDefined();
    expect(staticEnvelope![1]!.time).toBeLessThanOrEqual(0.02);
    expect(staticEnvelope).toHaveLength(4);
    expect(staticEnvelope![2]).toMatchObject({
      method: "set",
      value: VISION_RIDE_STATIC_PEAK,
    });
    expect(staticEnvelope![2]!.time).toBeCloseTo(0.5, 5);
    runtime.teardown();
  });

  it("shapes both ride whooshes with a short attack before the release", async () => {
    vi.useFakeTimers();
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    await vi.advanceTimersByTimeAsync(1);
    runtime.startVisionRide(false);
    await vi.advanceTimersByTimeAsync(1);
    const whooshSchedule = (peak: number) =>
      FakeAudioContext.latest!.gains.map((node) => node.gain.schedule).find(
        (schedule) =>
          schedule.length === 3 &&
          schedule[0]!.method === "set" &&
          schedule[0]!.value === 0.0001 &&
          schedule[1]!.method === "ramp" &&
          schedule[1]!.value === peak &&
          schedule[2]!.method === "ramp" &&
          schedule[2]!.value === 0.0001,
      );
    const entry = whooshSchedule(0.018);
    expect(entry).toBeDefined();
    expect(entry![1]!.time).toBeCloseTo(VISION_RIDE_WHOOSH_ATTACK_SECONDS, 5);
    expect(entry![2]!.time).toBeCloseTo(VISION_RIDE_ENTRY_WHOOSH_SECONDS, 5);

    runtime.beginVisionRideExit();
    const exit = whooshSchedule(0.022);
    expect(exit).toBeDefined();
    expect(exit![1]!.time).toBeCloseTo(VISION_RIDE_WHOOSH_ATTACK_SECONDS, 5);
    expect(exit![2]!.time).toBeCloseTo(VISION_RIDE_EXIT_WHOOSH_SECONDS, 5);
    expect(VISION_RIDE_WHOOSH_ATTACK_SECONDS).toBeLessThan(
      Math.min(
        VISION_RIDE_ENTRY_WHOOSH_SECONDS,
        VISION_RIDE_EXIT_WHOOSH_SECONDS,
      ) * 0.25,
    );
    runtime.teardown();
  });

  it("rate-limits impacts and caps simultaneous positional voices", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const position = { x: 0, y: 0, z: 0 };
    expect(runtime.play("golf-turf", position)).toBe(true);
    await vi.waitFor(() =>
      expect(FakeAudioContext.latest?.sources.length).toBeGreaterThan(0),
    );
    expect(runtime.play("golf-turf", position)).toBe(false);
    for (let voice = 0; voice < 16; voice += 1)
      expect(runtime.play("golf-strike", position)).toBe(true);
    expect(runtime.snapshot().voices).toBe(12);
    const strikeSources = FakeAudioContext.latest!.sources.slice(-16);
    expect(
      new Set(strikeSources.slice(0, 4).map((source) => source.buffer)).size,
    ).toBe(4);
    runtime.teardown();
  });

  it("plays an effect on demand, then from memory, and prefetches quietly", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    const onStart = vi.fn();
    const options = {
      cue: "a",
      position: { x: 1, y: 0, z: 0 },
      gain: 0.3,
      onStart,
    };
    runtime.playEffect("/fx/a.ogg", options);
    runtime.prefetchEffects(["/fx/b.ogg"]);
    runtime.unlock();
    const requests = (file: string) =>
      vi.mocked(fetch).mock.calls.filter(([url]) => url === file).length;
    await vi.waitFor(() => expect(requests("/fx/b.ogg")).toBe(1));
    expect(requests("/fx/a.ogg")).toBe(0);
    expect(onStart).not.toHaveBeenCalled();

    runtime.playEffect("/fx/a.ogg", options);
    expect(onStart).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    runtime.playEffect("/fx/a.ogg", { ...options, position: null });
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(runtime.snapshot().voices).toBe(2);
    expect(requests("/fx/a.ogg")).toBe(1);

    runtime.setMuted(true);
    runtime.playEffect("/fx/a.ogg", options);
    expect(onStart).toHaveBeenCalledTimes(2);
    runtime.teardown();
  });

  it("never lets effects take the voices a strike or the boom needs", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const onStart = vi.fn();
    const effect = { cue: "a", position: null, gain: 0.3, onStart };
    runtime.playEffect("/fx/a.ogg", effect);
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    for (let index = 0; index < 20; index += 1)
      runtime.playEffect("/fx/a.ogg", effect);
    expect(runtime.snapshot().voices).toBe(8);
    expect(onStart).toHaveBeenCalledTimes(8);
    runtime.teardown();
  });

  it("softens, shortens and restarts an effect when asked", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const onStart = vi.fn();
    const effect = { cue: "a", position: null, gain: 0.3, onStart };
    runtime.playEffect("/fx/a.ogg", effect);
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    const context = FakeAudioContext.latest!;
    const first = context.sources.at(-1)!;
    expect(first.stop).not.toHaveBeenCalled();
    const filters = context.filters.length;

    // Two seconds long: half of it at double speed is half a second.
    const shaped = { rate: 2, length: 0.5, cutoffHz: 2_000, restarts: true };
    runtime.playEffect("/fx/a.ogg", { ...effect, ...shaped });
    const second = context.sources.at(-1)!;
    expect(first.stop).toHaveBeenCalledWith(0.25);
    expect(second.playbackRate.value).toBe(2);
    expect(second.stop).toHaveBeenCalledWith(0.5);
    expect(context.filters).toHaveLength(filters + 1);
    expect(context.filters.at(-1)!.frequency.value).toBe(2_000);

    // The second is fading by now, so a third leaves it to finish.
    context.currentTime = 0.4;
    runtime.playEffect("/fx/a.ogg", { ...effect, ...shaped });
    expect(onStart).toHaveBeenCalledTimes(3);
    expect(first.stop).toHaveBeenCalledTimes(1);
    expect(second.stop).toHaveBeenCalledTimes(1);
    runtime.teardown();
  });

  it("restarts an effect even when the effects are full", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const onStart = vi.fn();
    const busy = { cue: "busy", position: null, gain: 0.3 };
    const chime = { ...busy, cue: "chime", restarts: true, onStart };
    runtime.playEffect("/fx/a.ogg", chime);
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    for (let index = 0; index < 10; index += 1)
      runtime.playEffect("/fx/a.ogg", busy);
    expect(runtime.snapshot().voices).toBe(8);
    runtime.playEffect("/fx/a.ogg", chime);
    expect(onStart).toHaveBeenCalledTimes(2);
    runtime.teardown();
  });

  it("restarts in a full pool without cutting off anything else", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    // Prefetched only once the core pack, strikes included, is in.
    runtime.prefetchEffects(["/fx/a.ogg"]);
    await vi.waitFor(() => expect(runtime.effectReady("/fx/a.ogg")).toBe(true));
    const context = FakeAudioContext.latest!;
    const busy = { cue: "busy", position: null, gain: 0.3 };
    const chime = { ...busy, cue: "chime", restarts: true };
    const before = context.sources.length;
    for (let index = 0; index < 7; index += 1)
      runtime.playEffect("/fx/a.ogg", busy);
    runtime.playEffect("/fx/a.ogg", chime);
    for (let index = 0; index < 4; index += 1)
      runtime.play("golf-strike", { x: 0, y: 0, z: 0 });
    expect(runtime.snapshot().voices).toBe(12);

    runtime.playEffect("/fx/a.ogg", chime);
    expect(runtime.snapshot().voices).toBe(12);
    const played = context.sources.slice(before);
    expect(played).toHaveLength(13);
    played.forEach((source, index) =>
      expect(source.stop.mock.calls).toEqual(index === 7 ? [[0.25]] : []),
    );
    runtime.teardown();
  });

  it("never plays a restarted effect past its own end", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const onStart = vi.fn();
    const shaker = { cue: "a", position: null, gain: 0.3, restarts: true };
    // Fades by itself from 0.3 s and ends at 0.5 s.
    const short = { ...shaker, rate: 2, length: 0.5, onStart };
    runtime.playEffect("/fx/a.ogg", short);
    await vi.waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    const context = FakeAudioContext.latest!;
    const first = context.sources.at(-1)!;
    context.currentTime = 0.28;
    runtime.playEffect("/fx/a.ogg", short);
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(first.stop.mock.calls).toEqual([[0.5]]);
    runtime.teardown();
  });

  it("fetches a file about to be needed ahead of the core pack", async () => {
    installAudioBrowser();
    const load = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal(
      "fetch",
      vi.fn((file: string) =>
        file.startsWith("/fx/") ? load(file) : new Promise(() => undefined),
      ),
    );
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    runtime.fetchEffect("/fx/globe.ogg");
    await vi.waitFor(() =>
      expect(runtime.effectReady("/fx/globe.ogg")).toBe(true),
    );
    runtime.teardown();
  });

  it("runs a loop only while it is shaped, heard and loaded", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const context = FakeAudioContext.latest!;
    const shape = { gain: 0.2, rate: 0.8 };
    const file = "/fx/loop.ogg";
    runtime.prefetchEffects([file]);
    const loops = () =>
      context.sources.filter((source) => source.playbackRate.value === 0.8);
    await vi.waitFor(() => {
      runtime.shapeLoop(file, shape);
      expect(loops()).toHaveLength(1);
    });
    const [loop] = loops();
    runtime.shapeLoop(file, shape);
    expect(loops()).toHaveLength(1);
    expect(loop!.loop).toBe(true);
    // Every frame also books its own fade, in case it is the last.
    expect(context.gains.at(-1)!.gain.schedule.at(-1)).toMatchObject({
      value: 0,
      time: 0.25,
    });
    expect(loop!.stop).toHaveBeenLastCalledWith(0.6);
    runtime.shapeLoop(file, null);
    expect(loop!.stop).toHaveBeenLastCalledWith(0.25);

    runtime.shapeLoop(file, shape);
    expect(loops()).toHaveLength(2);
    runtime.setMuted(true);
    runtime.shapeLoop(file, shape);
    expect(loops()[1]!.stop).toHaveBeenLastCalledWith(0.25);
    runtime.setMuted(false);
    runtime.shapeLoop(file, shape);
    // Frames stopped, so it ran out; the next frame starts a new one.
    loops()[2]!.onended?.();
    runtime.shapeLoop(file, shape);
    expect(loops()).toHaveLength(4);
    runtime.teardown();
    expect(loops()[3]!.stop).toHaveBeenLastCalledWith();
  });

  describe("effects still waiting for their file", () => {
    /** Holds every /fx/ download until the test lets it finish. */
    function holdEffects() {
      installAudioBrowser();
      const held: Array<{ file: string; finish: (ok?: boolean) => void }> = [];
      const asked: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (file: string) => {
          const ok = file.startsWith("/fx/")
            ? await new Promise<boolean>((resolve) => {
                asked.push(file);
                const entry = {
                  file,
                  finish: (loaded = true) => {
                    held.splice(held.indexOf(entry), 1);
                    resolve(loaded);
                  },
                };
                held.push(entry);
              })
            : true;
          return { ok, arrayBuffer: async () => new ArrayBuffer(1) };
        }),
      );
      const finish = (file: string, ok = true) =>
        held.find((entry) => entry.file === file)!.finish(ok);
      return { held, asked, finish };
    }
    const settle = async () => {
      for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
    };
    const effect = (cue: string) => ({
      cue,
      position: null,
      gain: 0.3,
      onStart: vi.fn(),
    });

    it("stays silent once its cue is dropped", async () => {
      const { finish } = holdEffects();
      const runtime = new SceneAudioRuntime();
      runtime.unlock();
      const open = effect("open");
      const close = effect("close");
      runtime.playEffect("/fx/open.ogg", open);
      runtime.dropWaitingEffects(["open"]);
      runtime.playEffect("/fx/close.ogg", close);
      finish("/fx/close.ogg");
      await settle();
      finish("/fx/open.ogg");
      await settle();
      expect(close.onStart).toHaveBeenCalledOnce();
      expect(open.onStart).not.toHaveBeenCalled();
      runtime.teardown();
    });

    it("plays once when asked twice", async () => {
      const { finish } = holdEffects();
      const runtime = new SceneAudioRuntime();
      runtime.unlock();
      const first = effect("a");
      const second = effect("a");
      runtime.playEffect("/fx/a.ogg", first);
      runtime.playEffect("/fx/a.ogg", second);
      finish("/fx/a.ogg");
      await settle();
      expect(first.onStart).not.toHaveBeenCalled();
      expect(second.onStart).toHaveBeenCalledOnce();
      runtime.teardown();
    });

    it.each<[string, (runtime: SceneAudioRuntime) => void]>([
      [
        "muting and unmuting",
        (runtime) => {
          runtime.setMuted(true);
          runtime.setMuted(false);
        },
      ],
      [
        "hiding and showing the page",
        (runtime) => {
          runtime.visibility(true);
          runtime.visibility(false);
        },
      ],
      [
        "teardown and a new start",
        (runtime) => {
          runtime.teardown();
          runtime.unlock();
        },
      ],
    ])("is forgotten by %s", async (_name, interrupt) => {
      const { finish } = holdEffects();
      const runtime = new SceneAudioRuntime();
      runtime.unlock();
      const waiting = effect("a");
      runtime.playEffect("/fx/a.ogg", waiting);
      interrupt(runtime);
      finish("/fx/a.ogg");
      await settle();
      expect(waiting.onStart).not.toHaveBeenCalled();
      runtime.teardown();
    });

    it("reports nothing heard after a failed or late load, then can retry", async () => {
      const { finish } = holdEffects();
      const clock = vi.spyOn(performance, "now").mockReturnValue(1_000);
      const runtime = new SceneAudioRuntime();
      runtime.unlock();
      const failed = effect("a");
      runtime.playEffect("/fx/a.ogg", failed);
      finish("/fx/a.ogg", false);
      await settle();
      expect(failed.onStart).not.toHaveBeenCalled();

      const late = effect("a");
      runtime.playEffect("/fx/a.ogg", late);
      clock.mockReturnValue(1_451);
      finish("/fx/a.ogg");
      await settle();
      expect(late.onStart).not.toHaveBeenCalled();

      const retried = effect("a");
      runtime.playEffect("/fx/a.ogg", retried);
      expect(retried.onStart).toHaveBeenCalledOnce();
      clock.mockRestore();
      runtime.teardown();
    });

    it("reports nothing heard when the pool filled or the context stopped", async () => {
      const { finish } = holdEffects();
      const runtime = new SceneAudioRuntime();
      runtime.unlock();
      runtime.playEffect("/fx/full.ogg", effect("full"));
      finish("/fx/full.ogg");
      await settle();
      const capped = effect("a");
      runtime.playEffect("/fx/a.ogg", capped);
      while (runtime.snapshot().voices < 8)
        runtime.playEffect("/fx/full.ogg", effect("full"));
      finish("/fx/a.ogg");
      await settle();
      expect(capped.onStart).not.toHaveBeenCalled();
      runtime.teardown();

      runtime.unlock();
      const stopped = effect("b");
      runtime.playEffect("/fx/b.ogg", stopped);
      FakeAudioContext.latest!.state = "suspended";
      finish("/fx/b.ogg");
      await settle();
      expect(stopped.onStart).not.toHaveBeenCalled();
      runtime.teardown();
    });

    it("never has more than three prefetches running, and fetches each once", async () => {
      const { held, asked } = holdEffects();
      const runtime = new SceneAudioRuntime();
      const common = ["1", "2", "3", "4", "5"].map((n) => `/fx/${n}.ogg`);
      runtime.prefetchEffects(common);
      runtime.unlock();
      await vi.waitFor(() => expect(held).toHaveLength(3));
      runtime.prefetchEffects(["/fx/sea.ogg"]);
      runtime.setMuted(true);
      runtime.setMuted(false);
      await settle();
      expect(held).toHaveLength(3);
      held[0]!.finish();
      await settle();
      expect(asked.at(-1)).toBe("/fx/sea.ogg");
      while (held.length) {
        expect(held.length).toBeLessThanOrEqual(3);
        held[0]!.finish();
        await settle();
      }
      expect([...asked].sort()).toEqual([...common, "/fx/sea.ogg"].sort());
      runtime.teardown();
    });

    it("does not hammer a prefetch that failed", async () => {
      const { asked, held, finish } = holdEffects();
      const runtime = new SceneAudioRuntime();
      runtime.prefetchEffects(["/fx/a.ogg"]);
      runtime.unlock();
      await vi.waitFor(() => expect(held).toHaveLength(1));
      finish("/fx/a.ogg", false);
      await settle();
      expect(asked).toEqual(["/fx/a.ogg"]);
      runtime.teardown();
    });

    it("starts three fresh lanes after a teardown, and old ones start none", async () => {
      const { held, asked } = holdEffects();
      const runtime = new SceneAudioRuntime();
      runtime.prefetchEffects(["1", "2", "3", "4", "5"].map((n) => `/fx/${n}`));
      runtime.unlock();
      await vi.waitFor(() => expect(held).toHaveLength(3));
      const old = [...held];
      runtime.teardown();
      runtime.unlock();
      await vi.waitFor(() => expect(asked).toHaveLength(6));
      for (const entry of old) entry.finish();
      await settle();
      expect(asked).toHaveLength(6);
      runtime.teardown();
    });
  });

  it("gives a full pool's place to the core sounds, never to an effect", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const at = { x: 0, y: 0, z: 0 };
    const context = FakeAudioContext.latest!;
    const effect = { cue: "a", position: null, gain: 0.3 };
    runtime.playEffect("/fx/a.ogg", effect);
    await vi.waitFor(() => expect(runtime.snapshot().voices).toBe(1));
    await vi.waitFor(() => {
      runtime.play("golf-strike", at);
      expect(runtime.snapshot().voices).toBeGreaterThan(1);
    });
    while (runtime.snapshot().voices < 7) runtime.play("golf-strike", at);
    for (let index = 0; index < 5; index += 1)
      runtime.playEffect("/fx/a.ogg", effect);
    expect(runtime.snapshot().voices).toBe(12);

    // The first source is the first effect; the strikes follow it.
    const oneShots = context.sources.filter((source) => !source.loop);
    const stopped = () =>
      oneShots.map((source) => source.stop.mock.calls.length);
    runtime.playEffect("/fx/a.ogg", effect);
    runtime.play("golf-strike", at);
    expect(runtime.snapshot().voices).toBe(12);
    expect(stopped()).toEqual([1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
    // Faded, so making room is never a click.
    for (const index of [0, 7])
      expect(oneShots[index]!.stop).toHaveBeenCalledWith(0.25);
    runtime.teardown();
  });

  it("adds to the prefetch list when asked again before the pack is in", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.prefetchEffects(["/fx/common.ogg"]);
    runtime.unlock();
    runtime.prefetchEffects(["/fx/sea.ogg"]);
    const fetched = () =>
      vi.mocked(fetch).mock.calls.map(([url]) => url as string);
    await vi.waitFor(() => expect(fetched()).toContain("/fx/common.ogg"));
    expect(fetched()).toContain("/fx/sea.ogg");
    runtime.teardown();
  });

  it("keeps the Coordination boom ready for its first spatial trigger", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    const position = { x: 2, y: 1, z: -3 };

    expect(runtime.play("coordination-boom", position, 0.75)).toBe(true);
    expect(runtime.play("coordination-boom", position, 0.75)).toBe(false);
    await vi.waitFor(() =>
      expect(
        FakeAudioContext.latest?.sources.some(
          (source) => source.start.mock.calls.length > 0,
        ),
      ).toBe(true),
    );
    expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toContain(
      "/audio/stacks/coordination-boom.ogg",
    );
    runtime.teardown();
  });

  it("does not drop the first strike while its priority sample is decoding", async () => {
    let finishDecode!: (buffer: { duration: number }) => void;
    const decode = new Promise<{ duration: number }>((resolve) => {
      finishDecode = resolve;
    });
    FakeAudioContext.decodeImpl = async () => await decode;
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();

    expect(runtime.play("golf-strike", { x: 0, y: 0, z: 0 })).toBe(true);
    expect(FakeAudioContext.latest?.sources).toHaveLength(0);

    finishDecode({ duration: 2 });
    await vi.waitFor(() =>
      expect(
        FakeAudioContext.latest?.sources.some(
          (source) => source.start.mock.calls.length > 0,
        ),
      ).toBe(true),
    );
    runtime.teardown();
  });

  it("starts core ambience without waiting for unrelated one-shots", async () => {
    let finishCup!: (buffer: { duration: number }) => void;
    const cupDecode = new Promise<{ duration: number }>((resolve) => {
      finishCup = resolve;
    });
    FakeAudioContext.decodeImpl = async (data) =>
      data.byteLength === 2 ? await cupDecode : { duration: 2 };
    installAudioBrowser((path) =>
      path.includes("golf-cup") ? new ArrayBuffer(2) : new ArrayBuffer(1),
    );
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    runtime.startAmbience();

    await vi.waitFor(() =>
      expect(
        FakeAudioContext.latest?.sources.filter((source) => source.loop),
      ).toHaveLength(3),
    );
    finishCup({ duration: 2 });
    runtime.teardown();
  });

  it("keeps the cup woo accepted as a quiet positional celebration", async () => {
    installAudioBrowser();
    const runtime = new SceneAudioRuntime();
    runtime.unlock();
    expect(runtime.play("golf-win", { x: 0, y: 0, z: -20 }, 0.28)).toBe(true);
    await vi.waitFor(() =>
      expect(FakeAudioContext.latest?.sources.length).toBeGreaterThan(0),
    );
    runtime.teardown();
  });
});

describe("scene audio loading lifetime", () => {
  it("finishes the replacement load even when one sample is unavailable", async () => {
    installAudioBrowser();
    const originalFetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((...args) =>
      typeof args[0] === "string" && args[0].includes("golf-cup")
        ? Promise.resolve({ ok: false } as Response)
        : originalFetch(...args),
    );
    const runtime = new SceneAudioRuntime();
    try {
      runtime.unlock();
      await new Promise((resolve) => setTimeout(resolve, 0));
      runtime.teardown();
      runtime.unlock();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(runtime.play("golf-cup", { x: 0, y: 0, z: 0 })).toBe(false);
      expect(runtime.play("golf-win", { x: 0, y: 0, z: 0 })).toBe(true);
      expect(FakeAudioContext.latest!.sources).toHaveLength(1);
    } finally {
      runtime.teardown();
    }
  });

  it("allows a retry when the current soundtrack request fails", async () => {
    installAudioBrowser();
    const originalFetch = vi.mocked(fetch).getMockImplementation()!;
    let soundtrackRequests = 0;
    vi.mocked(fetch).mockImplementation((...args) => {
      if (
        typeof args[0] === "string" &&
        args[0].includes("synthwave-loop") &&
        ++soundtrackRequests === 1
      )
        return Promise.resolve({ ok: false } as Response);
      return originalFetch(...args);
    });
    const runtime = new SceneAudioRuntime();
    try {
      runtime.unlock();
      runtime.startVisionRide();
      await vi.waitFor(() =>
        expect(runtime.snapshot().rideStatus).toBe("failed"),
      );
      runtime.startVisionRide();
      await vi.waitFor(() =>
        expect(runtime.snapshot().rideStatus).toBe("playing"),
      );
      expect(soundtrackRequests).toBe(2);
    } finally {
      runtime.teardown();
    }
  });

  it("keeps replacement strikes queued when an old load finishes", async () => {
    installAudioBrowser();
    let finishOld!: (value: { duration: number }) => void;
    let finishNew!: (value: { duration: number }) => void;
    const oldDecode = new Promise<{ duration: number }>((resolve) => {
      finishOld = resolve;
    });
    const newDecode = new Promise<{ duration: number }>((resolve) => {
      finishNew = resolve;
    });
    let decodes = 0;
    FakeAudioContext.decodeImpl = async () => {
      decodes += 1;
      if (decodes === 1) return oldDecode;
      if (decodes === 2) return newDecode;
      return { duration: 2 };
    };
    const runtime = new SceneAudioRuntime();
    try {
      runtime.unlock();
      await vi.waitFor(() => expect(decodes).toBe(1));
      runtime.teardown();
      runtime.unlock();
      await vi.waitFor(() => expect(decodes).toBe(2));
      finishOld({ duration: 2 });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(runtime.play("golf-strike", { x: 0, y: 0, z: 0 })).toBe(true);
      finishNew({ duration: 2 });
      await vi.waitFor(() =>
        expect(FakeAudioContext.latest!.sources).toHaveLength(1),
      );
    } finally {
      finishNew({ duration: 2 });
      runtime.teardown();
    }
  });

  it.each(["response", "body"] as const)(
    "aborts a pending %s and skips decode after teardown",
    async (stage) => {
      installAudioBrowser();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let bodyStarted = false;
      vi.mocked(fetch).mockImplementationOnce(async () => {
        if (stage === "response") await gate;
        return {
          ok: true,
          arrayBuffer: async () => {
            bodyStarted = true;
            if (stage === "body") await gate;
            return new ArrayBuffer(1);
          },
        } as Response;
      });
      const decode = vi.spyOn(FakeAudioContext.prototype, "decodeAudioData");
      const runtime = new SceneAudioRuntime();
      try {
        runtime.unlock();
        if (stage === "body")
          await vi.waitFor(() => expect(bodyStarted).toBe(true));
        const signal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal;
        runtime.teardown();
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(decode).not.toHaveBeenCalled();
        expect(signal?.aborted).toBe(true);
      } finally {
        release();
        runtime.teardown();
        decode.mockRestore();
      }
    },
  );

  it("keeps the replacement ride load deduplicated when an old request finishes", async () => {
    installAudioBrowser();
    const finishRides: Array<(response: Response) => void> = [];
    const originalFetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((...args) => {
      if (typeof args[0] === "string" && args[0].includes("synthwave-loop")) {
        return new Promise<Response>((resolve) => {
          finishRides.push(resolve);
        });
      }
      return originalFetch(...args);
    });
    const runtime = new SceneAudioRuntime();
    const response = { ok: false } as Response;
    try {
      runtime.unlock();
      runtime.startVisionRide();
      runtime.teardown();
      runtime.unlock();
      runtime.startVisionRide();
      expect(finishRides).toHaveLength(2);
      finishRides[0]!(response);
      await new Promise((resolve) => setTimeout(resolve, 0));
      runtime.startVisionRide();
      expect(finishRides).toHaveLength(2);
    } finally {
      for (const finish of finishRides) finish(response);
      runtime.teardown();
    }
  });

  it("does not let an old decode restart loading in a replacement session", async () => {
    installAudioBrowser();
    let finishOldDecode!: (value: { duration: number }) => void;
    const oldDecode = new Promise<{ duration: number }>((resolve) => {
      finishOldDecode = resolve;
    });
    let decodes = 0;
    FakeAudioContext.decodeImpl = async () => {
      decodes += 1;
      return decodes === 1 ? oldDecode : { duration: 2 };
    };
    const runtime = new SceneAudioRuntime();
    try {
      runtime.unlock();
      await vi.waitFor(() => expect(decodes).toBe(1));
      runtime.teardown();
      runtime.unlock();
      await vi.waitFor(() =>
        expect(vi.mocked(fetch)).toHaveBeenCalledTimes(13),
      );
      finishOldDecode({ duration: 2 });
      // Drain the old sequential load and all of its parallel asset stages.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(13);
      expect(decodes).toBe(13);
    } finally {
      runtime.teardown();
    }
  });
});

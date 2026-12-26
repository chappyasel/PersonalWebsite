// @vitest-environment jsdom
import { coordinationCrossing } from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { globeApproach, globeSpin } from "../scene/globeCloseUpState";
import { useStacks } from "../store";
import type * as Fiber from "@react-three/fiber";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SceneSoundscape } from "./SceneSoundscape";
import { PREFETCHED_FILES, type Voicing } from "./roomSounds";
import { emitSoundCue, playCue } from "./soundCue";

type Heard = Voicing & { restarts?: boolean; onStart?: () => void };

const {
  dropWaitingEffects,
  effectReady,
  fetchEffect,
  frames: roomFrames,
  playEffect,
  prefetchEffects,
  shapeLoop,
} = vi.hoisted(() => ({
  dropWaitingEffects: vi.fn((_cues: readonly string[]) => undefined),
  effectReady: vi.fn((_file: string) => true),
  fetchEffect: vi.fn((_file: string) => undefined),
  frames: new Set<(at: number) => void>(),
  playEffect: vi.fn((_file: string, options: Heard) => options.onStart?.()),
  shapeLoop: vi.fn((_file: string, _shape: Voicing | null) => undefined),
  prefetchEffects: vi.fn((_files: readonly string[]) => undefined),
}));
vi.mock("./sceneAudio", () => ({
  sceneAudio: {
    dropWaitingEffects,
    effectReady,
    fetchEffect,
    playEffect,
    prefetchEffects,
    shapeLoop,
  },
}));
vi.mock("@react-three/fiber", async (original) => ({
  ...(await original<typeof Fiber>()),
  addEffect: (run: (at: number) => void) => {
    roomFrames.add(run);
    return () => roomFrames.delete(run);
  },
}));

/** Random enough to reach every take, and the same on every run. */
const seedDraws = () => {
  let draw = 0;
  vi.spyOn(Math, "random").mockImplementation(
    () => (draw = (draw + 0.618) % 1),
  );
};

let root: Root;
let now = 10_000;

const played = () =>
  playEffect.mock.calls.map(([file]) =>
    file.replace("/audio/stacks/fx/", "").replace(/(-[bcd])?\.ogg$/, ""),
  );
const set = (state: Partial<ReturnType<typeof useStacks.getState>>) =>
  act(() => useStacks.setState(state));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(performance, "now").mockImplementation(() => now);
  playEffect.mockClear();
  dropWaitingEffects.mockClear();
  prefetchEffects.mockClear();
  shapeLoop.mockClear();
  fetchEffect.mockClear();
  effectReady.mockReset().mockReturnValue(true);
  useStacks.setState(useStacks.getInitialState(), true);
  root = createRoot(document.createElement("div"));
  act(() => root.render(<SceneSoundscape />));
});

afterEach(() => {
  act(() => root.unmount());
  coordinationCrossing.finish();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SceneSoundscape", () => {
  it("asks for the common sounds and plays nothing by itself", () => {
    expect(prefetchEffects).toHaveBeenCalledWith(PREFETCHED_FILES);
    expect(played()).toEqual([]);
  });

  it("drops an instant repeat and never plays one take twice running", () => {
    seedDraws();
    playCue("take-book");
    playCue("take-book");
    expect(played()).toEqual(["take-book"]);
    for (let turn = 0; turn < 40; turn += 1) {
      now += 200;
      playCue("take-book");
    }
    const files = playEffect.mock.calls.map(([file]) => file);
    expect(files).toHaveLength(41);
    expect(new Set(files).size).toBe(3);
    files.forEach((file, turn) => expect(file).not.toBe(files[turn - 1]));
  });

  it("plays a take that is in rather than wait for another", () => {
    seedDraws();
    prefetchEffects.mockClear();
    const base = "/audio/stacks/fx/take-book.ogg";
    effectReady.mockImplementation((file) => file === base);
    for (let turn = 0; turn < 20; turn += 1) {
      playCue("take-book");
      now += 200;
    }
    expect(new Set(playEffect.mock.calls.map(([file]) => file))).toEqual(
      new Set([base]),
    );
    // Queued behind the lanes, not started on top of them.
    const queued = prefetchEffects.mock.calls.flatMap(([files]) => files);
    expect(new Set(queued)).toEqual(
      new Set([
        "/audio/stacks/fx/take-book-b.ogg",
        "/audio/stacks/fx/take-book-c.ogg",
      ]),
    );
    expect(fetchEffect).not.toHaveBeenCalled();
  });

  it("starts a prop's voice over when it is pressed again", () => {
    playCue("shaker");
    now += 250;
    playCue("shaker");
    expect(played()).toEqual(["shaker", "shaker"]);
    expect(playEffect.mock.calls[1]![1].restarts).toBe(true);
  });

  it("makes a hard throw louder, brighter and longer than a set-down", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const land = (speed: number) => {
      now += 500;
      emitSoundCue({
        type: "impact",
        id: "book:a",
        speed,
        at: { x: 0, y: 0, z: 0 },
        massKg: 1,
        ground: false,
      });
      return playEffect.mock.lastCall![1];
    };
    const soft = land(1);
    const hard = land(6);
    expect(hard.gain).toBeGreaterThan(soft.gain * 2);
    expect(hard.cutoffHz).toBeGreaterThan(soft.cutoffHz! * 2);
    expect(hard.length).toBeGreaterThan(soft.length!);
    expect(hard.rate).toBeGreaterThan(soft.rate);
  });

  it("follows the globe's spin for as long as it is up and turning", () => {
    const frame = () => {
      now += 16;
      for (const run of roomFrames) run(now);
      return shapeLoop.mock.lastCall![1];
    };
    expect(roomFrames.size).toBe(0);
    act(() => globeApproach.set(true));
    expect(fetchEffect).toHaveBeenLastCalledWith(
      "/audio/stacks/fx/globe-spin.ogg",
    );
    globeSpin.state.velocity = -2.4;
    const fast = frame()!;
    globeSpin.state.velocity = 0.6;
    const slow = frame()!;
    expect(fast.gain).toBeGreaterThan(slow.gain);
    expect(fast.rate).toBeGreaterThan(slow.rate);
    globeSpin.state.velocity = 0.045;
    expect(frame()).toBeNull();
    globeSpin.state.velocity = 2;
    act(() => globeApproach.set(false));
    expect(roomFrames.size).toBe(0);
    expect(shapeLoop.mock.lastCall![1]).toBeNull();
    globeSpin.state.velocity = 0;
    expect(played()).toEqual([]);
  });

  it("does not spend the cooldown on a sound nobody heard", () => {
    playEffect.mockImplementationOnce(() => undefined);
    playCue("take-book");
    playCue("take-book");
    playCue("take-book");
    expect(played()).toEqual(["take-book", "take-book"]);
  });

  it("drops a waiting opposite even when the new cue is too soon to be heard", () => {
    playCue("lamp-on");
    playCue("lamp-off");
    dropWaitingEffects.mockClear();
    playCue("lamp-on");
    expect(played()).toEqual(["lamp-on", "lamp-off"]);
    expect(dropWaitingEffects).toHaveBeenCalledWith(["lamp-off"]);
  });

  it("drops a waiting pickup when a prop lands, not when one is tapped", () => {
    const dropped = () => dropWaitingEffects.mock.calls.flatMap(([n]) => n);
    emitSoundCue({ type: "tapped", id: "grab:kettle:about" });
    expect(played()).toEqual(["drop-metal"]);
    expect(dropped()).toEqual([]);
    emitSoundCue({
      type: "impact",
      id: "book:a",
      speed: 3,
      at: { x: 0, y: 0, z: 0 },
      massKg: 1,
      ground: false,
    });
    expect(dropped()).toEqual(
      expect.arrayContaining(["take-book", "take-glass"]),
    );
  });

  it("sounds a pickup, a first tap and a prop with its own voice", () => {
    set({ dragging: "grab:barbell" });
    set({ dragging: null });
    now += 200;
    set({ focusedInteraction: "grab:mug" });
    now += 200;
    set({ focusedInteraction: "grab:harmonica:talks" });
    expect(played()).toEqual(["take-iron", "take-ceramic", "harmonica"]);
  });

  it("answers every click on a prop with nothing behind it, once", () => {
    const click = () => {
      set({ focusedInteraction: "grab:harmonica:talks" });
      emitSoundCue({ type: "tapped", id: "grab:harmonica:talks" });
    };
    click();
    expect(played()).toEqual(["harmonica"]);
    now += 2_000;
    click();
    expect(played()).toEqual(["harmonica", "harmonica"]);
  });

  it("follows the room's state", () => {
    set({ seated: true });
    dropWaitingEffects.mockClear();
    set({ seated: false });
    expect(dropWaitingEffects).toHaveBeenCalledWith(["chair-sit"]);
    set({ pendingBookId: "abc" });
    set({ bookModalReturning: true });
    expect(played()).toEqual(["chair-sit", "book-open", "book-close"]);
  });

  it("stays silent for what makes no noise in life", () => {
    set({ pixelLook: "palette" });
    set({ activeUnit: useStacks.getState().activeUnit + 1 });
    set({ dragging: "golf-ball:about-1" });
    emitSoundCue({ type: "activated", id: "sky:jasper", motionSkipped: false });
    expect(played()).toEqual([]);
  });

  it("keeps quiet for an activation under reduced motion", () => {
    emitSoundCue({
      type: "activated",
      id: "sky:goldengate",
      motionSkipped: true,
    });
    expect(played()).toEqual([]);
    emitSoundCue({
      type: "activated",
      id: "sky:goldengate",
      motionSkipped: false,
    });
    expect(played()).toEqual(["fireworks"]);
  });

  it("thins a pile of landings and skips the ones too soft to hear", () => {
    const land = (id: string, speed: number) =>
      emitSoundCue({
        type: "impact",
        id,
        speed,
        at: { x: 0, y: 0, z: 0 },
        massKg: 1,
        ground: false,
      });
    land("grab:mug", 0.1);
    expect(played()).toEqual([]);
    land("grab:mug", 3);
    land("grab:barbell", 3);
    now += 60;
    land("grab:mug", 3);
    land("grab:barbell", 3);
    expect(played()).toEqual(["drop-ceramic", "drop-iron"]);
  });

  it("lets two props land in the grass, or beside a tap, close together", () => {
    const land = (id: string, ground: boolean) =>
      emitSoundCue({
        type: "impact",
        id,
        speed: 3,
        at: { x: 0, y: 0, z: 0 },
        massKg: 1,
        ground,
      });
    land("grab:mug", true);
    now += 50;
    land("grab:barbell", true);
    expect(played()).toEqual(["drop-grass", "drop-grass"]);
    now += 50;
    emitSoundCue({ type: "tapped", id: "grab:kettle:about" });
    land("grab:trophy", false);
    now += 20;
    emitSoundCue({ type: "tapped", id: "grab:kettle:about" });
    expect(played().slice(2)).toEqual(["drop-metal", "drop-metal"]);
  });

  it("breaks the globe on the crossing's own clock", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
      frames.push(run),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    coordinationCrossing.begin({ glass: {} } as never);
    const { playback } = coordinationCrossing.getSnapshot().run!;
    const at = (share: number) => {
      playback!.elapsedMs = share * SEA_CROSSING_MS;
      frames.pop()?.(0);
    };
    expect(played()).toEqual([]);
    at(0.05);
    expect(played()).toEqual(["glass-crack"]);
    at(0.21);
    at(0.3);
    expect(played()).toEqual(["glass-crack", "glass-break", "sea-rise"]);
    expect(frames).toHaveLength(0);
  });
});

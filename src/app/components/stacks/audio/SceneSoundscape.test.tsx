// @vitest-environment jsdom
import { coordinationCrossing } from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { useStacks } from "../store";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SceneSoundscape } from "./SceneSoundscape";
import { PREFETCHED_FILES } from "./roomSounds";
import { emitSoundCue, playCue } from "./soundCue";

const { dropWaitingEffects, playEffect, prefetchEffects } = vi.hoisted(() => ({
  dropWaitingEffects: vi.fn((_cues: readonly string[]) => undefined),
  playEffect: vi.fn((_file: string, options: { onStart?: () => void }) =>
    options.onStart?.(),
  ),
  prefetchEffects: vi.fn(),
}));
vi.mock("./sceneAudio", () => ({
  sceneAudio: { dropWaitingEffects, playEffect, prefetchEffects },
}));

let root: Root;
let now = 10_000;

const played = () =>
  playEffect.mock.calls.map(([file]) =>
    file.replace("/audio/stacks/fx/", "").replace(".ogg", ""),
  );
const set = (state: Partial<ReturnType<typeof useStacks.getState>>) =>
  act(() => useStacks.setState(state));
const render = (dark: boolean, themeChoice = "system") =>
  act(() =>
    root.render(<SceneSoundscape dark={dark} themeChoice={themeChoice} />),
  );

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(performance, "now").mockImplementation(() => now);
  playEffect.mockClear();
  dropWaitingEffects.mockClear();
  prefetchEffects.mockClear();
  useStacks.setState(useStacks.getInitialState(), true);
  root = createRoot(document.createElement("div"));
  render(false);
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

  it("uses the takes in turn and drops an instant repeat", () => {
    playCue("take-book");
    playCue("take-book");
    now += 200;
    playCue("take-book");
    now += 200;
    playCue("take-book");
    expect(played()).toEqual(["take-book", "take-book-b", "take-book"]);
  });

  it("does not spend the cooldown on a sound nobody heard", () => {
    playEffect.mockImplementationOnce(() => undefined);
    playCue("take-book");
    playCue("take-book");
    playCue("take-book");
    expect(played()).toEqual(["take-book", "take-book"]);
  });

  it("drops a waiting opposite even when the new cue is too soon to be heard", () => {
    playCue("chair-sit");
    playCue("chair-stand");
    dropWaitingEffects.mockClear();
    playCue("chair-sit");
    expect(played()).toEqual(["chair-sit", "chair-stand"]);
    expect(dropWaitingEffects).toHaveBeenCalledWith(["chair-stand"]);
  });

  it("drops a pickup still waiting when the prop lands", () => {
    playCue("drop-book");
    expect(dropWaitingEffects.mock.calls[0]![0]).toEqual(
      expect.arrayContaining(["take-book", "club-lift"]),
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
    set({ seated: false });
    set({ pixelLook: "palette" });
    set({ pixelLook: "off" });
    set({ pendingBookId: "abc" });
    set({ bookModalReturning: true });
    set({ activeUnit: useStacks.getState().activeUnit + 1 });
    expect(played()).toEqual([
      "chair-sit",
      "chair-stand",
      "pixel-8",
      "pixel-off",
      "book-open",
      "book-close",
      "travel",
    ]);
  });

  it("keeps quiet for an activation under reduced motion", () => {
    emitSoundCue({ type: "activated", id: "sky:jasper", motionSkipped: true });
    expect(played()).toEqual([]);
    emitSoundCue({ type: "activated", id: "sky:jasper", motionSkipped: false });
    expect(played()).toEqual(["jasper"]);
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

  it("sounds a theme switch only when a visitor made it", () => {
    render(true);
    render(false);
    expect(played()).toEqual([]);
    render(true, "dark");
    render(false, "light");
    expect(played()).toEqual(["dusk", "dawn"]);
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

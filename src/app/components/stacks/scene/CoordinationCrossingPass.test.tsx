// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CoordinationCrossingPass } from "./CoordinationCrossingPass";
import { coordinationCrossing } from "./coordinationCrossing";

const { draw, ticks } = vi.hoisted(() => ({
  draw: vi.fn<(t: number) => void>(),
  ticks: new Map<number, (state: unknown) => void>(),
}));

vi.mock("@react-three/fiber", () => ({
  useFrame: (tick: (state: unknown) => void, priority = 0) =>
    ticks.set(priority, tick),
}));
vi.mock("./coordinationTide", () => ({
  keepWhole: () => ({ picture: { dispose: vi.fn() } }),
  createTide: () => ({ draw, dispose: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  coordinationCrossing.finish();
  document.body.replaceChildren();
  ticks.clear();
  draw.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mountTide() {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const host = document.createElement("div");
  host.id = "cr-underlay";
  document.body.appendChild(host);
  coordinationCrossing.begin({
    startedAt: performance.now(),
    theme: "dark",
    origin: { x: 0, y: 0 },
    glass: { x: 4, y: 10, diameter: 80, image: "/sun.webp" },
  });
  render(<CoordinationCrossingPass />);
  const renderRoom = vi.fn();
  const frame = (ms: number, priority = 2) =>
    act(() => {
      vi.advanceTimersByTime(ms);
      ticks.get(2)!({
        internal: { priority },
        gl: {
          render: renderRoom,
          getContext: () => ({ isContextLost: () => false }),
        },
      });
    });
  // The first frame only keeps a picture of the globe before it breaks.
  frame(0);
  expect(draw).not.toHaveBeenCalled();
  expect(coordinationCrossing.getSnapshot().captured).toBeFalsy();
  return { host, frame, renderRoom };
}

it("shows the opening flood even if the first rendered frame is four seconds late", () => {
  const { frame } = mountTide();
  frame(4000);
  expect(draw.mock.calls[0]?.[0]).toBe(0);
  frame(1600);
  expect(draw.mock.calls[1]?.[0]).toBeLessThan(0.1);
});

it("keeps drawing the room under the poster if the second tide frame fails", () => {
  const { host, frame, renderRoom } = mountTide();
  frame(16);
  expect(host.dataset.drawing).toBe("true");
  expect(coordinationCrossing.getSnapshot().captured).toBe(true);
  draw.mockImplementationOnce(() => {
    throw new Error("failed to render the tide");
  });
  frame(16, 1);
  expect(host.dataset.drawing).toBeUndefined();
  expect(host.dataset.captured).toBe("true");

  expect(coordinationCrossing.getSnapshot().run?.playback?.fallback).toBe(true);
  expect(renderRoom).toHaveBeenCalledTimes(1);
  frame(16, 1);
  expect(renderRoom).toHaveBeenCalledTimes(2);
  expect(draw).toHaveBeenCalledTimes(2);
  cleanup();
  expect(host.dataset.captured).toBeUndefined();
});

it("puts the globe back on the shelf when the tide can't be drawn", () => {
  const { frame, renderRoom } = mountTide();
  const globe = { visible: true };
  const hide = () => ticks.get(0)!({ scene: { getObjectByName: () => globe } });
  hide();
  expect(globe.visible).toBe(false);
  draw.mockImplementationOnce(() => {
    throw new Error("failed to render the tide");
  });
  const shown: boolean[] = [];
  renderRoom.mockImplementation(() => shown.push(globe.visible));
  frame(16, 1);
  // The clean picture first, then the room as it was.
  expect(shown).toEqual([false, true]);
  hide();
  expect(globe.visible).toBe(true);
});

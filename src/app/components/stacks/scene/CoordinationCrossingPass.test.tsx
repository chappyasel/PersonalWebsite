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

it("shows the opening flood even if the first rendered frame is four seconds late", () => {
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
  const frame = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
      ticks.get(2)!({
        internal: { priority: 2 },
        gl: { getContext: () => ({ isContextLost: () => false }) },
      });
    });
  frame(4000);
  expect(draw.mock.calls[0]?.[0]).toBe(0);
  frame(1600);
  expect(draw.mock.calls[1]?.[0]).toBeLessThan(0.1);
});

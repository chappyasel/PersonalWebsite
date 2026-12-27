import { expect, it } from "vitest";

import {
  type Climb,
  bladeMask,
  climb,
  loadingLabel,
  loadingTarget,
} from "./numberClimb";

const GATES = ["starting", "assets", "firstFrame", "meadow"] as const;

it("reads 3.00 only once every gate has opened", () => {
  for (const gate of GATES)
    expect(loadingLabel(loadingTarget(gate, 60_000, 1))).not.toBe("3.00");
  expect(loadingLabel(loadingTarget("opening", 0, 0))).toBe("3.00");
});

it("never passes the next gate's mark while a gate stays shut", () => {
  const next = [...GATES.slice(1), "opening"] as const;
  GATES.forEach((gate, index) =>
    expect(loadingTarget(gate, 60_000, 1)).toBeLessThanOrEqual(
      loadingTarget(next[index]!, 0, 0),
    ),
  );
});

it("lets the loader move the number inside the assets gate alone", () => {
  expect(loadingTarget("assets", 0, 0.5)).toBeGreaterThan(
    loadingTarget("assets", 0, 0),
  );
  expect(loadingTarget("firstFrame", 0, 1)).toBe(
    loadingTarget("firstFrame", 0, 0),
  );
});

it("holds its place when the loader starts a new batch", () => {
  const held: Climb = { value: 0.5, speed: 0 };
  expect(climb(held, loadingTarget("assets", 0, 0), 16, 7).value).toBe(0.5);
});

it("eases through a stalled frame and still arrives", () => {
  const stalled = climb({ value: 0.2, speed: 0 }, 1, 900, 16);
  expect(stalled.value).toBeLessThan(0.5);
  let state = stalled;
  let label = loadingLabel(state.value);
  for (let frame = 0; frame < 60; frame++) {
    state = climb(state, 1, 16, 16);
    expect(loadingLabel(state.value) >= label).toBe(true);
    label = loadingLabel(state.value);
  }
  expect(label).toBe("3.00");
});

it("draws the same blades every time", () => {
  expect(bladeMask()).toBe(bladeMask());
});

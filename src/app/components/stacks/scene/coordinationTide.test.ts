import { Vector2 } from "three";
import { describe, expect, it } from "vitest";

import {
  SEA_CROSSING_MS,
  SeaPlayback,
  TIDE_MS_PER_SECOND,
  tideHour,
} from "./coordinationHandoff";
import { globePose, waterline } from "./coordinationTide";

describe("the shelf's last floating object", () => {
  it.each([
    [1080, 680, 0.5],
    [390, 844, 0.5],
    [720, 375, 0.84],
  ] as const)(
    "takes the globe from its own shelf position to CR at %i by %i",
    (w, h, horizon) => {
      const at = (t: number) =>
        globePose(t, new Vector2(0.36, 0.2), 0.08, w, h, horizon);
      expect(at(0)).toMatchObject({ x: 0.36, y: 0.2, scale: 1 });
      expect(at(1.95).y).toBeGreaterThan(at(1.6).y);
      const end = at(SEA_CROSSING_MS / TIDE_MS_PER_SECOND);
      const radius = Math.min(0.063 * w, Math.min(36, Math.max(18, h * 0.037)));
      const firstSeaFrame = at(2.95);
      expect(firstSeaFrame.x).toBeCloseTo(end.x, 5);
      expect(firstSeaFrame.scale).toBeCloseTo(end.scale, 5);
      expect(waterline(2.95, horizon)).toBeCloseTo(horizon + 0.057, 5);
      expect(Math.abs(firstSeaFrame.y - end.y) * h).toBeLessThan(2);
      expect(end.x).toBeCloseTo(0.21);
      expect(end.scale * h * 0.08).toBeCloseTo(radius);
      expect(end.y + (0.46 * radius) / h).toBeCloseTo(horizon + 0.057);
      expect(waterline(4, horizon)).toBeCloseTo(horizon + 0.057);
    },
  );

  it("lifts a low globe only after release without first snapping to the water", () => {
    const at = (t: number) =>
      globePose(t, new Vector2(0.28, 0.7), 0.08, 1080, 680, 0.5);
    for (const t of [0, 0.94, 1.54])
      expect(at(t)).toEqual({ x: 0.28, y: 0.7, scale: 1, turn: 0 });
    expect(at(1.541).y).toBeCloseTo(0.7, 5);
    expect(at(1.8).y).toBeLessThan(0.7);
  });

  it("starts its bounce exactly where the moving water meets the shrinking globe", () => {
    const hit = 1.9;
    const radius = 0.08;
    const at = (y: number, t: number) =>
      globePose(t, new Vector2(0.38, y), radius, 1080, 680, 0.5);
    const contact = waterline(hit, 0.5) - radius * at(0, hit).scale * 0.46;
    const start = contact - 1.55 * (hit - 1.54) ** 2;
    expect(at(start, hit - 0.0001).y).toBeLessThan(contact);
    expect(at(start, hit).y).toBeCloseTo(contact, 6);
    expect(at(start, hit + 0.0001).y).toBeGreaterThan(contact);
  });

  it("keeps the epoch of the click through a change of day", () => {
    const click = Date.UTC(2026, 11, 19, 23, 59, 58) - performance.timeOrigin;
    expect(tideHour(click)).toBe(23);
    expect(tideHour(click + SEA_CROSSING_MS)).toBe(0);
  });
});

it.each([100, 500])(
  "finishes the wave within nine seconds at a steady %i ms per frame",
  (gap) => {
    const clock = new SeaPlayback();
    for (let ms = 0; ms <= 9000; ms += gap) clock.step(ms);
    expect(clock.elapsedMs).toBe(SEA_CROSSING_MS);
  },
);

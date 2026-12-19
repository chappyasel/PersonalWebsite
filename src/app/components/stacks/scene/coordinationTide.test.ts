import { Vector2 } from "three";
import { describe, expect, it } from "vitest";

import { SEA_CROSSING_MS, tideHour } from "./coordinationHandoff";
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
      const end = at(SEA_CROSSING_MS / 1000);
      const radius = Math.min(0.063 * w, Math.min(36, Math.max(18, h * 0.037)));
      expect(end.x).toBeCloseTo(0.21);
      expect(end.scale * h * 0.08).toBeCloseTo(radius);
      expect(end.y + (0.46 * radius) / h).toBeCloseTo(horizon + 0.057);
      expect(waterline(4, horizon)).toBeCloseTo(horizon + 0.057);
    },
  );

  it("keeps the epoch of the click through a change of day", () => {
    const click = Date.UTC(2026, 11, 19, 23, 59, 58) - performance.timeOrigin;
    expect(tideHour(click)).toBe(23);
    expect(tideHour(click + SEA_CROSSING_MS)).toBe(0);
  });
});

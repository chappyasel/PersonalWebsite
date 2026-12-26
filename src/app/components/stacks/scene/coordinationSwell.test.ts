import { describe, expect, it } from "vitest";

import { Swell } from "./coordinationSwell";

const total = (values: Float32Array) => values.reduce((a, b) => a + b, 0);
const most = (values: Float32Array) =>
  values.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
const run = (sea: Swell, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) sea.run(1 / 60);
};

describe("the sea's surface", () => {
  it("stays flat until something falls in", () => {
    const sea = new Swell(1.6, 0.53);
    run(sea, 1);
    expect(sea.awake).toBe(false);
    expect(most(sea.height)).toBe(0);
  });

  it("sends waves out from where it was hit, and calms down", () => {
    const sea = new Swell(1.6, 0.53);
    sea.push(104, 60, 4, 0.8, 1);
    const hit = most(sea.height);
    const away = 60 * sea.columns + 104 + 22;
    expect(Math.abs(sea.height[away]!)).toBeLessThan(1e-6);
    let passed = 0;
    for (let i = 0; i < 150; i++) {
      sea.run(1 / 60);
      passed = Math.max(passed, Math.abs(sea.height[away]!));
    }
    expect(passed).toBeGreaterThan(0.01);
    run(sea, 5);
    expect(most(sea.height)).toBeLessThan(0.05 * hit);
    expect(most(sea.foam)).toBeLessThan(0.01);
  });

  it("keeps the sea's volume when it is dented", () => {
    const sea = new Swell(1.6, 0.53);
    sea.push(104, 60, 5, 1);
    expect(Math.abs(total(sea.height))).toBeLessThan(0.5);
  });

  it.each([0.46, 1.6, 2.4])(
    "never blows up under a pour at %f wide",
    (aspect) => {
      const sea = new Swell(aspect, 0.5);
      for (let i = 0; i < 240; i++) {
        for (let n = 0; n < 40; n++)
          sea.push(60 + ((i * 31 + n * 17) % 90), 40 + (n % 30), 1.4, 0.05);
        sea.run(1 / 60);
      }
      expect(most(sea.height)).toBeLessThan(6);
      run(sea, 8);
      expect(most(sea.height)).toBeLessThan(0.1);
    },
  );

  it("puts a place in the window where CR's sea has it", () => {
    const sea = new Swell(1.6, 0.5);
    const middle = sea.place(0.5, 0.7, 1.6);
    expect(middle.column).toBe(sea.columns / 2);
    // Six metres of eye over a fifth of the window's height.
    expect(middle.tall * sea.cell).toBeCloseTo(30);
    expect(middle.row * sea.cell + sea.near).toBeCloseTo(6 / (1.4004 * 0.2));
    // Everything the window shows from the shelf down is on the sheet.
    for (const x of [0, 1]) {
      const { column, row } = sea.place(x, 0.7, 1.6);
      expect(column).toBeGreaterThan(0);
      expect(column).toBeLessThan(sea.columns);
      expect(row).toBeLessThan(sea.rows);
    }
    expect(sea.place(0.5, 1, 1.6).row).toBeGreaterThan(0);
  });

  it.each([
    [390, 752, 0.5],
    [320, 568, 0.6],
    [720, 375, 0.84],
    [1440, 813, 0.53],
    [2560, 1080, 0.5],
  ])("reaches both ends of the waterline at %i by %i", (w, h, horizon) => {
    const sea = new Swell(w / h, horizon);
    const line = horizon + 0.4 * (1 - horizon);
    for (const x of [0, 1]) {
      const { column, row } = sea.place(x, line, w / h);
      expect(column).toBeGreaterThan(14);
      expect(column).toBeLessThan(sea.columns - 14);
      expect(row).toBeLessThan(sea.rows - 14);
    }
  });
});

import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GlobeSea, SEA_GRID, levelWith } from "./coordinationSea";

const rest = new THREE.Vector3();
const flat = new THREE.Vector2();
const run = (
  sea: GlobeSea,
  seconds: number,
  a = rest,
  push = flat,
  fps = 60,
) => {
  for (let i = 0; i < Math.round(seconds * fps); i++)
    sea.update(1 / fps, a, push);
};
const swell = (sea: GlobeSea) => Math.max(...sea.height.map(Math.abs));

describe("the water in the Coordination globe", () => {
  it("lies still until something moves the globe", () => {
    const sea = new GlobeSea();
    run(sea, 2);
    expect(sea.up.y).toBe(1);
    expect(swell(sea)).toBe(0);
  });

  it.each([30, 60, 120])(
    "piles up behind a push, swings past level and settles at %i fps",
    (fps) => {
      const sea = new GlobeSea();
      run(sea, 0.2, new THREE.Vector3(6, 0, 0), new THREE.Vector2(6, 0), fps);
      // Its surface faces the way the globe speeds up: low in front, high behind.
      expect(sea.up.x).toBeGreaterThan(0.2);
      expect(swell(sea)).toBeGreaterThan(0.0002);
      let least = 1;
      for (let i = 0; i < fps; i++) {
        sea.update(1 / fps, rest, flat);
        least = Math.min(least, sea.up.x);
      }
      expect(least).toBeLessThan(-0.1);
      run(sea, 9, rest, flat, fps);
      expect(Math.abs(sea.up.x)).toBeLessThan(0.01);
      expect(swell(sea)).toBeLessThan(0.0004);
    },
  );

  it("keeps its volume and stays bounded through a hard shake", () => {
    const sea = new GlobeSea();
    const a = new THREE.Vector3();
    const push = new THREE.Vector2();
    for (let i = 0; i < 600; i++) {
      push.set(i % 7 < 3 ? 30 : -30, i % 11 < 5 ? 30 : -30);
      a.set(push.x, i % 5 < 2 ? -30 : 20, push.y);
      sea.update(1 / 60, a, push);
      expect(sea.up.length()).toBeCloseTo(1);
    }
    expect(sea.up.y).toBeGreaterThan(0);
    expect(swell(sea)).toBeLessThan(0.03);
    expect(sea.height.reduce((sum, h) => sum + h, 0)).toBeCloseTo(0, 3);
  });

  it("sends a ring out from where it is pressed", () => {
    const sea = new GlobeSea();
    sea.press(0, 0, 0.02, 0.2);
    run(sea, 1 / 30);
    const edge = () =>
      Math.abs(sea.height[(SEA_GRID / 2) * SEA_GRID + SEA_GRID - 4]!);
    expect(sea.sample(0, 0)).toBeLessThan(-0.001);
    const before = edge();
    run(sea, 0.3);
    expect(edge()).toBeGreaterThan(before);
  });

  it("bounces a wave off the wall instead of passing it to the far side", () => {
    const sea = new GlobeSea();
    const row = (SEA_GRID / 2) * SEA_GRID;
    sea.press(-0.095, 0, 0.012, 0.3);
    run(sea, 1 / 30);
    expect(sea.height[row]!).toBeLessThan(-0.001);
    // Volume evens out everywhere at once. Nothing else has arrived yet.
    expect(sea.height[row + SEA_GRID - 1]!).toBeCloseTo(
      sea.height[row + SEA_GRID - 8]!,
      7,
    );
  });

  it("stays flat for reduced motion, however the globe moves", () => {
    const sea = new GlobeSea();
    for (let i = 0; i < 30; i++)
      sea.update(
        1 / 60,
        new THREE.Vector3(20, 0, 0),
        new THREE.Vector2(i % 2 ? 20 : -20, 0),
        true,
      );
    expect(sea.up.toArray()).toEqual([0, 1, 0]);
    expect(swell(sea)).toBe(0);
  });
});

it("levels the sea through a full roll without a snap, then faces front", () => {
  const frame = new THREE.Quaternion();
  const last = new THREE.Quaternion();
  const up = new THREE.Vector3();
  for (let i = 0; i <= 120; i++) {
    const roll = (i / 120) * Math.PI * 2;
    up.set(Math.sin(roll), Math.cos(roll), 0.05).normalize();
    levelWith(frame, up, 1 / 60);
    const level = new THREE.Vector3(0, 1, 0).applyQuaternion(frame);
    expect(level.distanceTo(up)).toBeLessThan(1e-5);
    if (i) expect(frame.angleTo(last)).toBeLessThan(0.3);
    last.copy(frame);
  }
  up.set(0, 1, 0);
  for (let i = 0; i < 300; i++) levelWith(frame, up, 1 / 60);
  expect(frame.angleTo(new THREE.Quaternion())).toBeLessThan(0.02);
});

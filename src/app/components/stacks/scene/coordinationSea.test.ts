import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GlobeSea, levelWith } from "./coordinationSea";
import { SEA_LEVEL, SEA_RADIUS } from "./coordinationSeaGeometry";

const NONE = new THREE.Vector3();
const shove = new THREE.Vector3(14, 0, 0);
const back = new THREE.Vector3(-14, 0, 0);

/** The middle of all the water, which can only sink if some goes missing. */
function middle(sea: GlobeSea) {
  const { at, count } = sea.fluid;
  const sum = new THREE.Vector3();
  for (let p = 0; p < at.length; p += 3)
    sum.add(new THREE.Vector3().fromArray(at, p));
  return sum.divideScalar(count);
}
function widest(sea: GlobeSea) {
  const { at } = sea.fluid;
  let most = 0;
  for (let p = 0; p < at.length; p += 3)
    most = Math.max(most, Math.hypot(at[p]!, at[p + 1]!, at[p + 2]!));
  return most;
}
function run(
  sea: GlobeSea,
  seconds: number,
  fps: number,
  pull: (t: number) => THREE.Vector3,
) {
  for (let f = 0; f < seconds * fps; f++) sea.update(1 / fps, pull(f / fps));
}

describe("the water in the globe", () => {
  it("lies flat and does no work until something moves it", () => {
    const sea = new GlobeSea();
    expect(sea.asleep).toBe(true);
    expect(sea.update(1 / 60, NONE)).toBe(false);
    expect(sea.heightAt(0.03, -0.02)).toBeCloseTo(SEA_LEVEL, 5);
  });

  it.each([30, 60, 120])(
    "piles up against the glass and settles again at %i fps",
    (fps) => {
      const sea = new GlobeSea();
      const start = middle(sea);
      run(sea, 0.12, fps, () => shove);
      // Pushed right, the water is left behind on the left.
      expect(middle(sea).x).toBeLessThan(-0.012);
      expect(sea.heightAt(-0.06, 0)).toBeGreaterThan(sea.heightAt(0.05, 0));
      run(sea, 0.12, fps, () => back);
      let end = middle(sea);
      for (let f = 0; f < 8 * fps && !sea.asleep; f++) {
        end = middle(sea);
        sea.update(1 / fps, NONE);
      }
      expect(sea.asleep).toBe(true);
      expect(Math.abs(end.x)).toBeLessThan(0.006);
      // It keeps its volume, so it settles where it started by itself.
      expect(Math.abs(end.y - start.y)).toBeLessThan(0.006);
      end = middle(sea);
      expect(sea.heightAt(0, 0)).toBeCloseTo(SEA_LEVEL, 5);
      // What pours out of a sleeping globe is what it shows.
      expect(end.distanceTo(start)).toBeLessThan(1e-9);
    },
    20000,
  );

  it("throws drops clear of the surface in a hard shake and keeps them in", () => {
    const sea = new GlobeSea();
    let highest = -1;
    for (let f = 0; f < 90; f++) {
      sea.update(1 / 60, f % 20 < 10 ? shove : back);
      const { at } = sea.fluid;
      for (let p = 1; p < at.length; p += 3)
        highest = Math.max(highest, at[p]!);
    }
    expect(highest).toBeGreaterThan(0.03);
    expect(widest(sea)).toBeLessThan(SEA_RADIUS);
    expect(sea.fluid.at.every(Number.isFinite)).toBe(true);
  });

  it("dips where it is pressed", () => {
    const sea = new GlobeSea();
    sea.push(0, SEA_LEVEL, 0, 0.03, 0, -0.9, 0);
    run(sea, 0.07, 60, () => NONE);
    expect(sea.heightAt(0, 0)).toBeLessThan(sea.heightAt(0.06, 0) - 0.004);
  });

  it("goes flat at once for reduced motion", () => {
    const sea = new GlobeSea();
    run(sea, 0.2, 60, () => shove);
    expect(sea.update(1 / 60, shove, true)).toBe(true);
    expect(sea.asleep).toBe(true);
    expect(sea.heightAt(0.05, 0)).toBeCloseTo(SEA_LEVEL, 5);
    expect(sea.update(1 / 60, shove, true)).toBe(false);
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

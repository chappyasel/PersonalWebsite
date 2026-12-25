import * as THREE from "three";

import { SEA_LEVEL, SEA_RADIUS } from "./coordinationSeaGeometry";

// The water in the Coordination globe. Two motions add up to a slosh. The whole
// surface swings level like a pendulum, so it leans when the globe is carried
// and stays level when the globe tips. Waves run over it on a small grid,
// pushed by the glass wall and by the floating mark. Every plane at one distance
// from the middle of a ball cuts off the same volume, so tipping loses no water.
export const SEA_GRID = 32;
const GRAVITY = 9.81;
/** Radians a second: about 1.3 swings, slower than water this small, to give
 * it the weight of a sea. */
const SWING = 8.4;
const DAMPING = 0.085;
const MAX_LEAN = 0.85;
const STEP = 1 / 120;
const WAVE_SPEED = 0.26;
const WAVE_LIMIT = 0.014;
const SURFACE_RADIUS = Math.sqrt(SEA_RADIUS ** 2 - SEA_LEVEL ** 2);
const CELL = (2 * SURFACE_RADIUS) / SEA_GRID;
const UP = new THREE.Vector3(0, 1, 0);

/** The resting swell. The shader draws the same sum (coordinationSeaShaders). */
export function seaSwell(x: number, z: number, t: number) {
  return (
    0.0016 * Math.sin(x * 58 + t * 1.5) +
    0.0012 * Math.sin(z * 74 - t * 1.9 + x * 31) +
    0.0006 * Math.sin((x + z) * 150 + t * 2.7)
  );
}

export class GlobeSea {
  /** Which way the water's surface faces, in the room. */
  readonly up = new THREE.Vector3(0, 1, 0);
  /** Wave height over the level surface, x across and z down the rows. */
  readonly height = new Float32Array(SEA_GRID * SEA_GRID);
  private readonly speed = new Float32Array(SEA_GRID * SEA_GRID);
  private readonly swing = new THREE.Vector3();
  private readonly cells: number[] = [];
  private readonly inside = new Uint8Array(SEA_GRID * SEA_GRID);
  private readonly target = new THREE.Vector3();
  private readonly lastPush = new THREE.Vector2();
  private rest = 0;

  constructor() {
    for (let j = 0; j < SEA_GRID; j++)
      for (let i = 0; i < SEA_GRID; i++) {
        if (Math.hypot(this.at(i), this.at(j)) > SURFACE_RADIUS + CELL / 2)
          continue;
        this.cells.push(j * SEA_GRID + i);
        this.inside[j * SEA_GRID + i] = 1;
      }
  }

  private at(i: number) {
    return (i + 0.5) * CELL - SURFACE_RADIUS;
  }

  /** `acceleration` is the globe's in the room; `push` the same, on the water's
   * own x and z. `still` keeps the surface level and draws no waves. */
  update(
    dt: number,
    acceleration: THREE.Vector3,
    push: THREE.Vector2,
    still = false,
  ) {
    // What feels like up inside a moving globe.
    this.target.copy(acceleration).addScaledVector(UP, GRAVITY);
    if (this.target.lengthSq() < 0.01) this.target.copy(this.up);
    this.target.normalize();
    const lean = this.target.angleTo(UP);
    if (lean > MAX_LEAN)
      this.target.lerpVectors(UP, this.target, MAX_LEAN / lean).normalize();
    if (still) {
      this.up.copy(UP);
      this.swing.setScalar(0);
      this.height.fill(0);
      this.speed.fill(0);
      return;
    }
    // A wave starts where the push on the wall changes, not while it holds.
    const kickX = (push.x - this.lastPush.x) * 0.012;
    const kickZ = (push.y - this.lastPush.y) * 0.012;
    this.lastPush.copy(push);
    if (Math.abs(kickX) + Math.abs(kickZ) > 0.0004)
      for (const cell of this.cells) {
        const x = this.at(cell % SEA_GRID) / SURFACE_RADIUS;
        const z = this.at(Math.floor(cell / SEA_GRID)) / SURFACE_RADIUS;
        const wall = (x * x + z * z) ** 2;
        this.speed[cell]! -= THREE.MathUtils.clamp(
          (x * kickX + z * kickZ) * wall,
          -0.12,
          0.12,
        );
      }
    this.rest = Math.min(this.rest + dt, 0.1);
    for (; this.rest >= STEP; this.rest -= STEP) {
      this.swing.addScaledVector(this.target, SWING * SWING * STEP);
      this.swing.addScaledVector(this.up, -SWING * SWING * STEP);
      this.swing.multiplyScalar(1 - 2 * DAMPING * SWING * STEP);
      this.up.addScaledVector(this.swing, STEP).normalize();
      this.swing.addScaledVector(this.up, -this.swing.dot(this.up));
      this.stepWaves();
    }
  }

  private stepWaves() {
    const { height, speed, inside } = this;
    const pull = (WAVE_SPEED / CELL) ** 2 * STEP;
    let sum = 0;
    for (const cell of this.cells) {
      const here = height[cell]!;
      let bend = 0;
      // A neighbour in the glass counts as level with this cell, so waves
      // bounce off the wall.
      const column = cell % SEA_GRID;
      if (column > 0 && inside[cell - 1]) bend += height[cell - 1]! - here;
      if (column < SEA_GRID - 1 && inside[cell + 1])
        bend += height[cell + 1]! - here;
      if (inside[cell - SEA_GRID]) bend += height[cell - SEA_GRID]! - here;
      if (inside[cell + SEA_GRID]) bend += height[cell + SEA_GRID]! - here;
      speed[cell] = (speed[cell]! + bend * pull) * (1 - 1.7 * STEP);
    }
    for (const cell of this.cells) {
      height[cell] = THREE.MathUtils.clamp(
        height[cell]! + speed[cell]! * STEP,
        -WAVE_LIMIT,
        WAVE_LIMIT,
      );
      sum += height[cell];
    }
    const mean = sum / this.cells.length;
    for (const cell of this.cells) height[cell]! -= mean;
  }

  /** Press the surface down (or, negative, up) round a point. */
  press(x: number, z: number, radius: number, speed: number) {
    for (const cell of this.cells) {
      const dx = this.at(cell % SEA_GRID) - x;
      const dz = this.at(Math.floor(cell / SEA_GRID)) - z;
      this.speed[cell]! -=
        speed * Math.exp(-(dx * dx + dz * dz) / (radius * radius));
    }
  }

  sample(x: number, z: number) {
    const clamp = (v: number) =>
      THREE.MathUtils.clamp(
        Math.floor((v + SURFACE_RADIUS) / CELL),
        0,
        SEA_GRID - 1,
      );
    return this.height[clamp(z) * SEA_GRID + clamp(x)]!;
  }
}

/** Turns a floating thing's own frame until its up matches the water's. It
 * takes the shortest turn from where it is, so a globe rolled right over never
 * snaps round. */
export function levelWith(
  frame: THREE.Quaternion,
  localUp: THREE.Vector3,
  dt: number,
) {
  levelUp.copy(UP).applyQuaternion(frame);
  frame.premultiply(levelTurn.setFromUnitVectors(levelUp, localUp)).normalize();
  // Rolling leaves it facing some other way. Come back round to the front.
  if (localUp.y > 0.2)
    frame.slerp(
      levelTurn.setFromUnitVectors(UP, localUp),
      1 - Math.exp(-1.6 * dt),
    );
}
const levelUp = new THREE.Vector3();
const levelTurn = new THREE.Quaternion();

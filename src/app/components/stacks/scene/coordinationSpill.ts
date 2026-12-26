import * as THREE from "three";

import { Fluid } from "./coordinationFluid";
import {
  SEA_GLOBE_BASE_HEIGHT,
  SEA_GLOBE_BASE_TOP_RADIUS,
  SEA_GLOBE_CENTER_Y,
  SEA_GLOBE_RADIUS,
  SEA_RADIUS,
} from "./coordinationSeaGeometry";
import { type Shards, cutBall, seeded } from "./coordinationShards";

// The globe breaking: the glass cracks and bursts, and the water that was in it
// pours over the board and off its edge. Everything here is measured in the
// globe's own size, from the middle of the ball, with the board level.

/** The crossing's clock (coordinationHandoff.ts) when the first crack shows,
 * and when the glass lets go. */
export const CRACK_AT = 0.03;
export const BREAK_AT = 0.2;

const CELL = 0.0125;
const SIZE = [58, 24, 46] as const;
export const FLOOR = -SEA_GLOBE_CENTER_Y;
const STAND_TOP = FLOOR + SEA_GLOBE_BASE_HEIGHT;
const GRAVITY = 9.81;
const LONGEST_STEP = 0.0125;
/** Drops in a full cell, from how the globe was filled (coordinationSea.ts). */
const CROWD = 6 * (CELL / ((2 * SEA_RADIUS) / 20)) ** 3;

/** How far the board runs from the middle of the globe. */
export type Board = {
  left: number;
  right: number;
  back: number;
  front: number;
};

const onBoard = (board: Board, x: number, z: number) =>
  x > -board.left && x < board.right && z > -board.back && z < board.front;

/** Keeps drops above the board and out of the walnut stand. */
function rest(board: Board, drain: () => number) {
  return (at: Float32Array, speed: Float32Array, p: number) => {
    const x = at[p]!;
    const z = at[p + 2]!;
    const y = at[p + 1]!;
    if (y > STAND_TOP || y < FLOOR - 0.05) return;
    const out = Math.hypot(x, z);
    if (y > FLOOR && out < SEA_GLOBE_BASE_TOP_RADIUS) {
      if (y > STAND_TOP - 0.014 || out < 0.001) {
        at[p + 1] = STAND_TOP;
        speed[p + 1] = Math.max(0, speed[p + 1]!);
      } else {
        const nx = x / out;
        const nz = z / out;
        at[p] = nx * SEA_GLOBE_BASE_TOP_RADIUS;
        at[p + 2] = nz * SEA_GLOBE_BASE_TOP_RADIUS;
        const into = Math.min(0, speed[p]! * nx + speed[p + 2]! * nz);
        speed[p]! -= into * nx;
        speed[p + 2]! -= into * nz;
      }
    } else if (y < FLOOR && onBoard(board, x, z)) {
      at[p + 1] = FLOOR;
      speed[p + 1] = Math.max(0, speed[p + 1]!);
      // A lone drop sticks in its grid cell unless the film carries it on.
      speed[p + 2]! += drain() * Math.max(0, 0.24 - speed[p + 2]!);
    }
  };
}

export class Spill {
  readonly fluid: Fluid;
  readonly shards: Shards;
  /** Where each piece of glass is, how it lies and how it moves. */
  readonly glass: {
    at: THREE.Vector3;
    turn: THREE.Quaternion;
    speed: THREE.Vector3;
    axis: THREE.Vector3;
    spin: number;
    /** Seconds before it lets go, and below zero, how long ago it did. */
    wait: number;
  }[];
  private time = 0;
  private drift = 0;

  /** `drops` are the globe's own. `blow` is where the mark comes through. */
  constructor(
    drops: Float32Array,
    speed: Float32Array,
    readonly board: Board,
    blow: THREE.Vector3,
  ) {
    const collide = rest(board, () => this.drift);
    this.fluid = new Fluid(
      {
        size: SIZE,
        from: [
          (-SIZE[0] / 2) * CELL,
          FLOOR - 2 * CELL,
          // More room in front, where most of it goes.
          (5 - SIZE[2] / 2) * CELL,
        ],
        cell: CELL,
        crowd: CROWD,
        open: true,
        solid: (x, y, z, depth) =>
          (y < FLOOR - depth && onBoard(board, x, z)) ||
          (y < STAND_TOP - depth &&
            y > FLOOR &&
            Math.hypot(x, z) < SEA_GLOBE_BASE_TOP_RADIUS - depth),
        collide,
      },
      drops,
      speed,
    );
    const random = seeded(29);
    this.shards = cutBall(SEA_GLOBE_RADIUS, blow, random);
    const { pieces, whole } = this.shards;
    this.glass = pieces.map(({ home, size }, i) => {
      const splinter = i >= whole;
      const out = home.clone().normalize();
      const near = Math.max(0, out.dot(blow));
      // Hit hardest at the blow, and small pieces fly furthest.
      const light = THREE.MathUtils.clamp(0.022 / size, 0.6, 2);
      const push =
        (0.3 + 1.25 * near ** 3) * light * (0.55 + 0.9 * random()) +
        (splinter ? 0.5 * random() : 0);
      const stray = splinter ? 0.9 : 0.3;
      return {
        at: home.clone(),
        turn: new THREE.Quaternion(),
        speed: out
          .clone()
          .multiplyScalar(push)
          .add(
            new THREE.Vector3(
              (random() - 0.5) * stray,
              0.1 + 0.6 * random() * (home.y > 0 ? 1 : 0.3),
              (random() - 0.5) * stray,
            ),
          ),
        // A piece kicked outward tips over an edge, not round its own middle.
        axis: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5)
          .cross(out)
          .normalize(),
        spin: Math.min(30, (0.12 + 0.42 * random()) / Math.max(size, 0.012)),
        // The break runs round the ball from the blow.
        wait: splinter ? 0 : out.angleTo(blow) * 0.022 + 0.012 * random(),
      };
    });
    // The mark goes out through the glass and takes some of the water with it.
    const { at } = this.fluid;
    for (let p = 0; p < at.length; p += 3) {
      const x = at[p]!;
      const y = at[p + 1]!;
      const z = at[p + 2]!;
      const r = Math.max(0.02, Math.hypot(x, y, z));
      const top = THREE.MathUtils.smoothstep(y, -0.075, -0.015);
      const kick = 0.25 + 0.5 * top;
      speed[p]! += (x / r) * kick + blow.x * 0.3 * top;
      speed[p + 1]! += 0.75 * top * (0.4 + random());
      speed[p + 2]! += (z / r) * kick + blow.z * 0.45 * top;
    }
  }

  /** Runs on to `time` seconds after the break. A slow frame takes longer
   * steps, so the water still lands before the crossing fades it. */
  runTo(time: number) {
    const gap = time - this.time;
    if (gap <= 0) return;
    const steps = Math.min(10, Math.ceil(gap / LONGEST_STEP));
    const dt = gap / steps;
    for (let i = 0; i < steps; i++) {
      const elapsed = this.time + i * dt;
      this.drift = THREE.MathUtils.smoothstep(elapsed, 0.36, 0.72);
      this.fluid.step(dt, 0, -GRAVITY, 0);
      this.moveGlass(dt);
    }
    this.time = time;
  }

  /** Hands over whatever has fallen past `surface`, and takes it away. A piece
   * of glass weighs more than a drop, which is under 1. */
  land(
    surface: number,
    hit: (at: ArrayLike<number>, p: number, weight: number) => void,
  ) {
    const { at, speed } = this.fluid;
    for (let p = 0; p < at.length; p += 3) {
      const y = at[p + 1]!;
      if (y > surface || y < SUNK) continue;
      const fall = Math.abs(speed[p + 1]!);
      if (fall > 0.4) hit(at, p, Math.min(0.9, 0.25 + 0.2 * fall));
      at[p + 1] = 2 * SUNK;
      speed[p] = speed[p + 1] = speed[p + 2] = 0;
    }
    this.glass.forEach((piece, i) => {
      if (piece.wait >= 0 || piece.at.y > surface || piece.at.y < SUNK) return;
      if (piece.speed.y < -0.4)
        hit(piece.at.toArray(), 0, 1 + 20 * this.shards.pieces[i]!.size);
      piece.at.y = 2 * SUNK;
      piece.speed.set(0, 0, 0);
    });
  }

  private moveGlass(step: number) {
    for (const piece of this.glass) {
      piece.wait -= step;
      if (piece.wait >= 0) continue;
      // It moves only for the part of the step after it lets go.
      const dt = Math.min(step, -piece.wait);
      const { at, speed } = piece;
      speed.y -= GRAVITY * dt;
      at.addScaledVector(speed, dt);
      turned.setFromAxisAngle(piece.axis, piece.spin * dt);
      piece.turn.premultiply(turned).normalize();
      if (at.y > FLOOR + 0.004 || at.y < FLOOR - 0.03) continue;
      if (!onBoard(this.board, at.x, at.z)) continue;
      at.y = FLOOR + 0.004;
      if (speed.y < -0.25) {
        speed.y *= -0.28;
        piece.spin *= 0.55;
      } else {
        speed.y = 0;
        piece.spin *= Math.exp(-14 * dt);
      }
      const drag = Math.exp(-5 * dt);
      speed.x *= drag;
      speed.z *= drag;
    }
  }
}
const turned = new THREE.Quaternion();
/** Far below anything in view. */
const SUNK = -50;

const MOST_SPRAY = 2400;

/** Water thrown up by whatever falls in. Each drop flies on its own and is gone
 * when it comes back down to where it left. */
export class Spray {
  readonly at = new Float32Array(MOST_SPRAY * 3);
  readonly speed = new Float32Array(MOST_SPRAY * 3);
  readonly girth = new Float32Array(MOST_SPRAY);
  private readonly from = new Float32Array(MOST_SPRAY);
  count = 0;
  /** How many were already in the air at `time`. The rest were thrown since. */
  private flying = 0;
  private time = 0;

  constructor(private readonly gravity: number) {}

  throw(from: THREE.Vector3, x: number, y: number, z: number, girth: number) {
    if (this.count >= MOST_SPRAY) return;
    const n = this.count++;
    from.toArray(this.at, n * 3);
    this.speed.set([x, y, z], n * 3);
    this.girth[n] = girth;
    this.from[n] = from.y;
  }

  runTo(time: number, land: (p: number, girth: number) => void) {
    const dt = Math.min(0.1, Math.max(0, time - this.time));
    this.time = time;
    const { at, speed, girth, from } = this;
    for (let n = this.flying - 1; n >= 0; n--) {
      const p = n * 3;
      speed[p + 1]! -= this.gravity * dt;
      for (let i = p; i < p + 3; i++) at[i]! += speed[i]! * dt;
      if (at[p + 1]! > from[n]! || speed[p + 1]! > 0) continue;
      land(p, girth[n]!);
      // The last one takes its place.
      const end = --this.count;
      at.copyWithin(p, end * 3, end * 3 + 3);
      speed.copyWithin(p, end * 3, end * 3 + 3);
      girth[n] = girth[end]!;
      from[n] = from[end]!;
    }
    this.flying = this.count;
  }
}

/** How far a board runs each way from under a point, found by looking down. */
export function measureBoard(
  wood: THREE.Object3D,
  frame: THREE.Matrix4,
): Board {
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0).transformDirection(frame);
  const scale = frame.getMaxScaleOnAxis();
  ray.far = 0.2 * scale;
  const from = new THREE.Vector3();
  const reaches = (x: number, z: number) => {
    let last = 0;
    for (let d = 0.0125; d < 0.7; d += 0.0125) {
      ray.set(from.set(x * d, 0, z * d).applyMatrix4(frame), down);
      if (ray.intersectObject(wood, true).length === 0) break;
      last = d;
    }
    return last;
  };
  return {
    left: reaches(-1, 0),
    right: reaches(1, 0),
    back: reaches(0, -1),
    front: reaches(0, 1),
  };
}

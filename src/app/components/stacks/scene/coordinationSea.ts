import * as THREE from "three";

import { Fluid } from "./coordinationFluid";
import { SEA_FIELD, SEA_LEVEL, SEA_RADIUS } from "./coordinationSeaGeometry";

// The water in the Coordination globe: a real fluid in a ball
// (coordinationFluid.ts). A ball looks the same however it turns, so the water
// lives in a frame that stays upright, and carrying the globe only changes which
// way things fall in it. Once it has settled it goes to sleep and costs nothing.

const GRID = 22;
const CELL = (2 * SEA_RADIUS) / (GRID - 2);
const CROWD = 6;
const GRAVITY = 9.81;
/** A little under real time. Water this small is quick, and the eye wants to
 * follow it. */
const PACE = 0.8;
/** Particles stop here, so the water drawn round them meets the glass. */
const WALL = SEA_RADIUS * 0.985;
/** The drawn surface passes through half-full cells this thick. */
const SKIN = (2 * SEA_RADIUS) / SEA_FIELD;

/** Water lying still in the globe, the same drops every time. */
export function stillWater() {
  const drops: number[] = [];
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const step = CELL / Math.cbrt(CROWD);
  for (let z = -WALL; z < WALL; z += step)
    for (let y = -WALL; y < SEA_LEVEL; y += step)
      for (let x = -WALL; x < WALL; x += step) {
        const px = x + (0.2 + 0.6 * random()) * step;
        const py = y + (0.2 + 0.6 * random()) * step;
        const pz = z + (0.2 + 0.6 * random()) * step;
        if (py < SEA_LEVEL && Math.hypot(px, py, pz) < WALL)
          drops.push(px, py, pz);
      }
  return new Float32Array(drops);
}

/** The ball holds the drops in. They slide along it. */
function hold(at: Float32Array, speed: Float32Array, p: number) {
  const x = at[p]!;
  const y = at[p + 1]!;
  const z = at[p + 2]!;
  const r = Math.sqrt(x * x + y * y + z * z);
  if (r <= WALL) return;
  const nx = x / r;
  const ny = y / r;
  const nz = z / r;
  at[p] = nx * WALL;
  at[p + 1] = ny * WALL;
  at[p + 2] = nz * WALL;
  const into = speed[p]! * nx + speed[p + 1]! * ny + speed[p + 2]! * nz;
  if (into <= 0) return;
  speed[p]! -= into * nx;
  speed[p + 1]! -= into * ny;
  speed[p + 2]! -= into * nz;
}

const LOW = -SEA_RADIUS - CELL;

export class GlobeSea {
  private readonly rest = stillWater();
  readonly fluid = new Fluid(
    {
      size: [GRID, GRID, GRID],
      from: [LOW, LOW, LOW],
      cell: CELL,
      crowd: CROWD,
      solid: (x, y, z, depth) => Math.hypot(x, y, z) > WALL + depth,
      collide: hold,
    },
    this.rest.slice(),
  );
  /** Two bytes a cell for the shader: how full it is, and how churned. */
  readonly field = new Uint8Array(SEA_FIELD ** 3 * 2);
  /** 1 when the water lies flat, and nothing needs working out. */
  calm = 1;
  private quiet = 1;
  private readonly full = new Float32Array(SEA_FIELD ** 3);
  private readonly churn = new Float32Array(SEA_FIELD ** 3);
  private readonly spare = new Float32Array(SEA_FIELD ** 3);
  /** What a full cell would hold after the same smoothing. */
  private readonly brim = new Float32Array(SEA_FIELD ** 3);

  constructor() {
    for (let k = 0, c = 0; k < SEA_FIELD; k++)
      for (let j = 0; j < SEA_FIELD; j++)
        for (let i = 0; i < SEA_FIELD; i++, c++)
          this.brim[c] =
            Math.hypot(middle(i), middle(j), middle(k)) < WALL ? 1 : 0;
    this.smooth(this.brim);
    this.draw();
  }

  get asleep() {
    return this.calm >= 1;
  }

  /** `acceleration` is the globe's, in the water's own frame and size.
   * `still` keeps the water flat, for reduced motion. Returns whether the
   * picture changed. */
  update(dt: number, acceleration: THREE.Vector3, still = false) {
    if (still) {
      const changed = !this.asleep;
      if (changed) {
        this.lieStill();
        this.calm = this.quiet = 1;
        this.draw();
      }
      return changed;
    }
    const pushed = acceleration.lengthSq() > 0.36;
    if (this.asleep && !pushed) return false;
    if (pushed) this.quiet = 0;
    let time = Math.min(dt, 0.05) * PACE;
    const steps = Math.min(
      2,
      Math.max(
        Math.ceil(time / 0.0145),
        Math.ceil((this.fluid.fastest * time) / (1.6 * CELL)),
      ),
    );
    time /= steps;
    // Big swings keep their energy. Small ones die away, as they do in water.
    const motion = this.motion();
    this.fluid.lively =
      0.82 + 0.165 * THREE.MathUtils.smoothstep(motion, 0.04, 0.3);
    for (let i = 0; i < steps; i++)
      this.fluid.step(
        time,
        -acceleration.x,
        -GRAVITY - acceleration.y,
        -acceleration.z,
      );
    // The last of the motion is smaller than the drops. Let it lie flat.
    this.quiet =
      !pushed && motion < 0.06 ? Math.min(1, this.quiet + dt / 1.1) : 0;
    this.calm =
      this.quiet > 0
        ? Math.max(this.calm, this.quiet)
        : Math.max(0, this.calm - dt * 7);
    // It looks flat now, so make it so. The crossing pours these same drops.
    if (this.asleep) this.lieStill();
    this.draw();
    return true;
  }

  private lieStill() {
    this.fluid.at.set(this.rest);
    this.fluid.speed.fill(0);
  }

  /** The water's typical speed. */
  private motion() {
    const { speed } = this.fluid;
    let sum = 0;
    for (const v of speed) sum += v * v;
    return Math.sqrt(sum / this.fluid.count);
  }

  /** Shoves the water near a point. */
  push(
    x: number,
    y: number,
    z: number,
    reach: number,
    vx: number,
    vy: number,
    vz: number,
  ) {
    const { at, speed } = this.fluid;
    for (let p = 0; p < at.length; p += 3) {
      const d =
        (at[p]! - x) ** 2 + (at[p + 1]! - y) ** 2 + (at[p + 2]! - z) ** 2;
      if (d > reach * reach * 4) continue;
      const share = Math.exp(-d / (reach * reach));
      speed[p]! += vx * share;
      speed[p + 1]! += vy * share;
      speed[p + 2]! += vz * share;
    }
    this.quiet = 0;
    this.calm = Math.min(this.calm, 0.999);
  }

  /** The height of the water over a point, or the floor's when it is dry. */
  heightAt(x: number, z: number) {
    if (this.asleep) return SEA_LEVEL;
    const cell = (v: number) =>
      THREE.MathUtils.clamp(
        Math.floor(((v + SEA_RADIUS) / (2 * SEA_RADIUS)) * SEA_FIELD),
        0,
        SEA_FIELD - 1,
      );
    const column = cell(z) * SEA_FIELD * SEA_FIELD + cell(x);
    // Up from the floor, so a drop in the air doesn't count.
    let below = 0;
    for (let j = 0; j < SEA_FIELD; j++) {
      const here = this.field[(column + j * SEA_FIELD) * 2]! / 255;
      if (below >= 0.5 && here < 0.5)
        return middle(j - 1) + SKIN * ((below - 0.5) / (below - here));
      below = here;
    }
    return below >= 0.5 ? SEA_RADIUS : -SEA_RADIUS;
  }

  private draw() {
    const { full, churn, field, brim } = this;
    const { at, speed } = this.fluid;
    const N = SEA_FIELD;
    full.fill(0);
    churn.fill(0);
    for (let p = 0; p < at.length; p += 3) {
      const gx = (at[p]! + SEA_RADIUS) / SKIN - 0.5;
      const gy = (at[p + 1]! + SEA_RADIUS) / SKIN - 0.5;
      const gz = (at[p + 2]! + SEA_RADIUS) / SKIN - 0.5;
      const i = Math.min(N - 2, Math.max(0, Math.floor(gx)));
      const j = Math.min(N - 2, Math.max(0, Math.floor(gy)));
      const k = Math.min(N - 2, Math.max(0, Math.floor(gz)));
      const x = Math.min(1, Math.max(0, gx - i));
      const y = Math.min(1, Math.max(0, gy - j));
      const z = Math.min(1, Math.max(0, gz - k));
      const c = (k * N + j) * N + i;
      const fast = Math.min(
        1.5,
        Math.abs(speed[p]!) + Math.abs(speed[p + 1]!) + Math.abs(speed[p + 2]!),
      );
      for (let n = 0; n < 8; n++) {
        const w =
          (n & 1 ? x : 1 - x) * (n & 2 ? y : 1 - y) * (n & 4 ? z : 1 - z);
        const at8 = c + (n & 1) + (n & 2 ? N : 0) + (n & 4 ? N * N : 0);
        full[at8]! += w;
        churn[at8]! += w * fast;
      }
    }
    this.smooth(full);
    this.smooth(churn);
    const each = CROWD * (SKIN / CELL) ** 3;
    const { calm } = this;
    for (let k = 0, c = 0; k < N; k++)
      for (let j = 0; j < N; j++) {
        const flat = 0.5 + (SEA_LEVEL - middle(j)) / (2.4 * SKIN);
        for (let i = 0; i < N; i++, c++) {
          const wet = full[c]! / (each * Math.max(brim[c]!, 0.12));
          const value = wet + (Math.min(1, Math.max(0, flat)) - wet) * calm;
          field[c * 2] = 255 * Math.min(1, Math.max(0, value));
          field[c * 2 + 1] =
            255 *
            Math.min(1, (churn[c]! / Math.max(full[c]!, 0.05)) * 0.7) *
            (1 - calm);
        }
      }
  }

  /** Each cell takes a quarter of either neighbour's share, one axis after
   * another. */
  private smooth(values: Float32Array) {
    const N = SEA_FIELD;
    const { spare } = this;
    for (const stride of [1, N, N * N]) {
      spare.set(values);
      for (let c = 0; c < values.length; c++) {
        // Off the end of a row is nothing, not the start of the next one.
        const along = Math.floor(c / stride) % N;
        const before = along > 0 ? spare[c - stride]! : 0;
        const after = along < N - 1 ? spare[c + stride]! : 0;
        values[c] = 0.5 * spare[c]! + 0.25 * (before + after);
      }
    }
  }
}

/** The middle of field cell `i`, from the ball's middle. */
const middle = (i: number) =>
  ((i + 0.5) / SEA_FIELD) * 2 * SEA_RADIUS - SEA_RADIUS;

const UP = new THREE.Vector3(0, 1, 0);

/** Turns a floating thing's own frame until its up matches the room's. It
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

import { describe, expect, it } from "vitest";

import { rand } from "../theme";
import { GOLF_COURSE_CENTER, golfCourseHeight } from "./golf/golfCourse";
import {
  GRASS_ROOT_SINK,
  HORIZON_RIDGE,
  MEADOW_BANK,
  MEADOW_FAR_SKIRT,
  MEADOW_GROUND_BASE,
  MEADOW_RUNG_FRACTIONS,
  MEADOW_TERRAIN,
  buildFlowerPositions,
  buildGrassInstances,
  meadowHeight,
  roomFlowerPositions,
  terrainGridHeights,
} from "./meadowField";

// The terrain written out plainly, one formula per sample. meadowField shares
// its row, column and lattice terms between samples for speed; these tests hold
// the shared version to the plain one bit for bit.
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (v: number, mu: number, sigma: number) => {
  const d = (v - mu) / sigma;
  return Math.exp(-d * d);
};
const vnoise1 = (t: number, salt: number) => {
  const i = Math.floor(t);
  const f = t - i;
  const s = f * f * (3 - 2 * f);
  return rand(i, salt) * (1 - s) + rand(i + 1, salt) * s;
};

function plainCrest(x: number) {
  const roll =
    0.88 +
    0.11 * Math.sin(x * 0.22 + 1.7) +
    0.05 * Math.sin(x * 0.53 - 0.4) +
    0.04 * (vnoise1(x * 0.12, 3.7) - 0.5) * 2;
  const hold =
    smoothstep(HORIZON_RIDGE.endMinX, HORIZON_RIDGE.holdMinX, x) *
    (1 - smoothstep(HORIZON_RIDGE.holdMaxX, HORIZON_RIDGE.endMaxX, x));
  return HORIZON_RIDGE.tailY + (roll - HORIZON_RIDGE.tailY) * hold;
}

function plainBase(x: number, z: number) {
  const strip = smoothstep(-4, -3, z) * (1 - smoothstep(1, 2, z));
  const bankCalm = smoothstep(
    MEADOW_BANK.riseStartZ - 2,
    MEADOW_BANK.riseStartZ + 1,
    z,
  );
  const und =
    (0.05 * Math.sin(x * 0.58 + z * 0.31) +
      0.028 * Math.sin(x * 0.19 - z * 0.44)) *
    (1 - 0.775 * strip) *
    (1 - 0.6 * bankCalm);
  const r1 =
    0.62 *
    gauss(z, -11.5, 3.6) *
    (0.55 +
      0.45 * Math.sin(x * 0.66 + 1.3) +
      0.18 * (vnoise1(x * 0.21, 7.3) - 0.5));
  const r2 =
    0.55 * gauss(z, -15.5, 4.0) * (0.55 + 0.45 * Math.sin(x * 0.43 - 0.7));
  let mid = r1 + r2;
  if (mid > 0.5) mid = 0.5 + (mid - 0.5) * 0.25;
  const bank =
    MEADOW_BANK.amp *
    smoothstep(MEADOW_BANK.riseStartZ, MEADOW_BANK.crestZ, z) *
    (0.75 + 0.25 * Math.sin(x * 0.55 + 1.9));
  const ridgeMask = gauss(z, HORIZON_RIDGE.z, HORIZON_RIDGE.sigma);
  let y =
    MEADOW_GROUND_BASE +
    (und + mid + bank) * (1 - ridgeMask) +
    (plainCrest(x) - MEADOW_GROUND_BASE) * ridgeMask;
  if (z > MEADOW_BANK.skirtZ)
    y -= MEADOW_BANK.skirtDrop * (z - MEADOW_BANK.skirtZ);
  if (z < MEADOW_FAR_SKIRT.z)
    y -= MEADOW_FAR_SKIRT.drop * (MEADOW_FAR_SKIRT.z - z);
  return y;
}

const center = plainBase(GOLF_COURSE_CENTER.x, GOLF_COURSE_CENTER.z);
const plainHeight = (x: number, z: number) =>
  golfCourseHeight(x, z, plainBase(x, z), center);

function plainSun(x: number, z: number) {
  const e = 0.35;
  const dx = (plainHeight(x + e, z) - plainHeight(x - e, z)) / (2 * e);
  const dz = (plainHeight(x, z + e) - plainHeight(x, z - e)) / (2 * e);
  const l = Math.hypot(dx, 1, dz);
  const sun = Math.hypot(4, 7, 6);
  const ndl = (-dx * 4 + 7 - dz * 6) / (l * sun);
  return 0.5 + 0.5 * clamp(ndl, -1, 1);
}

const { minX, maxX, minZ, maxZ } = MEADOW_TERRAIN;
// Past the terrain's own edges too, where the noise leaves its lookup table.
const xs = Array.from({ length: 160 }, (_, i) => minX - 700 + i * 9.137).concat(
  Array.from({ length: 240 }, (_, i) => minX + ((maxX - minX) * i) / 239),
);
const zs = Array.from(
  { length: 120 },
  (_, i) => minZ - 2 + ((maxZ - minZ + 4) * i) / 119,
);

describe("meadow build shortcuts", () => {
  it("gives the plain terrain, bit for bit, per point and over a grid", () => {
    const grid = terrainGridHeights(xs, zs);
    let wrong = 0;
    zs.forEach((z, r) =>
      xs.forEach((x, c) => {
        const plain = plainHeight(x, z);
        if (meadowHeight(x, z) !== plain) wrong++;
        if (grid[r * xs.length + c] !== plain) wrong++;
      }),
    );
    expect(wrong).toBe(0);
  });

  it("roots and lights every tuft from its own spot", () => {
    const grass = buildGrassInstances();
    let root = 0;
    let sun = 0;
    for (const stream of [grass.near, grass.far])
      for (let i = 0; i < stream.count; i++) {
        const x = stream.x[i]!;
        const z = stream.z[i]!;
        root = Math.max(
          root,
          Math.abs(stream.y[i]! - (plainHeight(x, z) - GRASS_ROOT_SINK)),
        );
        sun = Math.max(sun, Math.abs(stream.sun[i]! - plainSun(x, z)));
      }
    // Positions are stored as float32, so the last few bits differ.
    expect(root).toBeLessThan(1e-5);
    expect(sun).toBeLessThan(1e-5);
  });

  it("keeps each rung front to back with its share of every band", () => {
    const { near, far } = buildGrassInstances();
    for (const stream of [near, far]) {
      const totals = new Map<number, number>();
      for (const band of stream.band)
        totals.set(band, (totals.get(band) ?? 0) + 1);
      let start = 0;
      stream.rungCounts.forEach((end, rung) => {
        for (let i = start + 1; i < end; i++)
          if (stream.z[i]! > stream.z[i - 1]!)
            throw new Error(`rung ${rung} is out of order at ${i}`);
        const seen = new Map<number, number>();
        for (const band of stream.band.subarray(0, end))
          seen.set(band, (seen.get(band) ?? 0) + 1);
        for (const [band, total] of totals)
          expect(seen.get(band)).toBe(
            Math.round(total * MEADOW_RUNG_FRACTIONS[rung]!),
          );
        start = end;
      });
    }
  });

  it("shares one flower field between the meadow and the petals", () => {
    expect(roomFlowerPositions()).toBe(roomFlowerPositions());
    expect(roomFlowerPositions()).toEqual(buildFlowerPositions());
  });
});

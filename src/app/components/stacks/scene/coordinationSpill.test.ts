import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GLOBE_NAME, findBall } from "./coordinationBreak";
import { stillWater } from "./coordinationSea";
import {
  SEA_GLOBE_BASE_HEIGHT,
  SEA_GLOBE_BASE_TOP_RADIUS,
  SEA_GLOBE_RADIUS,
} from "./coordinationSeaGeometry";
import { cutBall, seeded } from "./coordinationShards";
import { FLOOR, Spill, Spray, measureBoard } from "./coordinationSpill";

const blow = new THREE.Vector3(0, 0.4, 1).normalize();

describe("the globe's glass", () => {
  it("cuts the whole ball into pieces that leave no gap", () => {
    const cut = cutBall(SEA_GLOBE_RADIUS, blow, seeded(29));
    const corners = cut.pieces.flatMap((piece) =>
      Array.from({ length: piece.count }, (_, i) =>
        new THREE.Vector3()
          .fromArray(cut.corner, (piece.start + i) * 3)
          .add(piece.home),
      ),
    );
    const isFace = (i: number) => cut.cant[i * 3 + 2] === 0;
    corners.forEach((corner, i) => {
      if (isFace(i)) expect(corner.length()).toBeCloseTo(SEA_GLOBE_RADIUS, 5);
    });
    // The angle each face fills, seen from the middle, adds up to all round.
    let seen = 0;
    for (let i = 0; i < cut.wholeIndex; i += 3) {
      if (!isFace(cut.index[i]!)) continue;
      const [a, b, c] = [0, 1, 2].map((n) =>
        corners[cut.index[i + n]!]!.clone().normalize(),
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const face = a.dot(b.clone().cross(c));
      seen += 2 * Math.atan2(face, 1 + a.dot(b) + b.dot(c) + c.dot(a));
    }
    expect(Math.abs(seen)).toBeCloseTo(4 * Math.PI, 3);
  });

  it("joins every edge to the next piece's, so none shows a slit", () => {
    const cut = cutBall(SEA_GLOBE_RADIUS, blow, seeded(29));
    const places: THREE.Vector3[] = [];
    const place = cut.pieces.slice(0, cut.whole).flatMap((piece) =>
      Array.from({ length: piece.count }, (_, i) => {
        const at = new THREE.Vector3()
          .fromArray(cut.corner, (piece.start + i) * 3)
          .add(piece.home);
        const known = places.findIndex((p) => p.distanceToSquared(at) < 1e-12);
        return known < 0 ? places.push(at) - 1 : known;
      }),
    );
    const sides = new Map<string, number>();
    for (let i = 0; i < cut.wholeIndex; i += 3) {
      if (cut.cant[cut.index[i]! * 3 + 2] !== 0) continue;
      const ends = [0, 1, 2].map((n) => place[cut.index[i + n]!]!);
      ends.forEach((a, n) => {
        const b = ends[(n + 1) % 3]!;
        const key = a < b ? `${a} ${b}` : `${b} ${a}`;
        sides.set(key, (sides.get(key) ?? 0) + 1);
      });
    }
    expect([...sides.values()].filter((n) => n !== 2)).toEqual([]);
  });

  it("breaks smallest round the blow", () => {
    const { pieces, whole } = cutBall(SEA_GLOBE_RADIUS, blow, seeded(29));
    const size = (near: boolean) => {
      const some = pieces
        .slice(0, whole)
        .filter((p) => p.home.angleTo(blow) < 0.8 === near);
      return some.reduce((sum, p) => sum + p.size, 0) / some.length;
    };
    expect(size(true)).toBeLessThan(size(false) * 0.8);
  });
});

it("leaves no two sizes alike, from slivers to slabs", () => {
  const { pieces, whole } = cutBall(SEA_GLOBE_RADIUS, blow, seeded(29));
  const sizes = pieces
    .slice(0, whole)
    .map((p) => p.size)
    .sort((a, b) => a - b);
  expect(whole).toBeLessThan(320);
  expect(sizes[Math.floor(whole * 0.95)]).toBeGreaterThan(
    3 * sizes[Math.floor(whole * 0.1)]!,
  );
});

describe("the spill", () => {
  const board = { left: 0.5, right: 0.5, back: 0.15, front: 0.2 };
  const pour = () => {
    const drops = stillWater();
    return new Spill(drops, new Float32Array(drops.length), board, blow);
  };

  it.each([1 / 120, 0.2])(
    "drains the last film over the front edge at %f seconds per frame",
    (gap) => {
      const at = new Float32Array([0.12, FLOOR, 0.1]);
      const speed = new Float32Array(3);
      const spill = new Spill(at, speed, board, blow);
      speed.fill(0);
      spill.runTo(0.1);
      expect(at[2]).toBeCloseTo(0.1);
      for (let t = 0.1 + gap; t < 1.3; t += gap) spill.runTo(t);
      spill.runTo(1.3);
      expect(at[2]).toBeGreaterThan(board.front);
      expect(at[1]).toBeLessThan(FLOOR - 0.05);
    },
  );

  it("spreads over the board, clear of the stand, and off the front", () => {
    const spill = pour();
    for (let t = 0; t < 1.1; t += 1 / 120) spill.runTo(t);
    const { at, count } = spill.fluid;
    let wide = 0;
    let gone = 0;
    for (let p = 0; p < at.length; p += 3) {
      const [x, y, z] = [at[p]!, at[p + 1]!, at[p + 2]!];
      if (y < FLOOR - 0.05) {
        gone++;
        expect(Number.isFinite(y)).toBe(true);
        continue;
      }
      const out = Math.hypot(x, z);
      if (out > 0.16) wide++;
      if (y < FLOOR + SEA_GLOBE_BASE_HEIGHT - 0.015 && y > FLOOR)
        expect(out).toBeGreaterThan(SEA_GLOBE_BASE_TOP_RADIUS - 0.001);
    }
    expect(gone / count).toBeGreaterThan(0.2);
    expect(wide / count).toBeGreaterThan(0.1);
  });

  it("holds each piece still until it lets go, even over a slow frame", () => {
    const start = pour();
    const homes = start.glass.map(({ at }) => at.clone());
    const waits = start.glass.map(({ wait }) => wait);
    const at = Math.max(...waits) / 2;
    start.runTo(at);
    start.glass.forEach((piece, i) => {
      expect(piece.wait).toBeCloseTo(waits[i]! - at, 6);
      const moved = piece.at.distanceTo(homes[i]!) > 0;
      expect(moved).toBe(piece.wait < 0);
    });
  });

  it("drops glass on the board, where it stops", () => {
    const spill = pour();
    for (let t = 0; t < 1.4; t += 1 / 120) spill.runTo(t);
    const lying = spill.glass.filter(
      ({ at, speed }) =>
        Math.abs(at.y - FLOOR - 0.004) < 1e-6 && speed.length() < 0.2,
    );
    expect(lying.length).toBeGreaterThan(10);
  });

  it("lands just as much water on a device that drops most frames", () => {
    const fallen = (gap: number) => {
      const spill = pour();
      for (let t = gap; t < 1.01; t += gap) spill.runTo(t);
      const { at, count } = spill.fluid;
      let gone = 0;
      for (let p = 1; p < at.length; p += 3) if (at[p]! < FLOOR - 0.05) gone++;
      return gone / count;
    };
    expect(Math.abs(fallen(0.25) - fallen(1 / 120))).toBeLessThan(0.12);
  });

  it("finds no board where the globe hangs over the edge", () => {
    const wood = new THREE.Mesh(new THREE.BoxGeometry(2, 0.05, 0.6));
    wood.position.set(0, FLOOR - 0.025, -0.25);
    wood.updateMatrixWorld();
    const found = measureBoard(wood, new THREE.Matrix4());
    expect(found.front).toBeLessThan(0.051);
    expect(found.back).toBeGreaterThan(0.5);
  });

  it("finds where a board ends, whatever size the shelf is drawn", () => {
    const wood = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 0.6));
    wood.position.y = -0.306;
    wood.updateMatrixWorld();
    const frame = new THREE.Matrix4().makeScale(2, 2, 2);
    const found = measureBoard(wood, frame);
    expect(found.front).toBeCloseTo(0.15, 1);
    expect(found.right).toBeCloseTo(0.5, 1);
  });
});

it("finds the ball in the picture it was taken from", () => {
  const scene = new THREE.Scene();
  const globe = new THREE.Group();
  globe.name = GLOBE_NAME;
  globe.position.set(1, 0, 0);
  globe.scale.setScalar(2);
  scene.add(globe);
  scene.updateMatrixWorld();
  const eye = new THREE.PerspectiveCamera(90, 2, 0.1, 100);
  eye.position.z = 5;
  eye.updateMatrixWorld();
  const ball = findBall(scene, eye);
  expect(ball.x).toBeCloseTo(0.55);
  expect(ball.y).toBeCloseTo(0.5);
  expect(ball.z).toBeCloseTo((2 * SEA_GLOBE_RADIUS) / 20);
  expect(ball.w).toBeCloseTo((2 * SEA_GLOBE_RADIUS) / 10);
});

describe("the spill reaching the water", () => {
  it("hands over each drop and piece of glass once, and takes it away", () => {
    const spill = new Spill(
      new Float32Array([0, 0.1, 0, 0.1, 2, 0]),
      new Float32Array(6),
      { left: 1, right: 1, back: 0.5, front: 0.5 },
      blow,
    );
    const { at, speed } = spill.fluid;
    at.set([0.2, -1, 0.7], 0);
    speed.set([0, -2, 0], 0);
    const hits: number[] = [];
    const land = () =>
      spill.land(-0.9, (from, p, weight) => hits.push(from[p]!, weight));
    land();
    expect(hits[0]).toBeCloseTo(0.2);
    expect(hits[1]).toBeGreaterThan(0.25);
    expect(hits[1]).toBeLessThan(1);
    expect(hits).toHaveLength(2);
    land();
    expect(hits).toHaveLength(2);
  });

  it("throws spray that comes back down to where it left", () => {
    const spray = new Spray(4);
    const from = new THREE.Vector3(0.3, 0.5, 0);
    spray.throw(from, 1, 2, 0, 1);
    spray.throw(from, 0, 0.5, 0, 0.5);
    const landed: [number, number][] = [];
    for (let t = 0; t < 1.5; t += 0.01)
      spray.runTo(t, (p, girth) => landed.push([spray.at[p]!, girth]));
    expect(spray.count).toBe(0);
    // The low one first, and the far one a second out.
    expect(landed.map(([, girth]) => girth)).toEqual([0.5, 1]);
    expect(landed[1]![0]).toBeCloseTo(1.3, 1);
  });

  it("shows spray where it left before it moves, after a slow frame too", () => {
    const spray = new Spray(4);
    spray.runTo(1, () => undefined);
    spray.throw(new THREE.Vector3(0.3, 0.5, 0), 1, 0.1, 0, 1);
    spray.runTo(1.2, () => undefined);
    expect(spray.count).toBe(1);
    expect(spray.at[1]).toBeCloseTo(0.5);
    spray.runTo(1.3, () => undefined);
    expect(spray.count).toBe(0);
  });
});

import {
  BufferGeometry,
  ExtrudeGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Path,
  Shape,
} from "three";
import { toCreasedNormals } from "three-stdlib";
import { describe, expect, it } from "vitest";

import { applyCreasedNormals } from "./creasedNormals";

function roundedSlab(width: number, height: number, depth: number, r: number) {
  const shape = new Shape();
  shape.absarc(0, 0, 1e-5, -Math.PI / 2, -Math.PI, true);
  shape.absarc(0, height - r * 2, 1e-5, Math.PI, Math.PI / 2, true);
  shape.absarc(width - r * 2, height - r * 2, 1e-5, Math.PI / 2, 0, true);
  shape.absarc(width - r * 2, 0, 1e-5, 0, -Math.PI / 2, true);
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - r * 2,
    bevelEnabled: true,
    bevelSegments: 8,
    steps: 1,
    bevelSize: r,
    bevelThickness: r,
    curveSegments: 4,
  });
  geometry.center();
  return geometry;
}

/** An arc with a hole, like the AI Collective mark. */
function ring() {
  const shape = new Shape();
  shape.absarc(0, 0, 0.09, 0, Math.PI * 2, false);
  const hole = new Path();
  hole.absarc(0, 0, 0.05, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return new ExtrudeGeometry(shape, {
    depth: 0.02,
    bevelEnabled: false,
    curveSegments: 16,
  });
}

/** Largest difference between the two versions in any normal component. */
function worstDifference(build: () => BufferGeometry, creaseAngle: number) {
  const expected = toCreasedNormals(build(), creaseAngle).getAttribute(
    "normal",
  ).array;
  const actual = applyCreasedNormals(build(), creaseAngle).getAttribute(
    "normal",
  ).array;
  expect(actual.length).toBe(expected.length);
  let worst = 0;
  for (let i = 0; i < expected.length; i += 1)
    worst = Math.max(worst, Math.abs(actual[i]! - expected[i]!));
  return worst;
}

describe("applyCreasedNormals", () => {
  it.each([
    ["a book", 0.03, 0.24, 0.17, 0.004],
    ["a plank", 1.9, 0.05, 0.36, 0.008],
    ["a small tile", 0.02, 0.012, 0.008, 0.002],
    ["a block with wide bevels", 0.4, 0.4, 0.4, 0.05],
  ])("matches three-stdlib on %s", (_, width, height, depth, radius) => {
    expect(
      worstDifference(() => roundedSlab(width, height, depth, radius), 0.4),
    ).toBeLessThan(1e-6);
  });

  it("matches three-stdlib on a curved mark with hard edges", () => {
    expect(worstDifference(ring, Math.PI / 6)).toBeLessThan(1e-6);
  });

  it("reads interleaved positions", () => {
    const interleaved = () => {
      const source = roundedSlab(0.03, 0.24, 0.17, 0.004);
      const position = source.getAttribute("position");
      const data = new Float32Array(position.count * 5).fill(9);
      for (let i = 0; i < position.count; i += 1)
        data.set(
          [position.getX(i), position.getY(i), position.getZ(i)],
          i * 5,
        );
      return new BufferGeometry().setAttribute(
        "position",
        new InterleavedBufferAttribute(new InterleavedBuffer(data, 5), 3, 0),
      );
    };
    expect(worstDifference(interleaved, 0.4)).toBeLessThan(1e-6);
  });

  it("refuses an indexed geometry instead of shading it wrongly", () => {
    const geometry = new BufferGeometry().setIndex([0, 1, 2]);
    expect(() => applyCreasedNormals(geometry, 0.4)).toThrow("unindexed");
  });
});

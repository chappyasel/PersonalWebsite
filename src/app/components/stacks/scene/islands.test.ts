import * as THREE from "three";
import { expect, it } from "vitest";

import { findIslands, findSourceIslands } from "./islands";

/** Two triangles whose shared edge differs by less than the weld, then one apart. */
const triangles = [
  [0, 0, 0, 1, 0, 0, 0, 1, 0],
  [1.00002, 0, 0, 1, 1, 0, 0, 1.00002, 0],
  [3, 0, 0, 4, 0, 0, 3, 1, 0],
];
const geometry = (faces: number[][]) =>
  new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(faces.flat()), 3),
  );

it("welds shared corners and keeps separate parts apart", () => {
  const islands = findIslands(geometry(triangles));
  expect(islands.map((island) => island.triangles)).toEqual([[0, 1], [2]]);
  expect(islands[1]!.min.toArray()).toEqual([3, 0, 0]);
  expect(islands[1]!.max.toArray()).toEqual([4, 1, 0]);
});

it("splits a model too large for packed grid keys the same way", () => {
  const far = [1e6, 1e6, 1e6, 1e6, 2e6, 1e6, 2e6, 1e6, 3e6];
  const islands = findIslands(geometry([...triangles, far]));
  expect(islands.map((island) => island.triangles)).toEqual([[0, 1], [2], [3]]);
});

it("splits a cached model once", () => {
  const source = geometry(triangles);
  expect(findSourceIslands(source)).toBe(findSourceIslands(source));
  expect(findSourceIslands(source)).toEqual(findIslands(source));
});

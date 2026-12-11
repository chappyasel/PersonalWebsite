import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  IPHONE_DEPTH,
  IPHONE_DISPLAY,
  IPHONE_FRONT_Z,
  IPHONE_HEIGHT,
  IPHONE_WIDTH,
  buildIPhoneGeometry,
} from "./IPhone";

// Apple's iPhone 18 Pro dimensional drawing (2026-09-09), in the scene's
// units: the old model's 0.72 width is the real 71.85 mm.
const MM = 0.72 / 71.85;

function box(geometries: THREE.BufferGeometry[]) {
  const b = new THREE.Box3();
  for (const g of geometries) {
    g.computeBoundingBox();
    b.union(g.boundingBox!);
  }
  return b;
}

describe("iPhone 18 Pro model", () => {
  const geometry = buildIPhoneGeometry();

  it("is 71.85 × 150.01 × 8.75 mm, front face where the old glass was", () => {
    expect(IPHONE_WIDTH).toBeCloseTo(0.72, 6);
    expect(IPHONE_HEIGHT).toBeCloseTo(150.01 * MM, 6);
    expect(IPHONE_DEPTH).toBeCloseTo(8.75 * MM, 6);
    const b = box([...geometry.body, ...geometry.glass]);
    expect(b.min.x).toBeCloseTo(-IPHONE_WIDTH / 2, 3);
    expect(b.max.x).toBeCloseTo(IPHONE_WIDTH / 2, 3);
    expect(b.min.y).toBeCloseTo(0, 3);
    expect(b.max.y).toBeCloseTo(IPHONE_HEIGHT, 3);
    expect(b.min.z).toBeCloseTo(IPHONE_FRONT_Z, 3);
    expect(b.max.z - b.min.z).toBeCloseTo(8.76 * MM, 3);
  });

  it("stands the plateau 2.78 mm proud of the back across the top 48.9", () => {
    const body = box(geometry.body);
    const plateau = box(geometry.plateau);
    expect(plateau.max.z - body.max.z).toBeCloseTo(2.78 * MM, 3);
    // Where it first stands 0.05 mm off the back: just above the cove's foot
    // at 48.9 mm, since the cove leaves the back tangent to it.
    const pos = geometry.plateau[0]!.getAttribute("position");
    let foot = Infinity;
    for (let i = 0; i < pos.count; i++)
      if (pos.getZ(i) - body.max.z > 0.05 * MM)
        foot = Math.min(foot, pos.getY(i));
    expect(foot).toBeGreaterThan(IPHONE_HEIGHT - 49.0 * MM);
    expect(foot).toBeLessThan(IPHONE_HEIGHT - 47.8 * MM);
    expect(plateau.max.x - plateau.min.x).toBeLessThanOrEqual(IPHONE_WIDTH);
  });

  it("climbs out of the back through a concave cove at the plateau's lower edge", () => {
    // Up from the cove's foot at 48.9 mm: a convex shoulder
    // would be more than half its 2.78 mm up within the first millimetre;
    // a cove is barely off the back there and steepens toward the face.
    const pos = geometry.plateau[0]!.getAttribute("position");
    const back = IPHONE_FRONT_Z + 8.76 * MM;
    const foot = IPHONE_HEIGHT - 48.9 * MM;
    const rise = (from: number, to: number) => {
      let r = 0;
      for (let i = 0; i < pos.count; i++) {
        // The straight lower edge, between the R12 corners.
        if (Math.abs(pos.getX(i)) > (71.85 / 2 - 11.9) * MM) continue;
        const d = (pos.getY(i) - foot) / MM;
        if (d >= from && d <= to) r = Math.max(r, (pos.getZ(i) - back) / MM);
      }
      return r;
    };
    // Tangent to the back where it leaves it: no crease at the foot.
    expect(rise(0, 0.4)).toBeLessThan(0.06);
    expect(rise(0, 1.1)).toBeLessThan(0.45);
    expect(rise(2.4, 2.8)).toBeGreaterThan(1.5);
  });

  it("follows Apple's corner: 3.80 mm in at the diagonal, not a round", () => {
    // At mid-thickness the body's outline passes the diagonal point of
    // detail A: 3.80 in from the side and down from the top.
    const pos = geometry.body[0]!.getAttribute("position");
    const corner = new THREE.Vector2(
      -IPHONE_WIDTH / 2 + 3.8 * MM,
      IPHONE_HEIGHT - 3.8 * MM,
    );
    let nearest = Infinity;
    for (let i = 0; i < pos.count; i++)
      nearest = Math.min(
        nearest,
        corner.distanceTo(new THREE.Vector2(pos.getX(i), pos.getY(i))),
      );
    expect(nearest).toBeLessThan(0.15 * MM);
  });

  it("faces every surface outward", () => {
    // The side band's normals point away from the phone's centre line, the
    // back cap's toward +z and the cover glass's toward −z.
    const band = geometry.body[0]!;
    const pos = band.getAttribute("position");
    const normal = band.getAttribute("normal");
    const midZ = IPHONE_FRONT_Z + IPHONE_DEPTH / 2;
    let checked = 0;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getZ(i) - midZ) > 0.3 * MM) continue;
      const out = new THREE.Vector2(
        pos.getX(i),
        pos.getY(i) - IPHONE_HEIGHT / 2,
      );
      const n = new THREE.Vector2(normal.getX(i), normal.getY(i));
      expect(n.dot(out)).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
    expect(geometry.body[1]!.getAttribute("normal").getZ(0)).toBeCloseTo(1, 3);
    expect(geometry.glass[1]!.getAttribute("normal").getZ(0)).toBeCloseTo(
      -1,
      3,
    );
    expect(geometry.plateau[1]!.getAttribute("normal").getZ(0)).toBeCloseTo(
      1,
      3,
    );
  });

  it("draws the logo 20.04 mm tall and the display 66.57 mm wide", () => {
    const logo = box([geometry.logo]);
    expect(logo.max.y - logo.min.y).toBeCloseTo(20.04 * MM, 4);
    expect(IPHONE_DISPLAY.width).toBeCloseTo(66.57 * MM, 6);
  });
});

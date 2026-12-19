import { describe, expect, it } from "vitest";

import { glassGeometry } from "./coordinationGlassGeometry";
import {
  SEA_CROSSING_MS,
  glassProjection,
  glassStart,
  seaImage,
} from "./coordinationHandoff";

describe("the glass Coordination mark", () => {
  it("keeps the CR strokes and holes through the bevels", () => {
    const shape = glassGeometry();
    const vertices = shape.getAttribute("position");
    const role = shape.getAttribute("role");
    const normal = shape.getAttribute("normal");
    const rings = [[], [], []] as [number[], number[], number[]];
    let clearance = Infinity;
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i),
        y = vertices.getY(i),
        tag = role.getX(i);
      const offset = tag === 0 ? 0 : tag === 2 ? 157 : -157;
      rings[tag]!.push(Math.hypot(x - offset, y - offset));
      if (tag === 0)
        clearance = Math.min(
          clearance,
          Math.hypot(x - 157, y - 157),
          Math.hypot(x + 157, y + 157),
        );
      if (!Number.isFinite(normal.getX(i) + normal.getY(i) + normal.getZ(i)))
        throw new Error("Invalid surface normal");
    }
    for (const [i, radii] of rings.entries()) {
      expect(Math.min(...radii)).toBeCloseTo(i === 0 ? 185 : 37, 2);
      expect(Math.max(...radii)).toBeCloseTo(i === 0 ? 259 : 111, 2);
    }
    // A direct check in screen coordinates guards the handoff to the SVG.
    const sun = Array.from({ length: vertices.count }, (_, i) => i).filter(
      (i) => role.getX(i) === 2,
    );
    expect(sun.length).toBeGreaterThan(0);
    expect(
      sun.every((i) => vertices.getX(i) > 0 && -vertices.getY(i) < 0),
    ).toBe(true);
    expect(clearance - 111).toBeCloseTo(37, 1);
    shape.dispose();
  });
  it("freezes the projected centre for the flight, regardless of where the visitor clicked", () => {
    const frame = { x: 412, y: 120, diameter: 99, image: seaImage(20) };
    glassProjection.current = () => frame;
    try {
      const start = glassStart({ x: 0, y: 0 }, 20);
      // The centre is outside the viewport but the right rim is still visible.
      frame.x = -18;
      const next = glassStart({ x: 2, y: 118 }, 6);
      expect(next).toMatchObject({ x: -18, image: seaImage(6) });
      expect(start.x).toBe(412);
      expect(start.image).toBe(seaImage(20));
      expect(SEA_CROSSING_MS).toBeGreaterThanOrEqual(4600);
      expect(SEA_CROSSING_MS).toBeLessThan(5500);
    } finally {
      glassProjection.current = null;
    }
  });
  it("matches the day and night stills on the destination", () => {
    expect([5, 6, 17, 18].map(seaImage)).toEqual(
      ["moon", "sun", "sun", "moon"].map(
        (name) => "/images/stacks/coordination/" + name + ".webp",
      ),
    );
  });
});

import { BufferGeometry, Float32BufferAttribute } from "three";

// A polished lens section. Angle runs counterclockwise. The section runs
// from the outside over the front to the bore, then returns over the back.
const section = [
  [37, 0],
  [36, 10],
  [33, 15],
  [28, 18],
  [18, 20],
  [0, 21],
  [-18, 20],
  [-28, 18],
  [-33, 15],
  [-36, 10],
  [-37, 0],
  [-36, -10],
  [-31, -16],
  [0, -20],
  [31, -16],
  [36, -10],
] as const;

export function glassGeometry() {
  const coords: number[] = [],
    roles: number[] = [],
    indices: number[] = [];
  function vertex(x: number, y: number, z: number, role: number) {
    coords.push(x, y, z);
    return roles.push(role) - 1;
  }
  const count = section.length;
  for (const side of [1, -1]) {
    for (const arc of [true, false]) {
      const role = arc ? 0 : side === 1 ? 2 : 1;
      const steps = arc ? 42 : 64;
      const first = roles.length;
      // Three's Y axis points up. The sun at (157, -157) in the SVG
      // sits at (157, 157) on the shelf.
      const start = side === 1 ? Math.PI / 4 : (5 * Math.PI) / 4;
      for (let i = 0; i < (arc ? steps + 1 : steps); i++) {
        for (const [delta, z] of section) {
          const radius = (arc ? 222 : 74) + delta;
          const cut = arc
            ? Math.acos(
                (radius * radius + 222 * 222 - 148 * 148) / (444 * radius),
              )
            : 0;
          const angle = arc
            ? start + cut + ((Math.PI - 2 * cut) * i) / steps
            : (2 * Math.PI * i) / steps;
          const offset = arc ? 0 : side * 157;
          vertex(
            offset + radius * Math.cos(angle),
            offset + radius * Math.sin(angle),
            z,
            role,
          );
        }
      }
      for (let i = 0; i < steps; i++) {
        const a = first + i * count;
        const b = arc || i < steps - 1 ? a + count : first;
        for (let j = 0; j < count; j++) {
          const k = (j + 1) % count;
          indices.push(a + j, b + j, a + k, a + k, b + j, b + k);
        }
      }
      if (!arc) continue;
      // Give the concave end faces their own vertices for sharp rims.
      for (const end of [0, steps]) {
        const base = first + end * count;
        const rim = section.map((_, j) => {
          const offset = 3 * (base + j);
          return vertex(
            coords[offset]!,
            coords[offset + 1]!,
            coords[offset + 2]!,
            role,
          );
        });
        for (let j = 1; j < count - 1; j++) {
          if (end === 0) indices.push(rim[0]!, rim[j]!, rim[j + 1]!);
          else indices.push(rim[0]!, rim[j + 1]!, rim[j]!);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(coords, 3));
  geometry.setAttribute("role", new Float32BufferAttribute(roles, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

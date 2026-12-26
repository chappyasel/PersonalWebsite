import * as THREE from "three";

// The globe's glass, cut into pieces that fit together. Each piece is the part
// of the ball nearest to one seed, so the cuts run straight between neighbours
// the way cracks do, small round the blow and large far from it.

export type Shard = {
  /** Where its middle sits on the whole ball. */
  home: THREE.Vector3;
  /** Its width, roughly. */
  size: number;
  /** Its corners in `position`, as a range. */
  start: number;
  count: number;
};

export type Shards = {
  pieces: Shard[];
  /** Corners measured from their own piece's middle. */
  corner: Float32Array;
  normal: Float32Array;
  /** How far each corner is from its piece's cut edge. */
  rim: Float32Array;
  /** Angle from the blow, for a crack that spreads. */
  reach: Float32Array;
  index: number[];
};

export function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Rings of pieces out from the blow: how far each is, in radians, and how
 * many pieces go round it. Few and long, so the cracks run outwards. */
const RINGS = [
  [0.1, 5],
  [0.3, 9],
  [0.68, 13],
  [1.2, 15],
  [1.85, 13],
  [2.6, 7],
] as const;

/** Cuts a ball round the origin. `blow` points at where it was struck. */
export function cutBall(
  radius: number,
  blow: THREE.Vector3,
  random: () => number,
): Shards {
  const across = new THREE.Vector3(0.3, 1, 0.2).cross(blow).normalize();
  const along = blow.clone().cross(across);
  const seeds = RINGS.flatMap(([away, count], ring) =>
    Array.from({ length: count }, (_, i) => {
      const polar = away * (0.78 + 0.44 * random());
      const round =
        ((i + 0.5 * (ring % 2) + 0.75 * (random() - 0.5)) / count) *
        Math.PI *
        2;
      return new THREE.Vector3()
        .addScaledVector(blow, Math.cos(polar))
        .addScaledVector(across, Math.sin(polar) * Math.cos(round))
        .addScaledVector(along, Math.sin(polar) * Math.sin(round))
        .normalize();
    }),
  );
  const pieces: Shard[] = [];
  const corner: number[] = [];
  const normal: number[] = [];
  const rim: number[] = [];
  const reach: number[] = [];
  const index: number[] = [];
  const cut = new THREE.Vector3();
  for (const seed of seeds) {
    const u = new THREE.Vector3(seed.y, seed.z, -seed.x)
      .cross(seed)
      .normalize();
    const v = seed.clone().cross(u);
    let outline = [
      [-3, -3],
      [3, -3],
      [3, 3],
      [-3, 3],
    ].map(([a, b]) =>
      seed.clone().addScaledVector(u, a!).addScaledVector(v, b!),
    );
    for (const other of seeds) {
      if (other === seed) continue;
      cut.subVectors(seed, other);
      const next: THREE.Vector3[] = [];
      outline.forEach((from, i) => {
        const to = outline[(i + 1) % outline.length]!;
        const a = from.dot(cut);
        const b = to.dot(cut);
        if (a >= 0) next.push(from);
        if (a >= 0 !== b >= 0) next.push(from.clone().lerp(to, a / (a - b)));
      });
      outline = next;
    }
    if (outline.length < 3) continue;
    const home = new THREE.Vector3();
    for (const p of outline) home.add(p.setLength(radius));
    home.setLength(radius);
    const start = corner.length / 3;
    const put = (p: THREE.Vector3, share: number) => {
      const at = home.clone().lerp(p, share).setLength(radius);
      const n = at.clone().normalize();
      corner.push(at.x - home.x, at.y - home.y, at.z - home.z);
      normal.push(n.x, n.y, n.z);
      rim.push((1 - share) * p.distanceTo(home));
      reach.push(n.angleTo(blow));
    };
    put(home, 0);
    rim[rim.length - 1] = Math.min(...outline.map((p) => p.distanceTo(home)));
    // A ring half way out, so a big piece keeps the ball's curve.
    for (const p of outline) put(p, 0.55);
    for (const p of outline) put(p, 1);
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b] = [start + 1 + i, start + 1 + j];
      index.push(start, a, b, a, a + n, b + n, a, b + n, b);
    }
    pieces.push({
      home,
      size: Math.max(...outline.map((p) => p.distanceTo(home))),
      start,
      count: 1 + 2 * n,
    });
  }
  return {
    pieces,
    corner: new Float32Array(corner),
    normal: new Float32Array(normal),
    rim: new Float32Array(rim),
    reach: new Float32Array(reach),
    index,
  };
}

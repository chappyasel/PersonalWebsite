import * as THREE from "three";

// The globe's glass, cut the way a blow cuts it. Long cracks run out from where
// it was struck and shorter ones join them up. The slabs that leaves then snap
// again, wherever and however unevenly, so the pieces are slivers and wedges of
// every size. Tiny splinters fly off the cracks.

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
  /** Every piece of the ball, then the splinters. */
  pieces: Shard[];
  /** How many of the pieces are the ball. */
  whole: number;
  /** Corners measured from their own piece's middle. */
  corner: Float32Array;
  normal: Float32Array;
  /** How far each corner is from its piece's cut edge. */
  rim: Float32Array;
  /** Angle from the blow, for a crack that spreads. */
  reach: Float32Array;
  /** How a piece sits a little out of true once cracked, across and up, and
   * whether this is the glass's thickness and not its face. */
  cant: Float32Array;
  index: number[];
  /** How much of `index` is the ball. */
  wholeIndex: number;
};

export function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** How many cracks run out from the blow, and how far from it, in radians, the
 * others cross them. */
const CRACKS = 11;
const CROSSINGS = [0.15, 0.36, 0.66, 1.05, 1.55, 2.15, 2.7];
const THICK = 0.024;
const SPLINTERS = 130;

type Outline = THREE.Vector3[];

const middleOf = (outline: Outline) =>
  outline.reduce((sum, p) => sum.add(p), new THREE.Vector3()).normalize();

/** Snaps a piece in two along a straight line between two of its edges. */
function snap(outline: Outline, random: () => number): [Outline, Outline] {
  const n = outline.length;
  const edge = (i: number) => outline[i % n]!.distanceTo(outline[(i + 1) % n]!);
  // The longest edge gives, and one that doesn't have to be opposite.
  let first = 0;
  for (let i = 1; i < n; i++) if (edge(i) > edge(first)) first = i;
  const second = first + 1 + Math.floor(random() * (n - 1));
  const along = (i: number) =>
    outline[i % n]!.clone()
      .lerp(outline[(i + 1) % n]!, 0.2 + 0.6 * random())
      .normalize();
  const a = along(first);
  const b = along(second);
  const one = [a];
  for (let i = first + 1; i <= second; i++) one.push(outline[i % n]!);
  one.push(b);
  const two = [b];
  for (let i = second + 1; i <= first + n; i++) two.push(outline[i % n]!);
  two.push(a);
  return [one, two];
}

/** Gives each piece the corners its neighbours have along its own edges. A
 * corner is on the ball, off the straight edge beside it, so without this the
 * two would leave a slit. */
function join(outlines: Outline[]): Outline[] {
  const corners = [...new Set(outlines.flat())];
  const across = new THREE.Vector3();
  return outlines.map((outline) =>
    outline.flatMap((p, i) => {
      const q = outline[(i + 1) % outline.length]!;
      const long = p.distanceTo(q);
      across.crossVectors(p, q).normalize();
      const between = corners
        .filter(
          (c) =>
            Math.abs(c.dot(across)) < 1e-7 &&
            c.distanceTo(p) < long - 1e-7 &&
            c.distanceTo(q) < long - 1e-7,
        )
        .sort((a, b) => a.distanceTo(p) - b.distanceTo(p));
      return [p, ...between];
    }),
  );
}

/** Cuts a ball round the origin. `blow` points at where it was struck. */
export function cutBall(
  radius: number,
  blow: THREE.Vector3,
  random: () => number,
): Shards {
  const across = new THREE.Vector3(0.3, 1, 0.2).cross(blow).normalize();
  const along = blow.clone().cross(across);
  const spot = (polar: number, round: number) =>
    new THREE.Vector3()
      .addScaledVector(blow, Math.cos(polar))
      .addScaledVector(across, Math.sin(polar) * Math.cos(round))
      .addScaledVector(along, Math.sin(polar) * Math.sin(round));
  const turn = (2 * Math.PI) / CRACKS;
  const bearing = Array.from(
    { length: CRACKS },
    (_, i) => (i + 0.75 * (random() - 0.5)) * turn,
  );
  const rings = CROSSINGS.map((away, ring) => {
    const room = away - (CROSSINGS[ring - 1] ?? 0);
    return bearing.map((round) =>
      spot(
        away + 0.6 * room * (random() - 0.5),
        // A crack wanders as it goes, but never into the next one.
        round + 0.16 * turn * (random() - 0.5),
      ),
    );
  });
  const slabs: Outline[] = [];
  for (let i = 0; i < CRACKS; i++) {
    const j = (i + 1) % CRACKS;
    slabs.push([blow.clone(), rings[0]![i]!, rings[0]![j]!]);
    for (let ring = 1; ring < rings.length; ring++)
      slabs.push([
        rings[ring - 1]![i]!,
        rings[ring]![i]!,
        rings[ring]![j]!,
        rings[ring - 1]![j]!,
      ]);
    const last = rings[rings.length - 1]!;
    slabs.push([last[i]!, blow.clone().negate(), last[j]!]);
  }
  const outlines: Outline[] = [];
  const breakUp = (outline: Outline, left: number) => {
    const middle = middleOf(outline);
    const wide = Math.max(...outline.map((p) => p.distanceTo(middle)));
    if (left === 0 || wide < 0.17 + 0.62 * random()) {
      outlines.push(outline);
      return;
    }
    for (const half of snap(outline, random)) breakUp(half, left - 1);
  };
  for (const slab of slabs) breakUp(slab, 3);

  const pieces: Shard[] = [];
  const corner: number[] = [];
  const normal: number[] = [];
  const rim: number[] = [];
  const reach: number[] = [];
  const cant: number[] = [];
  const index: number[] = [];
  const side = new THREE.Vector3();
  const add = (outline: Outline) => {
    const home = middleOf(outline).multiplyScalar(radius);
    const start = corner.length / 3;
    const tilt = [random() - 0.5, random() - 0.5];
    const put = (
      at: THREE.Vector3,
      n: THREE.Vector3,
      inside: number,
      thick: number,
    ) => {
      corner.push(at.x - home.x, at.y - home.y, at.z - home.z);
      normal.push(n.x, n.y, n.z);
      rim.push(inside);
      reach.push(at.angleTo(blow));
      cant.push(tilt[0]!, tilt[1]!, thick);
    };
    const n = outline.length;
    const edge = outline.map((p) => p.clone().multiplyScalar(radius));
    const inner = Math.min(...edge.map((p) => p.distanceTo(home)));
    const face = (share: number) => {
      for (const p of edge) {
        const at = home.clone().lerp(p, share).setLength(radius);
        put(at, at.clone().normalize(), (1 - share) * inner, 0);
      }
    };
    put(home, home.clone().normalize(), inner, 0);
    // A ring half way out, so a big piece keeps the ball's curve.
    face(0.55);
    face(1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b] = [start + 1 + i, start + 1 + j];
      index.push(start, a, b, a, a + n, b + n, a, b + n, b);
    }
    // The cut faces round it, which show how thick the glass is.
    for (let i = 0; i < n; i++) {
      const p = edge[i]!;
      const q = edge[(i + 1) % n]!;
      side.copy(q).sub(p).cross(p).normalize();
      if (side.dot(home) > side.dot(p)) side.negate();
      const at = corner.length / 3;
      for (const [corner, deep] of [
        [p, 1],
        [q, 1],
        [q, 1 - THICK],
        [p, 1 - THICK],
      ] as const)
        put(corner.clone().multiplyScalar(deep), side, 1, 1);
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    pieces.push({
      home,
      size: Math.max(...edge.map((p) => p.distanceTo(home))),
      start,
      count: corner.length / 3 - start,
    });
  };
  for (const outline of join(outlines)) add(outline);
  const whole = pieces.length;
  const wholeIndex = index.length;
  for (let i = 0; i < SPLINTERS; i++) {
    // Off some corner, and more of them near the blow.
    const from = outlines[Math.floor(random() ** 1.5 * outlines.length)]!;
    const at = from[Math.floor(random() * from.length)]!;
    const long = 0.02 + 0.07 * random() ** 3;
    const round = random() * 2 * Math.PI;
    add(
      [0, 1.9 + random(), 3.6 + random()].map((a, k) =>
        at
          .clone()
          .addScaledVector(across, long * Math.cos(round + a) * (k ? 0.6 : 1))
          .addScaledVector(along, long * Math.sin(round + a) * (k ? 0.6 : 1))
          .addScaledVector(blow, 0.4 * long * (random() - 0.5))
          .normalize(),
      ),
    );
  }
  return {
    pieces,
    whole,
    corner: new Float32Array(corner),
    normal: new Float32Array(normal),
    rim: new Float32Array(rim),
    reach: new Float32Array(reach),
    cant: new Float32Array(cant),
    index,
    wholeIndex,
  };
}

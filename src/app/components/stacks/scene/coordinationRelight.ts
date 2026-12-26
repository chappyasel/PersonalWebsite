// Part of a prop can be past the edge of the screen when the shelf goes down,
// most often the top of the portrait on a phone. The snapshot has no light for
// that part. This finds how the light changed the part that was on screen, so
// the rest can be drawn the same way.

/** For each channel, lit = bare * gain + lift. */
export type Light = {
  gain: [number, number, number];
  lift: [number, number, number];
};

/** Too few samples to tell how one thing is lit. */
const FEW = 24;

/** `bare`, `lit` and `owner` are the same small picture as RGBA bytes: the
 * paint alone, the snapshot, and in red which piece is there, from 1. Where
 * something else covers the piece, `lit` has alpha 0. A piece that hardly shows
 * takes the light of all of them together. */
export function matchLight(
  bare: Uint8Array,
  lit: Uint8Array,
  owner: Uint8Array,
  pieces: number,
): Light[] {
  // Four sums for each channel of each piece, with all of them together at 0.
  const sums = new Float64Array((pieces + 1) * 12);
  const count = new Uint32Array(pieces + 1);
  for (let at = 0; at < owner.length; at += 4) {
    const piece = owner[at]!;
    if (piece < 1 || piece > pieces || !lit[at + 3]) continue;
    for (const n of [0, piece]) {
      count[n]!++;
      for (let c = 0; c < 3; c++) {
        const x = bare[at + c]! / 255;
        const y = lit[at + c]! / 255;
        const s = n * 12 + c * 4;
        sums[s]! += x;
        sums[s + 1]! += y;
        sums[s + 2]! += x * x;
        sums[s + 3]! += x * y;
      }
    }
  }
  return Array.from({ length: pieces }, (_, i) => {
    const n = count[i + 1]! < FEW ? 0 : i + 1;
    const light: Light = { gain: [1, 1, 1], lift: [0, 0, 0] };
    const many = count[n]!;
    if (many < FEW) return light;
    for (let c = 0; c < 3; c++) {
      const s = n * 12 + c * 4;
      const x = sums[s]! / many;
      const y = sums[s + 1]! / many;
      const spread = sums[s + 2]! / many - x * x;
      const together = sums[s + 3]! / many - x * y;
      // One flat color says nothing about contrast.
      const slope = spread > 0.0015 ? together / spread : y / Math.max(x, 0.02);
      const gain = Math.min(2.5, Math.max(0.4, slope));
      light.gain[c] = gain;
      light.lift[c] = y - gain * x;
    }
    return light;
  });
}

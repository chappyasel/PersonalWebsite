import { describe, expect, it } from "vitest";

import { matchLight } from "./coordinationRelight";

/** A picture of pixels, each a piece's number, its bare paint, and its light. */
function picture(pixels: [number, number, number][]) {
  const [bare, lit, owner] = [0, 1, 2].map(
    () => new Uint8Array(pixels.length * 4),
  ) as [Uint8Array, Uint8Array, Uint8Array];
  pixels.forEach(([piece, paint, shown], i) => {
    owner[i * 4] = piece;
    bare.fill(paint, i * 4, i * 4 + 3);
    lit.fill(shown, i * 4, i * 4 + 3);
    lit[i * 4 + 3] = 255;
  });
  return [bare, lit, owner] as const;
}
const many = (piece: number, light: (paint: number) => number) =>
  Array.from({ length: 60 }, (_, i): [number, number, number] => {
    const paint = 20 + 2 * i;
    return [piece, paint, Math.round(light(paint))];
  });

describe("lighting what was off the screen", () => {
  it("finds how each piece is lit from the part that shows", () => {
    const [one, two] = matchLight(
      ...picture([
        ...many(1, (paint) => 1.4 * paint - 10),
        ...many(2, (paint) => 0.7 * paint + 20),
      ]),
      2,
    );
    expect(one!.gain[0]).toBeCloseTo(1.4, 1);
    expect(one!.lift[0]).toBeCloseTo(-10 / 255, 1);
    expect(two!.gain[2]).toBeCloseTo(0.7, 1);
    expect(two!.lift[2]).toBeCloseTo(20 / 255, 1);
  });

  it("lights a piece that hardly shows like the rest", () => {
    const [, hidden] = matchLight(
      ...picture([...many(1, (paint) => 1.5 * paint), [2, 10, 250]]),
      2,
    );
    expect(hidden!.gain[0]).toBeCloseTo(1.5, 0);
  });

  it("ignores what is covered, such as a board's feet in the grass", () => {
    const [bare, lit, owner] = picture([
      ...many(1, (paint) => 1.4 * paint),
      ...many(1, () => 250),
    ]);
    for (let i = 60; i < 120; i++) lit[i * 4 + 3] = 0;
    expect(matchLight(bare, lit, owner, 1)[0]!.gain[1]).toBeCloseTo(1.4, 1);
  });

  it("brightens one flat color without guessing at contrast", () => {
    const flat = Array.from({ length: 60 }, (): [number, number, number] => [
      1, 100, 150,
    ]);
    const [light] = matchLight(...picture(flat), 1);
    expect(light!.gain[0]).toBeCloseTo(1.5);
    expect(light!.lift[0]).toBeCloseTo(0);
  });

  it("changes nothing when there is nothing to go by", () => {
    expect(matchLight(...picture([[0, 9, 9]]), 1)).toEqual([
      { gain: [1, 1, 1], lift: [0, 0, 0] },
    ]);
  });
});

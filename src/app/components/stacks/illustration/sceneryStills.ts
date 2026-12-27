import type { RoomArtworkTheme } from "./artwork/types";

/** The still behind each 2D shelf, by its stop on the traverse. The camera
 * stands somewhere else at every stop, so each has its own view of the skyline.
 * `scripts/generate/room-scenery.mjs` captures them from the 3D room. */
const SCENERY_STOPS: Readonly<Record<number, string>> = {
  0: "about",
  1: "books",
  1.52: "golf",
  2: "weightlifting",
  3: "systems",
  4: "projects",
  5: "musings",
  6: "talks",
};

/** First match wins. The room's camera holds its vertical angle within each
 * shape, so a center crop of one still lines up at every window size in it. */
export const SCENERY_SHAPES = [
  ["phone", "(max-width: 1199.98px) and (max-aspect-ratio: 3/5)"],
  ["portrait", "(max-width: 1199.98px) and (max-aspect-ratio: 3/4)"],
  ["landscape", "(max-width: 1199.98px)"],
  ["desktop", null],
] as const;

export type SceneryShape = (typeof SCENERY_SHAPES)[number][0];

export function roomSceneryUrl(
  position: number,
  theme: RoomArtworkTheme,
  shape: SceneryShape,
) {
  const stop = SCENERY_STOPS[position];
  return stop
    ? `/images/stacks/scenery/${stop}-${theme}-${shape}.avif`
    : null;
}

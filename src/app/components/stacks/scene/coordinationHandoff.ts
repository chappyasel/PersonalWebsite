// CR uses a 536-unit square. The two 74-unit strokes have 37 units of
// clearance, measured from the *curved* end of each arc to its neighbour.
export const GLASS_DIAMETER = 0.197;
export const SEA_CROSSING_MS = 1550;
export const seaImage = (hour: number) =>
  "/images/stacks/coordination/" +
  (hour >= 6 && hour < 18 ? "sun" : "moon") +
  ".webp";

export type GlassFrame = {
  x: number;
  y: number;
  diameter: number;
  image: string;
};
export const glassProjection: { current: GlassFrame | null } = {
  current: null,
};

export function glassStart(pointer: { x: number; y: number }) {
  return glassProjection.current
    ? { ...glassProjection.current }
    : {
        ...pointer,
        diameter: 82,
        image: seaImage(new Date().getHours()),
      };
}

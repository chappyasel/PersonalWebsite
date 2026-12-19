// CR uses a 536-unit square. The two 74-unit strokes have 37 units of
// clearance, measured from the *curved* end of each arc to its neighbour.
export const GLASS_DIAMETER = 0.197;
export const SEA_CROSSING_MS = 4900;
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
type Origin = Omit<GlassFrame, "image">;
export const glassProjection: { current: (() => Origin | null) | null } = {
  current: null,
};

export function glassStart(
  pointer: { x: number; y: number },
  hour = new Date().getHours(),
): GlassFrame {
  const origin = glassProjection.current?.() ?? { ...pointer, diameter: 82 };
  return { ...origin, image: seaImage(hour) };
}

// Only a UTC hour travels between sites. CR counts the water and cloud
// motion from this same hour even if the next document opens at midnight.
export const tideHour = (startedAt: number) =>
  new Date(performance.timeOrigin + startedAt).getUTCHours();

export type PresentationProfile = "portrait" | "wide" | "short-landscape";

/** Presentation follows viewport geometry only. Input type is deliberately
 * absent: a narrow mouse window and a narrow touchscreen share composition. */
export function presentationProfileForViewport(
  width: number,
  height: number,
): PresentationProfile {
  const safeHeight = Math.max(1, height);
  const aspect = width / safeHeight;
  if (width < 1200 && aspect <= 0.75) return "portrait";
  if (width < 1200 && aspect > 1 && height < 600) return "short-landscape";
  return "wide";
}

/** Where the section card stands beside the room as a tall panel instead of
 * under it: an open iPhone Duo held wide, an iPad on its side, a small desktop
 * window. No phone on its side is 500 px high. `roomBootShell.css` asks
 * `CARD_BESIDE_ROOM_QUERY` before script runs, so the two must agree. The
 * query keeps to min and max: the production build rewrites `width < 1200px`
 * inside an `and` as `not (min-width: 1200px)`, which never matches. */
export function cardBesideRoom(width: number, height: number): boolean {
  return width >= 800 && width < 1200 && height >= 500 && width > height;
}

export const CARD_BESIDE_ROOM_QUERY =
  "(min-width: 800px) and (max-width: 1199.98px) and (min-height: 500px) and (orientation: landscape)";

/** The panel's gap to the window's edges, and its width. */
export const CARD_BESIDE_GAP_PX = 16;
export const CARD_BESIDE_WIDTH = "clamp(320px, 39vw, 400px)";
export function cardBesideWidthPx(width: number) {
  return Math.min(400, Math.max(320, width * 0.39));
}

export function interactionProfileForPointer(
  pointerType: string,
): "coarse" | "fine" {
  return pointerType === "touch" ? "coarse" : "fine";
}

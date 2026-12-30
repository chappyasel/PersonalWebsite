// The strips iOS keeps at the screen's sides. An iPhone Duo stands the tab bar
// and the status bar on one side when it is closed or open wide, so the shelf
// is framed in the width they leave. A phone on its side reports the same strip
// on both sides, which moves nothing. A section card standing beside the room
// (`cardBesideRoom`) takes its width from the left the same way.

export type SideInsets = Readonly<{
  left: number;
  right: number;
  /** The part of `left` a card beside the room takes. With one, no card
   * covers the room's floor. */
  card?: number;
}>;

export const NO_SIDE_INSETS: SideInsets = { left: 0, right: 0 };

/** `roomBootShell.css` hands the safe areas to script through these. */
export const SIDE_INSET_VARS = {
  left: "--room-inset-left",
  right: "--room-inset-right",
  card: "--room-inset-card",
} as const;

/** On <html> while no card stands beside the room, which gives its width back:
 * the card is dismissed, golf has the room, or an app keeps the sheet. */
export const CARD_AWAY_ATTRIBUTE = "data-room-card-away";

/** SELF-CONTAINED BY CONTRACT: the pre-paint script ships this function's
 * source and hands it the variable names. */
export function sideInsetsFromDocument(vars: {
  left: string;
  right: string;
  card: string;
}): SideInsets {
  if (
    typeof window === "undefined" ||
    typeof window.getComputedStyle !== "function"
  )
    return { left: 0, right: 0 };
  const style = window.getComputedStyle(document.documentElement);
  const px = (name: string) =>
    Math.max(0, Number.parseFloat(style.getPropertyValue(name)) || 0);
  const card = px(vars.card);
  return { left: px(vars.left) + card, right: px(vars.right), card };
}

export const readSideInsets = () => sideInsetsFromDocument(SIDE_INSET_VARS);

/** Runs `changed` whenever the strips may have. */
export function watchSideInsets(changed: () => void): () => void {
  window.addEventListener("resize", changed);
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [CARD_AWAY_ATTRIBUTE, "data-chrome-hidden"],
  });
  return () => {
    window.removeEventListener("resize", changed);
    observer.disconnect();
  };
}

/** How far left the image moves so the shelf centres between the strips. */
export function sideInsetShift(side: SideInsets): number {
  return (side.right - side.left) / 2;
}

// The strips iOS keeps at the screen's sides. An iPhone Duo stands the tab bar
// and the status bar on one side when it is closed or open wide, so the shelf
// is framed in the width they leave. A phone on its side reports the same strip
// on both sides, which moves nothing.

export type SideInsets = Readonly<{ left: number; right: number }>;

export const NO_SIDE_INSETS: SideInsets = { left: 0, right: 0 };

/** `roomBootShell.css` hands the safe areas to script through these. */
export const SIDE_INSET_VARS = {
  left: "--room-inset-left",
  right: "--room-inset-right",
} as const;

/** SELF-CONTAINED BY CONTRACT: the pre-paint script ships this function's
 * source and hands it the variable names. */
export function sideInsetsFromDocument(vars: {
  left: string;
  right: string;
}): SideInsets {
  if (
    typeof window === "undefined" ||
    typeof window.getComputedStyle !== "function"
  )
    return { left: 0, right: 0 };
  const style = window.getComputedStyle(document.documentElement);
  const px = (name: string) =>
    Math.max(0, Number.parseFloat(style.getPropertyValue(name)) || 0);
  return { left: px(vars.left), right: px(vars.right) };
}

export const readSideInsets = () => sideInsetsFromDocument(SIDE_INSET_VARS);

/** How far left the image moves so the shelf centres between the strips. */
export function sideInsetShift(side: SideInsets): number {
  return (side.right - side.left) / 2;
}

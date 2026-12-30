/**
 * An iPhone Duo, closed, keeps Safari's buttons and the clock in a column
 * down one side, and so does the iOS app closed or open wide. A page that
 * doesn't ask for `viewport-fit=cover` ends at that column, and the browser
 * fills it with the page's flat background, so a sky stopped in a hard line.
 *
 * Asking for it on every phone would also move a page under the app's top
 * bar, so the page asks only while there is a column.
 */
const COLUMN_MIN_PX = 40;

export type SideColumnReading = {
  /** What the page may draw in, before asking for the column. */
  innerWidth: number;
  /** The window, column included. */
  outerWidth: number;
  /** `env(safe-area-inset-left)` plus the right one, 0 until the page asks. */
  insets: number;
  covering: boolean;
};

/** Whether the page should draw under the column now. */
export function wantsSideCover({
  innerWidth,
  outerWidth,
  insets,
  covering,
}: SideColumnReading): boolean {
  if (covering) return insets >= COLUMN_MIN_PX;
  return outerWidth - innerWidth >= COLUMN_MIN_PX;
}

/** Marks the document while its page draws under the column, for the padding
 * that keeps words out of it (daylight.css). */
export const SIDE_COVER_CLASS = "side-column-cover";

/** Follows the window through folds, and puts the page back as it was when
 * the returned function runs. */
export function installSideCover(): () => void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  // Only iOS has the column, and a page that already covers manages itself.
  if (
    !meta ||
    meta.content.includes("viewport-fit") ||
    !CSS.supports("-webkit-touch-callout", "none")
  )
    return () => undefined;
  const plain = meta.content;
  const root = document.documentElement;
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)";
  document.body.appendChild(probe);
  let covering = false;
  // The window size at which asking got no column, so it isn't asked again.
  let refused = "";
  let timer = 0;

  const cover = (on: boolean) => {
    covering = on;
    meta.content = on ? `${plain}, viewport-fit=cover` : plain;
    root.classList.toggle(SIDE_COVER_CLASS, on);
  };
  const check = () => {
    const style = getComputedStyle(probe);
    const next = wantsSideCover({
      innerWidth: window.innerWidth,
      outerWidth: window.outerWidth,
      insets:
        Number.parseFloat(style.paddingLeft) +
        Number.parseFloat(style.paddingRight),
      covering,
    });
    if (next === covering) return;
    const size = `${window.outerWidth}x${window.outerHeight}`;
    if (next && refused === size) return;
    if (!next) refused = size;
    cover(next);
    // The insets arrive a moment after the page asks.
    schedule();
  };
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(check, 300);
  };
  window.addEventListener("resize", schedule);
  check();
  return () => {
    window.removeEventListener("resize", schedule);
    window.clearTimeout(timer);
    if (covering) cover(false);
    probe.remove();
  };
}

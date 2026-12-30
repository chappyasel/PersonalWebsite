// The iOS app draws Home's section card itself, in native glass, and shows
// the cards from `/app/card` in a clear web view inside it. An app build that
// does sets `data-native-card` on <html> before the page's scripts run; the
// room then leaves its own sheet out and talks to the app here instead. A
// build without it, and the website, keep the room's sheet.

/** Set by the app's user script at document start. Its value is "panel" from a
 * build that stands the card beside the room where `cardBesideRoom` says to,
 * and empty from an older one, whose card is always under the room
 * (`roomBootShell.css`). */
export const NATIVE_CARD_ATTRIBUTE = "data-native-card";

export function hasNativeCard(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute(NATIVE_CARD_ATTRIBUTE)
  );
}

/** Room → app, on `chappyRoom`: the unit the card should show and its resting
 * height, or null when the card should be away (golf, a modal over the room). */
export type RoomCardMessage = {
  card: {
    unit: string;
    label: string;
    index: number;
    peek: number;
    /** The room's own dismissed state (`sheetDismissed`), which its home
     * button and camera share with the card. */
    dismissed: boolean;
  } | null;
};

/** Card page → app, on `chappyCard`: the shown unit's content height, or a
 * tapped link, which the app opens in its tab, the room or Safari. */
export type AppCardMessage =
  | { ready: true }
  | { unit: string; height: number }
  | { open: string }
  | { section: string }
  | { action: "vision-ride" };

/** What the app calls on the room page. */
export type NativeCardControls = {
  /** A sideways swipe on the card: the next or previous unit. False when the
   * room can't travel now. */
  travel(direction: -1 | 1): boolean;
  /** The card's top edge, in px above its resting bottom, and how far it has
   * travelled from peek to expanded (0 to 1). The camera frames the room in
   * what the card leaves. `room` is the screen's height above the tab
   * bar's inset and the card's resting height; a build from before 2026-12-28
   * leaves it out. */
  frame(
    covered: number,
    expansion: number,
    room?: { vh: number; peek: number },
  ): void;
  /** The card was dismissed or brought back from its pill. */
  setDismissed(dismissed: boolean): void;
  /** The card's Vision Pro entry, which needs the room's scene. */
  visionRide(): void;
  /** A section link in the card (`#talks`): travel there, as
   * `StacksSectionLink` does in the room. */
  goTo(hash: string): void;
};

declare global {
  interface Window {
    chappyNativeCard?: NativeCardControls;
    chappyCardShow?: (slug: string) => void;
  }
}

type Handler = { postMessage(message: unknown): void };
type Handlers = { chappyRoom?: Handler; chappyCard?: Handler };

function handlers(): Handlers | undefined {
  return (window as Window & { webkit?: { messageHandlers?: Handlers } }).webkit
    ?.messageHandlers;
}

export function postRoomCard(message: RoomCardMessage): void {
  try {
    handlers()?.chappyRoom?.postMessage(message);
  } catch {
    // Not in the app.
  }
}

export function postToAppCard(message: AppCardMessage): void {
  try {
    handlers()?.chappyCard?.postMessage(message);
  } catch {
    // Not in the app.
  }
}

/** The room sheet's camera coverage (`mobileSheetCameraCoverage`) for a card
 * whose top stands `covered` px above its resting bottom. Half the resting card
 * covers floor the room wasn't using, but only on a tall phone: on a squarer
 * screen, as all of an iPhone Duo's are, the shelf's feet stand where the card
 * is, so there all of the card counts. */
export function nativeCardCoverage(
  covered: number,
  peek: number,
  viewportHeight: number,
  viewportWidth: number,
): number {
  if (viewportHeight <= 0) return 0;
  const emptyFloor = viewportHeight < viewportWidth * 1.5 ? 0 : peek * 0.5;
  return Math.min(1, Math.max(0, (covered - emptyFloor) / viewportHeight));
}

/** The room hides its sheet while one of these marks <html> (StacksHome's
 * chrome rules): an overlay, Field Notes, a focused prop, or a photo. */
export function roomCoversCard(root: HTMLElement): boolean {
  return (
    root.hasAttribute("data-overlay-chrome") ||
    root.hasAttribute("data-field-notes-open") ||
    root.hasAttribute("data-prop-focus") ||
    root.hasAttribute("data-chrome-hidden") ||
    root.hasAttribute("data-vision-ride") ||
    (root.hasAttribute("data-photo-view") &&
      root.getAttribute("data-room-view") !== "illustrated")
  );
}

export const ROOM_COVER_ATTRIBUTES = [
  "data-overlay-chrome",
  "data-field-notes-open",
  "data-prop-focus",
  "data-chrome-hidden",
  "data-vision-ride",
  "data-photo-view",
  "data-room-view",
];

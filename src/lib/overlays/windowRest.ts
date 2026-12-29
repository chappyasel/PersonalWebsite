/** How long the room keeps moving after its window loses focus, and after the
 * last input over a window that still doesn't have it. */
export const WINDOW_REST_DELAY_MS = 2_000;

// iOS can report an unfocused document while someone is using it, so nothing
// with a touchscreen rests, including a tablet with a trackpad.
const DESKTOP_QUERY =
  "(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))";

// macOS sends scrolls and pointer moves to a window that isn't in front.
// Each one wakes the room, so scrolling a background window still works.
const INPUT = [
  "pointermove",
  "pointerdown",
  "pointerup",
  "pointercancel",
  "wheel",
  "keydown",
] as const;
const LIFECYCLE = ["focus", "blur", "pageshow"] as const;

/** The room's window is on screen, but nobody is using it. A visible window
 * otherwise draws at full rate for as long as any part of it shows. */
export function createWindowRest() {
  let snapshot = { enabled: true, resting: false };
  let allowed = false;
  let activeAt = 0;
  let timer: number | null = null;
  let disconnect: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: Partial<typeof snapshot>) => {
    const value = { ...snapshot, ...next };
    if (
      value.enabled === snapshot.enabled &&
      value.resting === snapshot.resting
    )
      return;
    snapshot = value;
    for (const listener of listeners) listener();
  };
  const disarm = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  };
  const check = () => {
    timer = null;
    // A hidden document has no frames to save, and showing it re-arms this.
    if (document.hidden || !window.matchMedia(DESKTOP_QUERY).matches) return;
    const wait = activeAt + WINDOW_REST_DELAY_MS - performance.now();
    if (!document.hasFocus() && wait > 0) {
      timer = window.setTimeout(check, Math.ceil(wait));
      return;
    }
    publish({ resting: !document.hasFocus() });
    // Focus inside an embedded frame comes and goes without an event here.
    if (document.activeElement instanceof HTMLIFrameElement)
      timer = window.setTimeout(check, WINDOW_REST_DELAY_MS);
  };
  /** Keep the room moving, or start it again, and restart the wait. */
  const wake = () => {
    activeAt = performance.now();
    publish({ resting: false });
    if (disconnect && allowed && snapshot.enabled)
      timer ??= window.setTimeout(check, WINDOW_REST_DELAY_MS);
  };
  const connect = () => {
    const passive = { capture: true, passive: true };
    const desktop = window.matchMedia(DESKTOP_QUERY);
    for (const type of [...INPUT, ...LIFECYCLE])
      window.addEventListener(type, wake, passive);
    document.addEventListener("visibilitychange", wake);
    desktop.addEventListener("change", wake);
    return () => {
      for (const type of [...INPUT, ...LIFECYCLE])
        window.removeEventListener(type, wake, passive);
      document.removeEventListener("visibilitychange", wake);
      desktop.removeEventListener("change", wake);
      disarm();
    };
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (!disconnect) {
        disconnect = connect();
        wake();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        disconnect?.();
        disconnect = null;
        snapshot = { ...snapshot, resting: false };
      };
    },
    wake,
    /** False while a boot, ride or crossing is waiting for frames. */
    setAllowed(value: boolean) {
      if (allowed === value) return;
      allowed = value;
      disarm();
      wake();
    },
    setEnabled(enabled: boolean) {
      if (snapshot.enabled === enabled) return;
      disarm();
      publish({ enabled });
      wake();
    },
  };
}

export const windowRest = createWindowRest();

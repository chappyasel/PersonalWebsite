import { useSyncExternalStore } from "react";

type ShelfFocus = Readonly<{
  /** Position in the shelf's visual order, note rows included. */
  index: number | null;
  bookId: string | null;
  /** The ring shows for keyboard focus only. Hover moves the focus, so the
   * arrow keys start from the pointer, but draws nothing. */
  showIndicator: boolean;
  /** Rises with each copied link, so the focused cover can confirm it. */
  copyTrigger: number;
}>;

/**
 * Which book the shelf has focused, kept outside React state on purpose.
 * Hover moves the focus every time the pointer crosses a cover, and as state
 * that re-rendered the whole grid. Each of its `layout` elements then measured
 * itself again, for a change that draws nothing. Here only the book whose ring
 * changes renders.
 */
export function createShelfFocus() {
  let snapshot: ShelfFocus = {
    index: null,
    bookId: null,
    showIndicator: false,
    copyTrigger: 0,
  };
  const listeners = new Set<() => void>();

  return {
    get: () => snapshot,
    set: (next: Partial<ShelfFocus>) => {
      snapshot = { ...snapshot, ...next };
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type ShelfFocusStore = ReturnType<typeof createShelfFocus>;

/** The copy trigger while this book shows the focus ring, otherwise null. */
export function useShelfFocusRing(
  focus: ShelfFocusStore,
  bookId: string,
): number | null {
  return useSyncExternalStore(
    focus.subscribe,
    () => {
      const { bookId: focused, showIndicator, copyTrigger } = focus.get();
      return showIndicator && focused === bookId ? copyTrigger : null;
    },
    () => null,
  );
}

"use client";

import {
  type ReactNode,
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

/**
 * The dashboard's HTML is cached, so it can be hours older than the visit.
 * Text such as "Synced 3 hours ago" has to hydrate with the time the page was
 * rendered, or React finds a mismatch and rebuilds the whole page. These hooks
 * give that time while hydrating and the browser's own time from then on.
 */
const RenderTimeContext = createContext<number | null>(null);

export function RenderTimeProvider({
  at,
  children,
}: {
  at: number;
  children: ReactNode;
}) {
  return (
    <RenderTimeContext.Provider value={at}>
      {children}
    </RenderTimeContext.Provider>
  );
}

const emptySubscribe = () => () => undefined;

function useIsHydrating() {
  return useSyncExternalStore(
    emptySubscribe,
    () => false,
    () => true,
  );
}

export function useNow(): Date {
  const renderedAt = useContext(RenderTimeContext);
  const isHydrating = useIsHydrating();
  return isHydrating && renderedAt !== null ? new Date(renderedAt) : new Date();
}

/** A time within the current UTC day that keeps its identity until the day
 * changes, so charts that only count days don't recompute after hydration. */
export function useStableDay(): Date {
  const now = useNow();
  const day = now.toISOString().slice(0, 10);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => now, [day]);
}

/** Today as YYYY-MM-DD in the reader's zone. The server doesn't know the zone,
 * so the first render uses UTC on both sides. */
export function useToday(): string {
  const now = useNow();
  if (useIsHydrating()) return now.toISOString().slice(0, 10);
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

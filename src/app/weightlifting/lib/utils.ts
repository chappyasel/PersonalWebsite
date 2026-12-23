/** Keep server-prefetched data fresh past the first window focus */
export const QUERY_STALE_TIME = 30 * 60 * 1000; // 30 minutes

const loadedAt = Date.now();

/** For data the server caches for 6 hours (`WEIGHTLIFTING_REVALIDATE`) and
 * prerenders into the dashboard. A visit accepts data up to that old, or every
 * visitor to the cached page would download it all again. A tab left open goes
 * back to the shorter time, so it shows new workouts when the sync status does. */
export function cachedQueryStaleTime() {
  return Date.now() - loadedAt < QUERY_STALE_TIME
    ? 6 * 60 * 60 * 1000
    : QUERY_STALE_TIME;
}

// ── Category colors from WeightliftingApp ────────────────────────────

export const CATEGORY_COLORS: Record<string, string> = {
  "Abs / Core": "#F44336",
  Back: "#3F51B5",
  Biceps: "#8E24AA",
  Cardio: "#E91E63",
  Chest: "#039BE5",
  Legs: "#DAC400",
  Olympic: "#009688",
  Shoulders: "#EF6C00",
  Triceps: "#4CAF50",
  Other: "#6885AB",
};

export function categoryColor(category: string) {
  return CATEGORY_COLORS[category] ?? "#6885AB";
}

export function formatVolume(lbs: number) {
  if (lbs >= 1_000_000) return `${(lbs / 1_000_000).toFixed(1)}M lbs`;
  if (lbs >= 1_000) return `${(lbs / 1_000).toFixed(0)}K lbs`;
  return `${lbs.toLocaleString()} lbs`;
}

export function formatDuration(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

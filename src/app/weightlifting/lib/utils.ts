/** For data the server caches for 6 hours (`WEIGHTLIFTING_REVALIDATE`) and
 * prerenders into the dashboard. Asking again sooner returns the same rows, and
 * a shorter time would make every visitor to the cached page fetch them all. A
 * page older than this refreshes itself. */
export const CACHED_QUERY_STALE_TIME = 6 * 60 * 60 * 1000;

/** Keep server-prefetched data fresh past the first window focus */
export const QUERY_STALE_TIME = 30 * 60 * 1000; // 30 minutes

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

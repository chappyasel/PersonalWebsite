/**
 * Training History's logic (`TrainingOverYears.tsx`): one bar per year, or
 * per month once a year is stepped into, stacked by what the metric splits
 * by. Pure, so the iOS app's native Lifts tab can be checked against the
 * same answers (`src/lib/weightlifting/parity`).
 */
import {
  daysInGymLine,
  eiffelTowersLine,
  setsPerWorkoutLine,
  workoutsPerWeekLine,
} from "./statTranslations";
import { categoryColor } from "./utils";

import { computeYearOverYearDelta, effectiveDaysInYear } from "~/lib/stats/yoy";

/** "all" for lifetime stats (chart = one bar per year), or a "YYYY" year */
export type TrainingScope = "all" | (string & {});
export type TrainingMetric = "volume" | "hours" | "workouts";
export type SummaryMetric = TrainingMetric | "sets";
export type TrainingMode = "total" | "week" | "day";

export const TRAINING_METRICS = ["volume", "hours", "workouts"] as const;
export const TRAINING_MODES = ["total", "week", "day"] as const;
export const SUMMARY_METRICS = ["workouts", "sets", "volume", "hours"] as const;

export const DEFAULT_TRAINING_METRIC: TrainingMetric = "workouts";
export const DEFAULT_TRAINING_MODE: TrainingMode = "total";

/** Toggle choices persist across visits. The "v2" prefix dropped choices
 * saved before the default became Total workouts. */
export const TRAINING_STORAGE_PREFIX = "weightlifting-stats-v2-";

export const METRIC_LABELS: Record<SummaryMetric, string> = {
  volume: "Volume",
  hours: "Hours",
  workouts: "Workouts",
  sets: "Sets",
};

export const MODE_LABELS: Record<TrainingMode, string> = {
  total: "Total",
  week: "/wk",
  day: "/day",
};

export const MODE_SUFFIX: Record<TrainingMode, string> = {
  total: "",
  week: "/wk",
  day: "/day",
};

export const ALL_TIME_LABEL = "All Time";
export const PACIFIC_NOTE = "Workout start times in Pacific time.";

export const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Hours stack by day of week: an ordered light-to-dark ramp, Mon -> Sun
export const DOW_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function dowColor(index: number): string {
  return `hsl(210, 55%, ${78 - index * 8}%)`;
}

// Workouts stack by time of day, bucketed by each workout's start hour in
// the local time where it was logged. Three hue families read as one day
// arc — night/sky blues for the mornings, honey gold for mid-day, sunset
// coral into dusk plum for the evenings. Adjacent-pair CVD and
// normal-vision separation validated on the light card surface; the gold
// deliberately sits above the usual lightness band (a darker gold read as
// mustard), the same brightness class as the Legs category yellow.
export const TOD_LABELS = [
  "Early Morning",
  "Morning",
  "Mid-Day",
  "Evening",
  "Dusk",
];
export const TOD_COLORS = [
  "#4c5d9e",
  "#5994cf",
  "#f2c14e",
  "#e8703d",
  "#8e3f5c",
];
export const TOD_RANGES: Record<string, string> = {
  "Early Morning": "1 – 7 AM",
  Morning: "7 – 11 AM",
  "Mid-Day": "11 AM – 4 PM",
  Evening: "4 – 8 PM",
  Dusk: "8 PM – 1 AM",
};
export function todColor(index: number): string {
  return TOD_COLORS[index] ?? TOD_COLORS[0]!;
}

type Bucket = {
  period: string;
  workouts: number;
  volume: number;
  hours: number;
  sets: number;
};

export type TrainingAnalytics = {
  weekly: Bucket[];
  monthly: Bucket[];
  yearly: Bucket[];
  totals: { workouts: number; volume: number; hours: number; sets: number };
};

export type CategoryVolumeRow = {
  period: string;
  category: string;
  volume: number;
};

export type TrainingSplits = {
  hoursByDow: { period: string; dow: number; hours: number }[];
  workoutsByTime: { period: string; bucket: string; workouts: number }[];
};

/** period ("2023" or "2023-04") → key → value */
export type SplitIndex = Map<string, Map<string, number>>;

function indexSplit<T extends { period: string }>(
  rows: readonly T[],
  key: (row: T) => string,
  value: (row: T) => number,
): SplitIndex {
  const map: SplitIndex = new Map();
  for (const row of rows) {
    // Index every month under both its own key and its year's key
    for (const period of [row.period, row.period.slice(0, 4)]) {
      const inner = map.get(period) ?? new Map<string, number>();
      inner.set(key(row), (inner.get(key(row)) ?? 0) + value(row));
      map.set(period, inner);
    }
  }
  return map;
}

export type TrainingSplitIndexes = {
  /** Alphabetical stacking order, the app's canonical category order */
  categories: string[];
  volume: SplitIndex;
  hours: SplitIndex;
  workouts: SplitIndex;
};

export function indexTrainingSplits(
  categoryVolume: readonly CategoryVolumeRow[],
  splits: TrainingSplits | undefined,
): TrainingSplitIndexes {
  return {
    categories: [...new Set(categoryVolume.map((r) => r.category))].sort(
      (a, b) => a.localeCompare(b),
    ),
    volume: indexSplit(
      categoryVolume,
      (r) => r.category,
      (r) => r.volume,
    ),
    hours: indexSplit(
      splits?.hoursByDow ?? [],
      (r) => DOW_LABELS[r.dow - 1]!,
      (r) => r.hours,
    ),
    workouts: indexSplit(
      splits?.workoutsByTime ?? [],
      (r) => r.bucket,
      (r) => r.workouts,
    ),
  };
}

/** Which keys the metric stacks by, in stacking order. */
export function trainingStackKeys(
  metric: TrainingMetric,
  categories: readonly string[],
): string[] {
  return metric === "volume"
    ? [...categories]
    : metric === "hours"
      ? DOW_LABELS
      : TOD_LABELS;
}

export function trainingStackColor(metric: TrainingMetric, key: string) {
  return metric === "volume"
    ? categoryColor(key)
    : metric === "hours"
      ? dowColor(DOW_LABELS.indexOf(key))
      : todColor(TOD_LABELS.indexOf(key));
}

export type TrainingPoint = {
  label: string;
  period: string;
  volume: number;
  hours: number;
  workouts: number;
  days: number;
  fraction: number;
};

export type TrainingStats = {
  years: string[];
  workouts: number;
  sets: number;
  volume: number;
  hours: number;
  days: number;
  points: TrainingPoint[];
  delta: { pct: number; label: string; prevYear: string } | null;
  pace: { workouts: number; volume: number } | null;
};

export function buildTrainingStats(
  analytics: TrainingAnalytics,
  scope: TrainingScope,
  now: Date = new Date(),
): TrainingStats {
  const years = analytics.yearly.map((b) => b.period); // chronological

  if (scope === "all") {
    const points = analytics.yearly.map((bucket) => {
      const yearNum = Number(bucket.period);
      const totalDays = Math.round(
        (Date.UTC(yearNum + 1, 0, 1) - Date.UTC(yearNum, 0, 1)) / MS_PER_DAY,
      );
      const elapsedDays = effectiveDaysInYear(bucket.period, now);
      return {
        label: bucket.period,
        period: bucket.period,
        volume: bucket.volume,
        hours: Math.round(bucket.hours * 10) / 10,
        workouts: bucket.workouts,
        days: elapsedDays,
        fraction: elapsedDays / totalDays,
      };
    });
    // Elapsed days anchor at the first training week, not January of the
    // first year — summing whole calendar years would dilute the /wk and
    // /day rates
    const firstWeek = analytics.weekly[0]?.period;
    const elapsedDays = firstWeek
      ? Math.max(
          1,
          Math.floor(
            (now.getTime() - new Date(`${firstWeek}T00:00:00Z`).getTime()) /
              MS_PER_DAY,
          ) + 1,
        )
      : points.reduce((sum, p) => sum + p.days, 0);
    return {
      years,
      workouts: analytics.totals.workouts,
      sets: analytics.totals.sets,
      volume: analytics.totals.volume,
      hours: analytics.totals.hours,
      days: elapsedDays,
      points,
      delta: null,
      pace: null,
    };
  }

  const isCurrentYear = Number(scope) === now.getUTCFullYear();
  const yearBucket = analytics.yearly.find((b) => b.period === scope);
  const points = MONTH_LABELS.map((month, i) => {
    const period = `${scope}-${String(i + 1).padStart(2, "0")}`;
    const bucket = analytics.monthly.find((b) => b.period === period);
    // Per-week rates divide by elapsed days for the in-progress month so a
    // month that just started isn't shown as artificially slow
    const daysInMonth = new Date(
      Date.UTC(Number(scope), i + 1, 0),
    ).getUTCDate();
    const isCurrentMonth = isCurrentYear && i === now.getUTCMonth();
    const effectiveDays = isCurrentMonth ? now.getUTCDate() : daysInMonth;
    return {
      label: month,
      period,
      volume: bucket?.volume ?? 0,
      hours: bucket ? Math.round(bucket.hours * 10) / 10 : 0,
      workouts: bucket?.workouts ?? 0,
      days: Math.max(effectiveDays, 1),
      fraction: Math.max(effectiveDays, 1) / daysInMonth,
    };
  });

  // Linear pace projection for the in-progress year
  const yearNum = Number(scope);
  const totalDaysInYear = Math.round(
    (Date.UTC(yearNum + 1, 0, 1) - Date.UTC(yearNum, 0, 1)) / MS_PER_DAY,
  );
  const yearFraction = effectiveDaysInYear(scope, now) / totalDaysInYear;
  const pace =
    isCurrentYear && yearFraction < 1 && yearBucket
      ? {
          workouts: Math.round(yearBucket.workouts / yearFraction),
          volume:
            Math.round(yearBucket.volume / yearFraction / 100_000) * 100_000,
        }
      : null;

  return {
    years,
    workouts: yearBucket?.workouts ?? 0,
    sets: yearBucket?.sets ?? 0,
    volume: yearBucket?.volume ?? 0,
    hours: yearBucket?.hours ?? 0,
    days: effectiveDaysInYear(scope, now),
    points,
    delta: computeYearOverYearDelta(analytics, scope, (b) => b.volume, now),
    pace,
  };
}

/** The rate divisor: 1 for totals, else the span in weeks or days. */
export function modeDivisor(mode: TrainingMode, days: number): number {
  return mode === "total" ? 1 : mode === "week" ? days / 7 : days;
}

export type TrainingBar = {
  label: string;
  value: number;
  projected: number;
  /** One value per stack key, in stacking order */
  segments: { key: string; value: number }[];
};

export function trainingChartData(
  stats: TrainingStats,
  indexes: TrainingSplitIndexes,
  metric: TrainingMetric,
  mode: TrainingMode,
): TrainingBar[] {
  const keys = trainingStackKeys(metric, indexes.categories);
  const split = indexes[metric];
  return stats.points.map((p) => {
    const divisor = modeDivisor(mode, p.days);
    const periodSegments = split.get(p.period);
    let segmentSum = 0;
    const segments = keys.map((key) => {
      const value = (periodSegments?.get(key) ?? 0) / divisor;
      segmentSum += value;
      return { key, value };
    });
    // Volume totals come from the workout-grain analytics (UTC months);
    // the hour/workout splits bucket by local time, so their totals must
    // be the segment sums or the stack height would contradict the label
    const value = metric === "volume" ? p[metric] / divisor : segmentSum;
    // Linear extrapolation for in-progress periods (total mode only —
    // per-week/day rates are already normalized)
    const projected =
      mode === "total" && p.fraction < 1 && value > 0
        ? (value * (1 - p.fraction)) / p.fraction
        : 0;
    return { label: p.label, value, projected, segments };
  });
}

/** The topmost visible stack segment gets the rounded cap. */
export function topSegmentKey(bar: TrainingBar): string | null {
  if (bar.projected > 0) return null;
  for (let i = bar.segments.length - 1; i >= 0; i--) {
    if (bar.segments[i]!.value > 0) return bar.segments[i]!.key;
  }
  return null;
}

/** A bar's tooltip rows: volume sorts by size; the weekday and
 * time-of-day splits keep their natural order. */
export function trainingTooltipRows(bar: TrainingBar, metric: TrainingMetric) {
  return bar.segments
    .filter((s) => s.value > 0)
    .sort((a, b) => (metric === "volume" ? b.value - a.value : 0));
}

/**
 * Legend keeps only segments that actually appear; volume additionally
 * drops categories under 2% so rare ones live in the tooltip alone.
 * Totals are RAW segment sums for the visible scope — the hover number
 * divides them by the scope-wide rate divisor, the way the header stats
 * do, because summing per-month rates would not be a rate.
 */
export function trainingLegend(
  stats: TrainingStats,
  indexes: TrainingSplitIndexes,
  metric: TrainingMetric,
): { keys: string[]; totals: Map<string, number> } {
  const keys = trainingStackKeys(metric, indexes.categories);
  const split = indexes[metric];
  const totals = new Map<string, number>();
  let sum = 0;
  for (const p of stats.points) {
    const segments = split.get(p.period);
    for (const key of keys) {
      const v = segments?.get(key) ?? 0;
      totals.set(key, (totals.get(key) ?? 0) + v);
      sum += v;
    }
  }
  if (sum === 0) return { keys: [], totals };
  const floor = metric === "volume" ? 0.02 : 0;
  return {
    keys: keys.filter((key) => (totals.get(key) ?? 0) / sum > floor),
    totals,
  };
}

/** A legend chip's number for the scope, as the header stats divide. */
export function trainingLegendValue(
  stats: TrainingStats,
  total: number,
  metric: TrainingMetric,
  mode: TrainingMode,
  locale?: string,
): string {
  return formatMetricValue(
    metric,
    mode,
    total / modeDivisor(mode, Math.max(stats.days, 1)),
    locale,
  );
}

/**
 * Adaptive precision: big numbers stay integers, small rates keep decimals.
 * `locale` is the reader's unless given; the parity vectors pin "en-US".
 */
export function formatTrainingNumber(value: number, locale?: string): string {
  if (value >= 100) return Math.round(value).toLocaleString(locale);
  if (value >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

/** Compact volume: 56.2M, 120k, 850 */
export function formatVolumeShort(value: number, locale?: string): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return formatTrainingNumber(value, locale);
}

export function formatMetricValue(
  metric: SummaryMetric,
  mode: TrainingMode,
  value: number,
  locale?: string,
): string {
  if (metric === "volume") return formatVolumeShort(value, locale);
  if (metric === "hours") return `${formatTrainingNumber(value, locale)}h`;
  return mode === "total"
    ? Math.round(value).toLocaleString(locale)
    : formatTrainingNumber(value, locale);
}

export function formatAxisTick(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

/** The bar's label under the chart: 'YY for a year, a month's initial. */
export function trainingAxisLabel(scope: TrainingScope, label: string) {
  return scope === "all" ? `'${label.slice(2)}` : (label[0] ?? "");
}

/** The tooltip's total row label, "Volume/wk". */
export function trainingTotalLabel(
  metric: TrainingMetric,
  mode: TrainingMode,
): string {
  return `${METRIC_LABELS[metric]}${MODE_SUFFIX[mode]}`;
}

export type TrainingSummary = {
  metric: SummaryMetric;
  label: string;
  value: string;
  /** "lbs" after the volume number */
  unit: string | null;
  subline: string | null;
};

/** The four header stats, in the grid's order. */
export function trainingSummary(
  stats: TrainingStats,
  scope: TrainingScope,
  mode: TrainingMode,
  firstWeek: string | null,
  now: Date = new Date(),
  locale?: string,
): TrainingSummary[] {
  const sublines: Record<SummaryMetric, string | null> = {
    workouts:
      scope === "all"
        ? workoutsPerWeekLine(stats.workouts, firstWeek, now)
        : stats.workouts > 0
          ? `${(stats.workouts / (Math.max(stats.days, 1) / 7)).toFixed(1)} a week`
          : null,
    sets: setsPerWorkoutLine(stats.sets, stats.workouts),
    volume: eiffelTowersLine(stats.volume),
    hours: daysInGymLine(stats.hours * 3600),
  };
  // Same fractional-week divisor the bars use — clamping to a whole
  // week here would contradict the chart every early January
  const divisor = modeDivisor(mode, Math.max(stats.days, 1));
  return SUMMARY_METRICS.map((m) => ({
    metric: m,
    label: `${m === "sets" && mode === "total" ? "Total Sets" : METRIC_LABELS[m]}${MODE_SUFFIX[mode]}`,
    value: formatMetricValue(m, mode, stats[m] / divisor, locale),
    unit: m === "volume" ? "lbs" : null,
    subline: mode === "total" ? sublines[m] : null,
  }));
}

/** "▲ 12% volume vs 2024", or null without a previous year to compare. */
export function trainingDeltaText(stats: TrainingStats): string | null {
  if (!stats.delta) return null;
  return `${stats.delta.pct >= 0 ? "▲" : "▼"} ${Math.abs(stats.delta.pct).toFixed(0)}% volume ${stats.delta.label}`;
}

/** "On pace for ~214 workouts · ~5.1M lbs" */
export function trainingPaceText(stats: TrainingStats): string | null {
  if (!stats.pace) return null;
  return `On pace for ~${stats.pace.workouts} workouts · ~${(stats.pace.volume / 1_000_000).toFixed(1)}M lbs`;
}

export function trainingScopeTitle(scope: TrainingScope): string {
  return scope === "all" ? ALL_TIME_LABEL : scope;
}

/**
 * Year stepping: oldest year ‹ … › newest year › All Time. "All" sits one
 * step to the right of the newest year rather than being its own control.
 * Null where the step is disabled.
 */
export function stepTrainingScope(
  years: readonly string[],
  scope: TrainingScope,
  direction: "back" | "forward",
): TrainingScope | null {
  const yearIndex = scope === "all" ? -1 : years.indexOf(scope);
  const newestYear = years[years.length - 1];
  if (direction === "back") {
    const canStepBack = scope === "all" ? years.length > 0 : yearIndex !== 0;
    if (!canStepBack) return null;
    if (scope === "all" || yearIndex === -1) return newestYear ?? null;
    return years[yearIndex - 1] ?? null;
  }
  if (scope === "all") return null;
  if (yearIndex === -1 || yearIndex === years.length - 1) return "all";
  return years[yearIndex + 1] ?? null;
}

/** The forward caret's label: "All time" from the newest year. */
export function stepForwardLabel(
  years: readonly string[],
  scope: TrainingScope,
): string {
  return scope !== "all" && years.indexOf(scope) === years.length - 1
    ? "All time"
    : "Next year";
}

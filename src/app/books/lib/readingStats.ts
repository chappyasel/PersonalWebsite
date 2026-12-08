import type { ReadingAnalytics } from "~/lib/books/types";
import {
  computeYearOverYearDelta,
  effectiveDaysInYear,
  monthPeriod,
} from "~/lib/stats/yoy";

/**
 * The reading stats popover's numbers (`ReadingStatsContent`), pure so the
 * iOS app's port can be checked against the same answers
 * (`src/lib/books/parity`). Both read `books.getReadingAnalytics`.
 */

/** "all" for lifetime stats (chart = one bar per year), or a "YYYY" year */
export type ReadingStatsScope = "all" | (string & {});
export type ReadingMetric = "pages" | "hours" | "books";
export type ReadingMode = "total" | "week" | "day";

export const READING_METRICS = ["pages", "hours", "books"] as const;
export const READING_MODES = ["total", "week", "day"] as const;
/** The headline numbers, in the order they show. */
export const READING_HEADLINES = ["books", "pages", "hours"] as const;

export const DEFAULT_READING_METRIC: ReadingMetric = "pages";
export const DEFAULT_READING_MODE: ReadingMode = "total";

export const METRIC_LABELS: Record<ReadingMetric, string> = {
  pages: "Pages",
  hours: "Hours",
  books: "Books",
};

export const STAT_LABELS: Record<ReadingMetric, string> = {
  pages: "Pages",
  hours: "Listened",
  books: "Books",
};

export const MODE_LABELS: Record<ReadingMode, string> = {
  total: "Total",
  week: "/wk",
  day: "/day",
};

export const MODE_SUFFIX: Record<ReadingMode, string> = {
  total: "",
  week: "/wk",
  day: "/day",
};

export const ALL_TIME_LABEL = "All Time";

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

export type ReadingStatsPoint = {
  label: string;
  pages: number;
  hours: number;
  books: number;
  days: number;
  fraction: number;
};

export type ReadingStats = {
  years: string[];
  books: number;
  pages: number;
  hours: number;
  days: number;
  points: ReadingStatsPoint[];
  delta: { pct: number; label: string; prevYear: string } | null;
  pace: { books: number; pages: number } | null;
};

export function buildReadingStats(
  analytics: ReadingAnalytics,
  scope: ReadingStatsScope,
  now: Date = new Date(),
): ReadingStats {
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
        pages: bucket.pages,
        hours: Math.round(bucket.wallClockHours * 10) / 10,
        books: bucket.books,
        days: elapsedDays,
        fraction: elapsedDays / totalDays,
      };
    });
    return {
      years,
      books: analytics.totals.books,
      pages: analytics.totals.pages,
      hours: analytics.totals.wallClockHours,
      days: points.reduce((sum, p) => sum + p.days, 0),
      points,
      delta: null,
      pace: null,
    };
  }

  const isCurrentYear = Number(scope) === now.getUTCFullYear();
  const yearBucket = analytics.yearly.find((b) => b.period === scope);
  const points = MONTH_LABELS.map((month, i) => {
    const bucket = analytics.monthly.find(
      (b) => b.period === monthPeriod(scope, i),
    );
    // Per-week rates divide by elapsed days for the in-progress month so a
    // month that just started isn't shown as artificially slow
    const daysInMonth = new Date(
      Date.UTC(Number(scope), i + 1, 0),
    ).getUTCDate();
    const isCurrentMonth = isCurrentYear && i === now.getUTCMonth();
    const effectiveDays = isCurrentMonth ? now.getUTCDate() : daysInMonth;
    return {
      label: month,
      pages: bucket?.pages ?? 0,
      hours: bucket ? Math.round(bucket.wallClockHours * 10) / 10 : 0,
      books: bucket?.books ?? 0,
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
          books: Math.round(yearBucket.books / yearFraction),
          pages: Math.round(yearBucket.pages / yearFraction / 100) * 100,
        }
      : null;

  return {
    years,
    books: yearBucket?.books ?? 0,
    pages: yearBucket?.pages ?? 0,
    hours: yearBucket?.wallClockHours ?? 0,
    days: effectiveDaysInYear(scope, now),
    points,
    delta: computeYearOverYearDelta(analytics, scope, (b) => b.pages, now),
    pace,
  };
}

export type ReadingChartBar = {
  label: string;
  value: number;
  projected: number;
};

export function readingChartData(
  stats: ReadingStats,
  metric: ReadingMetric,
  mode: ReadingMode,
): ReadingChartBar[] {
  return stats.points.map((p) => {
    const divisor =
      mode === "total" ? 1 : mode === "week" ? p.days / 7 : p.days;
    const value = p[metric] / divisor;
    // Linear extrapolation for in-progress periods (total mode only —
    // per-week/day rates are already normalized)
    const projected =
      mode === "total" && p.fraction < 1 && value > 0
        ? (value * (1 - p.fraction)) / p.fraction
        : 0;
    return { label: p.label, value, projected };
  });
}

/**
 * Adaptive precision: big numbers stay integers, small rates keep decimals.
 * `locale` is the reader's unless given; the parity vectors pin "en-US".
 */
export function formatReadingNumber(value: number, locale?: string): string {
  if (value >= 100) return Math.round(value).toLocaleString(locale);
  if (value >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

export function formatMetricValue(
  metric: ReadingMetric,
  mode: ReadingMode,
  value: number,
  locale?: string,
): string {
  const formatted =
    mode === "total" && metric !== "hours"
      ? Math.round(value).toLocaleString(locale)
      : formatReadingNumber(value, locale);
  return metric === "hours" ? `${formatted}h` : formatted;
}

/** A headline number for the scope: the total, or its weekly or daily rate. */
export function readingHeadline(
  stats: ReadingStats,
  metric: ReadingMetric,
  mode: ReadingMode,
  locale?: string,
): { value: string; label: string } {
  const divisor =
    mode === "total" ? 1 : mode === "week" ? stats.days / 7 : stats.days;
  return {
    value: formatMetricValue(
      metric,
      mode,
      stats[metric] / Math.max(divisor, 1),
      locale,
    ),
    label: `${STAT_LABELS[metric]}${MODE_SUFFIX[mode]}`,
  };
}

export function formatAxisTick(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

/** The bar's label under the chart: 'YY for a year, a month's initial. */
export function readingAxisLabel(
  scope: ReadingStatsScope,
  label: string,
): string {
  return scope === "all" ? `'${label.slice(2)}` : (label[0] ?? "");
}

/** "▲ 12% pages vs 2024", or null without a previous year to compare. */
export function readingDeltaText(stats: ReadingStats): string | null {
  if (!stats.delta) return null;
  return `${stats.delta.pct >= 0 ? "▲" : "▼"} ${Math.abs(stats.delta.pct).toFixed(0)}% pages ${stats.delta.label}`;
}

/** The pace line's two halves, "~31 books" and "~9,800 pages". */
export function readingPaceParts(
  stats: ReadingStats,
  locale?: string,
): [string, string] | null {
  if (!stats.pace) return null;
  return [
    `On pace for ~${stats.pace.books} books`,
    `~${stats.pace.pages.toLocaleString(locale)} pages`,
  ];
}

export function readingScopeTitle(scope: ReadingStatsScope): string {
  return scope === "all" ? ALL_TIME_LABEL : scope;
}

/**
 * Year stepping: oldest year ‹ … › newest year › All Time. "All" sits one
 * step to the right of the newest year rather than being its own control.
 * Null where the step is disabled.
 */
export function stepReadingScope(
  years: readonly string[],
  scope: ReadingStatsScope,
  direction: "back" | "forward",
): ReadingStatsScope | null {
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

/** Sequential opacity steps for daily wall-clock hours (single-hue ramp) */
export function hoursToOpacity(hours: number): number {
  if (hours <= 0) return 0;
  if (hours < 0.5) return 0.25;
  if (hours < 1) return 0.45;
  if (hours < 2) return 0.65;
  if (hours < 3) return 0.82;
  return 1;
}

/** A heatmap day's fill: the ramp, or the empty cell's faint wash. */
export function readingDayOpacity(wallClockHours: number): number {
  return wallClockHours > 0 ? hoursToOpacity(wallClockHours) : 0.07;
}

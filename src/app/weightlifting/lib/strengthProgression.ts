/**
 * Strength Progression's logic (`StrengthProgressionChart.tsx`): the range
 * and mode controls, the All, PR and Aggregate series, the asymptotic fit,
 * and the exercise picker's rules. Pure, so the iOS app's native Lifts tab
 * can be checked against the same answers (`src/lib/weightlifting/parity`).
 */
import { BASE_NAME_LIFTS } from "./featuredLifts";
import type { ChartMode } from "./searchParams";

export const TIME_RANGES = [
  { label: "All", months: 0 },
  { label: "5Y", months: 60 },
  { label: "2Y", months: 24 },
  { label: "1Y", months: 12 },
  { label: "6M", months: 6 },
] as const;

export const CHART_MODES = [
  { label: "All", value: "all" as ChartMode },
  { label: "PR", value: "pr" as ChartMode },
  { label: "Aggregate", value: "aggregate" as ChartMode },
] as const;

/** With no `?mode=`: PR on a phone, Aggregate wider. */
export function defaultChartMode(isMobile: boolean): ChartMode {
  return isMobile ? "pr" : "aggregate";
}

/** The Add picker lists this many matches. */
export const ADD_PICKER_LIMIT = 20;

export const PROGRESSION_LABELS = {
  add: "Add",
  searchPlaceholder: "Search exercises...",
  noMatches: "No exercises found",
  emptySelection: "Select exercises to view progression",
  noData: "No data for selected exercises",
  axis: "Est. 1RM (lbs)",
  aggregateAxis: "Total Est. 1RM (lbs)",
  prAxis: "PRs / month",
  total: "Total 1RM",
  prCount: "PRs this month",
  trendline: "Trendline",
  target: "Target",
} as const;

/** "12 exercises", the phone's toggle for the pills. */
export function exerciseCountLabel(count: number): string {
  return `${count} exercises`;
}

/** Shorten display names for pills */
export function shortenName(name: string) {
  return name
    .replace(/^Flat Barbell /, "")
    .replace(/^Barbell /, "")
    .replace(/ Press$/, "")
    .replace(/^Back /, "");
}

const MONTH_NAMES = [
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
];

/** "Mar 4 '26", the axis tick */
export function formatProgressionDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-");
  return `${MONTH_NAMES[parseInt(m!) - 1]} ${parseInt(d!)} '${y!.slice(2)}`;
}

/** "Mar 4, 2026", the tooltip's title */
export function formatProgressionDateFull(dateStr: string) {
  const [y, m, d] = dateStr.split("-");
  return `${MONTH_NAMES[parseInt(m!) - 1]} ${parseInt(d!)}, ${y}`;
}

/** Nelder-Mead simplex optimization for 3 parameters with bounds */
export function fitAsymptotic(
  xs: number[],
  ys: number[],
): { a: number; b: number; c: number } | null {
  if (xs.length < 3) return null;

  const maxY = Math.max(...ys);
  const minY = Math.min(...ys);
  const range = maxY - minY;

  // Residual sum of squares
  function ssr(params: [number, number, number]) {
    const [a, b, c] = params;
    let sum = 0;
    for (let i = 0; i < xs.length; i++) {
      const pred = a - b * Math.exp(-c * xs[i]!);
      const diff = pred - ys[i]!;
      sum += diff * diff;
    }
    return sum;
  }

  // Clamp parameters to bounds
  function clamp(params: [number, number, number]): [number, number, number] {
    return [
      Math.max(maxY, Math.min(maxY * 1.5, params[0])),
      Math.max(0, Math.min(3000, params[1])),
      Math.max(1e-6, Math.min(0.01, params[2])),
    ];
  }

  // Initial simplex
  const initial: [number, number, number] = [
    maxY * 1.1,
    range > 0 ? range * 1.5 : 1500,
    0.001,
  ];

  const simplex: [number, number, number][] = [
    clamp(initial),
    clamp([initial[0] * 1.05, initial[1], initial[2]]),
    clamp([initial[0], initial[1] * 1.1, initial[2]]),
    clamp([initial[0], initial[1], initial[2] * 1.5]),
  ];

  const alpha = 1,
    gamma = 2,
    rho = 0.5,
    sigma = 0.5;

  for (let iter = 0; iter < 500; iter++) {
    // Sort by objective value
    simplex.sort((a, b) => ssr(a) - ssr(b));

    const best = simplex[0]!;
    const worst = simplex[3]!;
    const secondWorst = simplex[2]!;

    // Check convergence
    if (ssr(best) < 1 || Math.abs(ssr(worst) - ssr(best)) < 0.01) break;

    // Centroid of all but worst
    const centroid: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      centroid[0] += simplex[i]![0];
      centroid[1] += simplex[i]![1];
      centroid[2] += simplex[i]![2];
    }
    centroid[0] /= 3;
    centroid[1] /= 3;
    centroid[2] /= 3;

    // Reflection
    const reflected = clamp([
      centroid[0] + alpha * (centroid[0] - worst[0]),
      centroid[1] + alpha * (centroid[1] - worst[1]),
      centroid[2] + alpha * (centroid[2] - worst[2]),
    ]);

    if (ssr(reflected) < ssr(secondWorst) && ssr(reflected) >= ssr(best)) {
      simplex[3] = reflected;
      continue;
    }

    if (ssr(reflected) < ssr(best)) {
      // Expansion
      const expanded = clamp([
        centroid[0] + gamma * (reflected[0] - centroid[0]),
        centroid[1] + gamma * (reflected[1] - centroid[1]),
        centroid[2] + gamma * (reflected[2] - centroid[2]),
      ]);
      simplex[3] = ssr(expanded) < ssr(reflected) ? expanded : reflected;
      continue;
    }

    // Contraction
    const contracted = clamp([
      centroid[0] + rho * (worst[0] - centroid[0]),
      centroid[1] + rho * (worst[1] - centroid[1]),
      centroid[2] + rho * (worst[2] - centroid[2]),
    ]);

    if (ssr(contracted) < ssr(worst)) {
      simplex[3] = contracted;
      continue;
    }

    // Shrink
    for (let i = 1; i < 4; i++) {
      simplex[i] = clamp([
        best[0] + sigma * (simplex[i]![0] - best[0]),
        best[1] + sigma * (simplex[i]![1] - best[1]),
        best[2] + sigma * (simplex[i]![2] - best[2]),
      ]);
    }
  }

  simplex.sort((a, b) => ssr(a) - ssr(b));
  const [a, b, c] = simplex[0]!;
  return { a, b, c };
}

/** Days between two date strings */
export function daysBetween(d1: string, d2: string) {
  return (
    (new Date(d2).getTime() - new Date(d1).getTime()) / (1000 * 60 * 60 * 24)
  );
}

export type ProgressionRow = {
  date: string;
  exercise: string;
  bestOneRM: number;
};

export type DatedPoint = { date: string; total: number; _ts: number };

export interface TrendlineResult {
  params: { a: number; b: number; c: number };
  julyPoints: DatedPoint[];
  targetPoint: DatedPoint | null;
  currentTotal: number;
  ratePerYear: number;
  firstDate: string;
}

export type AggregatePoint = {
  date: string;
  /** Absent on the trendline's lone endpoint past the data */
  total?: number;
  prCount: number;
  trendTotal?: number;
};

/** One date's value per lift, for the All and PR lines. */
export type LinePoint = { date: string; values: Record<string, number> };

export type ProgressionSeries =
  | { mode: "aggregate"; points: AggregatePoint[]; trendline: TrendlineResult | null }
  | { mode: "all" | "pr"; points: LinePoint[]; keys: string[] };

/** The first date a range shows, or "" for All. Months count back from
 * `now` in local time, as `Date.setMonth` does. */
export function rangeCutoff(rangeMonths: number, now: Date): string {
  if (rangeMonths <= 0) return "";
  const cutoff = new Date(now.getTime());
  cutoff.setMonth(cutoff.getMonth() - rangeMonths);
  return cutoff.toISOString().slice(0, 10);
}

export function buildProgressionSeries(
  rows: readonly ProgressionRow[],
  selected: readonly string[],
  rangeMonths: number,
  mode: ChartMode,
  now: Date = new Date(),
): ProgressionSeries {
  if (rows.length === 0) {
    return mode === "aggregate"
      ? { mode, points: [], trendline: null }
      : { mode, points: [], keys: [] };
  }

  const cutoffStr = rangeCutoff(rangeMonths, now);
  const today = now.toISOString().slice(0, 10);

  // Filter by time range (used for all/pr modes)
  const filtered =
    rangeMonths > 0 ? rows.filter((d) => d.date >= cutoffStr) : [...rows];

  if (mode === "aggregate") {
    return {
      mode,
      ...buildAggregate(rows, rangeMonths, cutoffStr, today, now),
    };
  }

  let lineRows: readonly ProgressionRow[] = filtered;
  let lastBest: Record<string, number> | null = null;
  if (mode === "pr") {
    // Filter to only ascending values per exercise
    const prData: ProgressionRow[] = [];
    const bestSoFar: Record<string, number> = {};
    const sorted = [...filtered].sort((a, b) => a.date.localeCompare(b.date));
    for (const row of sorted) {
      const prev = bestSoFar[row.exercise] ?? 0;
      if (row.bestOneRM > prev) {
        bestSoFar[row.exercise] = row.bestOneRM;
        prData.push(row);
      }
    }
    lineRows = prData;
    lastBest = bestSoFar;
  }

  // Pivot
  const dates = [...new Set(lineRows.map((d) => d.date))].sort();
  const points: LinePoint[] = dates.map((date) => {
    const values: Record<string, number> = {};
    for (const exercise of selected) {
      const entry = lineRows.find(
        (d) => d.date === date && d.exercise === exercise,
      );
      if (entry) values[exercise] = Math.round(entry.bestOneRM);
    }
    return { date, values };
  });

  // Extend to today with each lift's last value (its last PR in PR mode)
  if (points.length > 0 && points[points.length - 1]!.date < today) {
    const values: Record<string, number> = {};
    for (const exercise of selected) {
      if (lastBest) {
        if (lastBest[exercise]) {
          values[exercise] = Math.round(lastBest[exercise]);
        }
        continue;
      }
      for (let i = points.length - 1; i >= 0; i--) {
        const v = points[i]!.values[exercise];
        if (v != null) {
          values[exercise] = v;
          break;
        }
      }
    }
    points.push({ date: today, values });
  }

  return { mode, points, keys: [...selected] };
}

function buildAggregate(
  rows: readonly ProgressionRow[],
  rangeMonths: number,
  cutoffStr: string,
  today: string,
  now: Date,
): { points: AggregatePoint[]; trendline: TrendlineResult | null } {
  // Build aggregate over ALL data so the running total is correct,
  // then slice output points to the time range
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const currentBest: Record<string, number> = {};
  const prDates: string[] = [];
  const allPoints: { date: string; total: number }[] = [];

  for (const row of sorted) {
    const prev = currentBest[row.exercise] ?? 0;
    if (row.bestOneRM > prev) {
      currentBest[row.exercise] = row.bestOneRM;
      const total = Object.values(currentBest).reduce((s, v) => s + v, 0);
      allPoints.push({ date: row.date, total: Math.round(total) });
      prDates.push(row.date);
    }
  }

  // Count PRs per month
  const prCountByMonth: Record<string, number> = {};
  for (const date of prDates) {
    const month = date.slice(0, 7); // YYYY-MM
    prCountByMonth[month] = (prCountByMonth[month] ?? 0) + 1;
  }

  // Filter to time range
  const inRange =
    rangeMonths > 0 ? allPoints.filter((p) => p.date >= cutoffStr) : allPoints;

  // Consolidate to one point per month: last total value + PR count
  const monthMap = new Map<string, AggregatePoint>();
  for (const p of inRange) {
    const month = p.date.slice(0, 7);
    monthMap.set(month, {
      date: `${month}-15`,
      total: p.total,
      prCount: prCountByMonth[month] ?? 0,
    });
  }
  const points = [...monthMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  // Add today's point if last entry isn't this month
  const thisMonth = today.slice(0, 7);
  if (
    points.length > 0 &&
    points[points.length - 1]!.date.slice(0, 7) !== thisMonth
  ) {
    points.push({
      date: today,
      total: points[points.length - 1]!.total,
      prCount: 0,
    });
  }

  // --- Trendline fitting on July 1st anchor points ---
  if (allPoints.length === 0) return { points, trendline: null };

  const firstDate = allPoints[0]!.date;
  const currentTotal = allPoints[allPoints.length - 1]!.total;
  const currentYear = now.getFullYear();

  // Extract July 1st anchor points
  const julyPoints: DatedPoint[] = [];
  const firstYear = parseInt(firstDate.slice(0, 4));

  for (let year = firstYear; year <= currentYear; year++) {
    const julyDate = `${year}-07-01`;
    // Only include if July 1st has passed (or is today)
    if (julyDate > today) continue;
    // Find last aggregate total on or before July 1st
    let lastTotal: number | null = null;
    for (const p of allPoints) {
      if (p.date <= julyDate) {
        lastTotal = p.total;
      } else {
        break;
      }
    }
    if (lastTotal != null) {
      julyPoints.push({
        date: julyDate,
        total: lastTotal,
        _ts: new Date(julyDate).getTime(),
      });
    }
  }

  // Fit curve to July 1st points
  if (julyPoints.length < 3) return { points, trendline: null };
  const xs = julyPoints.map((p) => daysBetween(firstDate, p.date));
  const ys = julyPoints.map((p) => p.total);
  const params = fitAsymptotic(xs, ys);
  if (!params) return { points, trendline: null };

  const curve = (date: string) =>
    Math.round(
      params.a - params.b * Math.exp(-params.c * daysBetween(firstDate, date)),
    );

  // Next July 1st
  const nextJulyYear = now.getMonth() >= 6 ? currentYear + 1 : currentYear;
  const nextJulyDate = `${nextJulyYear}-07-01`;
  const targetPoint = {
    date: nextJulyDate,
    total: curve(nextJulyDate),
    _ts: new Date(nextJulyDate).getTime(),
  };

  // Current rate (lbs/year): derivative is b*c*exp(-cx), multiply by 365
  const currentX = daysBetween(firstDate, today);
  const ratePerYear =
    params.b * params.c * Math.exp(-params.c * currentX) * 365;

  // Add trendTotal to existing monthly points
  for (const entry of points) entry.trendTotal = curve(entry.date);

  // Add single target point at next July 1st for trendline endpoint
  const lastDate = points[points.length - 1]?.date ?? today;
  if (nextJulyDate > lastDate) {
    points.push({
      date: nextJulyDate,
      prCount: 0,
      trendTotal: curve(nextJulyDate),
    });
  }

  return {
    points,
    trendline: {
      params,
      julyPoints,
      targetPoint,
      currentTotal,
      ratePerYear,
      firstDate,
    },
  };
}

/** The line over the Aggregate chart, in order. */
export function aggregateStats(
  trendline: TrendlineResult,
  locale?: string,
): { label: string; value: string }[] {
  return [
    {
      label: "Current",
      value: `${trendline.currentTotal.toLocaleString(locale)} lbs`,
    },
    {
      label: "Projected max",
      value: `${Math.round(trendline.params.a).toLocaleString(locale)} lbs`,
    },
    {
      label: "Progress",
      value: `${((trendline.currentTotal / trendline.params.a) * 100).toFixed(1)}%`,
    },
    { label: "Rate", value: `${Math.round(trendline.ratePerYear)} lbs/year` },
  ];
}

export function aggregateExplainer(selectedCount: number): string {
  return `To track overall progress, I've selected PRs across ${selectedCount} featured lift${selectedCount === 1 ? "" : "s"} spanning every muscle group, sum each lift's top 1RM equivalent, and fit an asymptotic curve to see where I'm converging!`;
}

/** Years whose Jan 1 gets a dashed line, from the year after the first
 * point through the year after the last. */
export function yearLineYears(dates: readonly string[]): number[] {
  if (dates.length === 0) return [];
  const sorted = [...dates].sort();
  const firstYear = parseInt(sorted[0]!.slice(0, 4));
  const lastYear = parseInt(sorted[sorted.length - 1]!.slice(0, 4));
  const years: number[] = [];
  for (let y = firstYear + 1; y <= lastYear + 1; y++) years.push(y);
  return years;
}

export type PickerExercise = {
  displayName: string;
  name: string;
  category: string;
  bestOneRM: number;
};

/**
 * A base-name lift and its variations are never selected together, or the
 * aggregate would sum the same sets twice: adding the lift replaces its
 * variations, and the picker hides them while the lift is selected.
 */
export function toggleSelectedExercise(
  selected: readonly string[],
  name: string,
  exercises: readonly PickerExercise[],
): string[] {
  const isVariationOf = (lift: string, displayName: string) =>
    BASE_NAME_LIFTS.includes(lift) &&
    displayName !== lift &&
    exercises.some((e) => e.displayName === displayName && e.name === lift);
  return selected.includes(name)
    ? selected.filter((e) => e !== name)
    : [...selected.filter((e) => !isVariationOf(name, e)), name];
}

/** The Add picker's rows: unselected, matching the search, strongest
 * first as the server sorts them. */
export function addableExercises(
  exercises: readonly PickerExercise[],
  selected: readonly string[],
  search: string,
): PickerExercise[] {
  return exercises
    .filter((e) => !selected.includes(e.displayName))
    .filter(
      (e) => !(BASE_NAME_LIFTS.includes(e.name) && selected.includes(e.name)),
    )
    .filter((e) =>
      search ? e.displayName.toLowerCase().includes(search.toLowerCase()) : true,
    )
    .slice(0, ADD_PICKER_LIMIT);
}

/** A selected lift's category, for its color; "Other" when unknown. */
export function selectedCategory(
  exercise: string,
  exercises: readonly PickerExercise[],
): string {
  return exercises.find((e) => e.displayName === exercise)?.category ?? "Other";
}

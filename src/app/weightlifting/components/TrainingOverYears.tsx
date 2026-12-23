"use client";

import { useStableDay } from "../lib/renderTime";
import {
  DEFAULT_TRAINING_METRIC,
  DEFAULT_TRAINING_MODE,
  METRIC_LABELS,
  MODE_LABELS,
  PACIFIC_NOTE,
  TOD_RANGES,
  TRAINING_METRICS,
  TRAINING_MODES,
  TRAINING_STORAGE_PREFIX,
  type SummaryMetric,
  type TrainingBar,
  type TrainingMetric,
  type TrainingMode,
  type TrainingScope,
  buildTrainingStats,
  formatAxisTick,
  formatMetricValue,
  indexTrainingSplits,
  stepForwardLabel,
  stepTrainingScope,
  topSegmentKey,
  trainingAxisLabel,
  trainingChartData,
  trainingDeltaText,
  trainingLegend,
  trainingLegendValue,
  trainingPaceText,
  trainingScopeTitle,
  trainingStackColor,
  trainingStackKeys,
  trainingSummary,
  trainingTooltipRows,
  trainingTotalLabel,
} from "../lib/trainingHistory";
import { CACHED_QUERY_STALE_TIME } from "../lib/utils";
import {
  BarbellIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ClockIcon,
  HashIcon,
  SquaresFourIcon,
} from "@phosphor-icons/react/dist/ssr";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Bar, BarChart, Rectangle, XAxis, YAxis } from "recharts";

import { api } from "~/trpc/react";

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "~/components/ui/chart";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";

import { QueryErrorFallback } from "./QueryErrorFallback";

/**
 * The headline training-history section: one bar per year (or per month
 * when a year is stepped into), with volume bars stacked by muscle-group
 * category in the app's colors so the composition of training is visible,
 * not just its size. Grew out of the old header stats popover. The logic
 * lives in `lib/trainingHistory.ts`, which the iOS app is checked against.
 */

const chartConfig = {
  value: { label: "Value", color: "hsl(var(--foreground))" },
} satisfies ChartConfig;

const SUMMARY_ICONS: Record<SummaryMetric, typeof HashIcon> = {
  workouts: HashIcon,
  sets: SquaresFourIcon,
  volume: BarbellIcon,
  hours: ClockIcon,
};

function readStoredChoice<T extends string>(
  key: string,
  valid: readonly T[],
  fallback: T,
): T {
  try {
    const stored = window.localStorage.getItem(
      `${TRAINING_STORAGE_PREFIX}${key}`,
    );
    return valid.includes(stored as T) ? (stored as T) : fallback;
  } catch {
    return fallback; // storage denied (embedded context, blocked site data)
  }
}

function storeChoice(key: string, value: string) {
  try {
    window.localStorage.setItem(`${TRAINING_STORAGE_PREFIX}${key}`, value);
  } catch {
    // Storage unavailable (private mode) — persistence is best-effort
  }
}

const emptySubscribe = () => () => undefined;

/** A toggle choice that persists across visits. The server can't see what was
 * saved, so hydration starts from the fallback and then switches. */
function useStoredChoice<T extends string>(
  key: string,
  valid: readonly T[],
  fallback: T,
): [T, (choice: T) => void] {
  const [chosen, setChosen] = useState<T | null>(null);
  const stored = useSyncExternalStore(
    emptySubscribe,
    () => readStoredChoice(key, valid, fallback),
    () => fallback,
  );
  const choose = (choice: T) => {
    setChosen(choice);
    storeChoice(key, choice);
  };
  return [chosen ?? stored, choose];
}

type ChartPoint = TrainingBar & Record<string, unknown>;

function StackTooltip({
  active,
  payload,
  metric,
  mode,
}: {
  active?: boolean;
  payload?: { payload: ChartPoint }[];
  metric: TrainingMetric;
  mode: TrainingMode;
}) {
  if (!active || !payload?.length) return null;
  const data = payload[0]!.payload;
  const rows = trainingTooltipRows(data, metric);

  return (
    <div className="min-w-36 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
      <p className="mb-1 font-semibold text-neutral-700 dark:text-neutral-200">
        {data.label}
      </p>
      {rows.map((row) => (
        <div key={row.key} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: trainingStackColor(metric, row.key) }}
            />
            {row.key}
            {metric === "workouts" && TOD_RANGES[row.key] && (
              <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
                {TOD_RANGES[row.key]}
              </span>
            )}
          </span>
          <span className="tabular-nums text-neutral-700 dark:text-neutral-200">
            {formatMetricValue(metric, mode, row.value)}
          </span>
        </div>
      ))}
      <div
        className={`flex items-center justify-between gap-4 ${
          rows.length > 0
            ? "mt-1 border-t border-neutral-100 pt-1 dark:border-neutral-700/60"
            : ""
        }`}
      >
        <span className="text-neutral-500 dark:text-neutral-400">
          {trainingTotalLabel(metric, mode)}
        </span>
        <span className="font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">
          {formatMetricValue(metric, mode, data.value)}
        </span>
      </div>
      {data.projected > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-neutral-400 dark:text-neutral-500">
            Projected
          </span>
          <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
            {formatMetricValue(metric, mode, data.value + data.projected)}
          </span>
        </div>
      )}
    </div>
  );
}

export function TrainingOverYears() {
  const [scope, setScope] = useState<TrainingScope>("all");
  // Legend chip under the pointer: its segments light up in the chart and
  // the chip shows that slice's number for the current scope
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [metric, updateMetric] = useStoredChoice<TrainingMetric>(
    "metric",
    TRAINING_METRICS,
    DEFAULT_TRAINING_METRIC,
  );
  const [mode, updateMode] = useStoredChoice<TrainingMode>(
    "mode",
    TRAINING_MODES,
    DEFAULT_TRAINING_MODE,
  );

  const now = useStableDay();
  const analyticsQuery = api.weightlifting.getTrainingAnalytics.useQuery(
    undefined,
    { staleTime: CACHED_QUERY_STALE_TIME },
  );
  const categoryQuery = api.weightlifting.getCategoryVolume.useQuery(
    undefined,
    { staleTime: CACHED_QUERY_STALE_TIME },
  );
  const splitsQuery = api.weightlifting.getTrainingSplits.useQuery(undefined, {
    staleTime: CACHED_QUERY_STALE_TIME,
  });
  const analytics = analyticsQuery.data;
  const categoryVolume = categoryQuery.data;
  const splits = splitsQuery.data;
  const isError =
    analyticsQuery.isError || categoryQuery.isError || splitsQuery.isError;
  // The stacks come from the split queries; rendering before they settle
  // would show empty bars as if the data were zero
  const isSettling =
    !analytics || categoryQuery.isPending || splitsQuery.isPending;

  const indexes = useMemo(
    () => indexTrainingSplits(categoryVolume ?? [], splits),
    [categoryVolume, splits],
  );

  const stats = useMemo(
    () => (analytics ? buildTrainingStats(analytics, scope, now) : null),
    [analytics, scope, now],
  );

  const activeKeys = trainingStackKeys(metric, indexes.categories);
  const colorFor = (key: string) => trainingStackColor(metric, key);

  const chartData: ChartPoint[] = useMemo(
    () =>
      stats
        ? trainingChartData(stats, indexes, metric, mode).map((bar) => ({
            ...bar,
            ...Object.fromEntries(bar.segments.map((s) => [s.key, s.value])),
          }))
        : [],
    [stats, indexes, metric, mode],
  );

  const legend = useMemo(
    () => (stats ? trainingLegend(stats, indexes, metric) : null),
    [stats, indexes, metric],
  );

  if (isError) {
    return (
      <QueryErrorFallback
        label="training history"
        onRetry={() => {
          void analyticsQuery.refetch();
          void categoryQuery.refetch();
          void splitsQuery.refetch();
        }}
      />
    );
  }

  if (!stats || isSettling) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }

  const backScope = stepTrainingScope(stats.years, scope, "back");
  const forwardScope = stepTrainingScope(stats.years, scope, "forward");
  const summary = trainingSummary(
    stats,
    scope,
    mode,
    analytics?.weekly[0]?.period ?? null,
    now,
  );
  const deltaText = trainingDeltaText(stats);
  const paceText = trainingPaceText(stats);

  const stepperButtonClass =
    "flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 disabled:pointer-events-none disabled:opacity-30 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={stepperButtonClass}
            onClick={() => backScope && setScope(backScope)}
            disabled={!backScope}
            aria-label="Previous year"
          >
            <CaretLeftIcon className="size-3.5" weight="bold" />
          </button>
          <span className="min-w-24 text-center font-rounded text-lg font-semibold text-neutral-800 dark:text-neutral-100">
            {trainingScopeTitle(scope)}
          </span>
          <button
            type="button"
            className={stepperButtonClass}
            onClick={() => forwardScope && setScope(forwardScope)}
            disabled={!forwardScope}
            aria-label={stepForwardLabel(stats.years, scope)}
          >
            <CaretRightIcon className="size-3.5" weight="bold" />
          </button>
        </div>
        {stats.delta && deltaText && (
          <button
            type="button"
            onClick={() => setScope(stats.delta!.prevYear)}
            className={`rounded px-1.5 py-0.5 text-xs font-medium transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700/60 ${
              stats.delta.pct >= 0
                ? "text-green-600 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }`}
            aria-label={`View ${stats.delta.prevYear}`}
          >
            {deltaText}
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
        {summary.map((item) => {
          const Icon = SUMMARY_ICONS[item.metric];
          return (
            <div
              key={item.metric}
              className="flex min-w-0 flex-col items-center gap-1 text-center"
            >
              <dt className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                <Icon className="size-4" weight="bold" aria-hidden="true" />
                {item.label}
              </dt>
              <dd className="font-rounded text-2xl font-bold tabular-nums text-neutral-800 dark:text-neutral-100 md:text-3xl">
                {item.value}
                {item.unit && (
                  <span className="ml-1 text-sm font-medium">{item.unit}</span>
                )}
              </dd>
              {item.subline && (
                <dd className="text-xs text-neutral-400 dark:text-neutral-500">
                  {item.subline}
                </dd>
              )}
            </div>
          );
        })}
      </dl>

      {paceText && (
        <p className="-mt-2 text-center text-xs text-neutral-500 dark:text-neutral-400">
          {paceText}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {TRAINING_MODES.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => updateMode(m)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === m
                  ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
                  : "text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-700/60"
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {TRAINING_METRICS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => updateMetric(m)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                metric === m
                  ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
                  : "text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-700/60"
              }`}
            >
              {METRIC_LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
        <BarChart
          data={chartData}
          margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
          barCategoryGap="18%"
        >
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            interval={0}
            tick={{ fontSize: 11 }}
            tickFormatter={(v: string) => trainingAxisLabel(scope, v)}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 10 }}
            tickCount={4}
            allowDecimals={false}
            width={38}
            tickFormatter={formatAxisTick}
          />
          <ChartTooltip
            cursor={{ fill: "hsl(var(--foreground))", fillOpacity: 0.05 }}
            content={<StackTooltip metric={metric} mode={mode} />}
          />
          {activeKeys.map((key) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="a"
              fill={colorFor(key)}
              fillOpacity={hoveredKey && hoveredKey !== key ? 0.25 : 1}
              isAnimationActive={false}
              shape={(props: unknown) => {
                const shapeProps = props as React.ComponentProps<
                  typeof Rectangle
                > & { payload?: ChartPoint };
                const isTop =
                  shapeProps.payload && topSegmentKey(shapeProps.payload) === key;
                return (
                  <Rectangle
                    {...shapeProps}
                    radius={isTop ? [3, 3, 0, 0] : 0}
                  />
                );
              }}
            />
          ))}
          {/* Projected remainder for in-progress periods — dashed ghost segment */}
          <Bar
            dataKey="projected"
            stackId="a"
            fill="hsl(var(--foreground))"
            fillOpacity={0.12}
            stroke="hsl(var(--foreground))"
            strokeOpacity={0.35}
            strokeDasharray="3 2"
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>

      {legend && legend.keys.length > 0 && (
        <TooltipProvider delayDuration={200}>
          <div className="-mt-1 flex flex-wrap justify-center gap-x-1 gap-y-0.5">
            {legend.keys.map((cat) => {
              const isHovered = hoveredKey === cat;
              const range = metric === "workouts" ? TOD_RANGES[cat] : undefined;
              const chip = (
                <button
                  key={cat}
                  type="button"
                  onMouseEnter={() => setHoveredKey(cat)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => setHoveredKey(cat)}
                  onBlur={() => setHoveredKey(null)}
                  className={`flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] transition-colors ${
                    isHovered
                      ? "bg-neutral-100 text-neutral-700 dark:bg-neutral-700/60 dark:text-neutral-200"
                      : "text-neutral-500 dark:text-neutral-400"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: colorFor(cat) }}
                  />
                  {cat}
                  {isHovered && (
                    <span className="font-medium tabular-nums">
                      {trainingLegendValue(
                        stats,
                        legend.totals.get(cat) ?? 0,
                        metric,
                        mode,
                      )}
                    </span>
                  )}
                </button>
              );
              if (!range) return chip;
              return (
                <Tooltip key={cat}>
                  <TooltipTrigger asChild>{chip}</TooltipTrigger>
                  <TooltipContent side="top" className="font-sans">
                    {range}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </TooltipProvider>
      )}
      {metric === "workouts" && (
        <p className="-mt-2 text-center text-[11px] text-neutral-400 dark:text-neutral-500">
          {PACIFIC_NOTE}
        </p>
      )}
    </div>
  );
}

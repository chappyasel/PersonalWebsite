"use client";

import { formatSingleReadDate } from "../lib/format";
import {
  DEFAULT_READING_METRIC,
  DEFAULT_READING_MODE,
  METRIC_LABELS,
  MODE_LABELS,
  MODE_SUFFIX,
  READING_HEADLINES,
  READING_METRICS,
  READING_MODES,
  type ReadingMetric,
  type ReadingMode,
  type ReadingStatsScope,
  buildReadingStats,
  formatAxisTick,
  formatMetricValue,
  readingAxisLabel,
  readingChartData,
  readingDayOpacity,
  readingDeltaText,
  readingHeadline,
  readingPaceParts,
  readingScopeTitle,
  stepReadingScope,
} from "../lib/readingStats";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Bar, BarChart, Rectangle, XAxis, YAxis } from "recharts";

import { api } from "~/trpc/react";

import { BookMetadataSeparator } from "~/components/books/BookMetadataSeparator";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "~/components/ui/chart";
import { LoadFailed } from "~/components/ui/load-failed";
import { Skeleton } from "~/components/ui/skeleton";
import { YearHeatmap } from "~/components/ui/year-heatmap";

const chartConfig = {
  value: {
    label: "Value",
    color: "hsl(var(--foreground))",
  },
} satisfies ChartConfig;

type Scope = ReadingStatsScope;
type Metric = ReadingMetric;
type Mode = ReadingMode;

/** Toggle choices persist across popover opens (and reloads) */
function readStoredChoice<T extends string>(
  key: string,
  valid: readonly T[],
  fallback: T,
): T {
  if (typeof window === "undefined") return fallback;
  const stored = window.localStorage.getItem(`books-stats-${key}`);
  return valid.includes(stored as T) ? (stored as T) : fallback;
}

function storeChoice(key: string, value: string) {
  try {
    window.localStorage.setItem(`books-stats-${key}`, value);
  } catch {
    // Storage unavailable (private mode) — persistence is best-effort
  }
}

/** Daily reading heatmap for one year — data + ramp stay books-specific */
function ReadingHeatmap({ year }: { year: string }) {
  const {
    data: daily,
    isError,
    isFetching,
    refetch,
  } = api.books.getDailyReading.useQuery(
    { year: Number(year) },
    { staleTime: 5 * 60 * 1000 },
  );

  // An empty grid would read as a year without reading.
  if (isError) {
    return (
      <LoadFailed
        message="Daily reading failed to load."
        retrying={isFetching}
        onRetry={() => void refetch()}
        className="py-2"
      />
    );
  }

  return (
    <YearHeatmap
      year={year}
      days={daily}
      getOpacity={(entry) => readingDayOpacity(entry.wallClockHours)}
      renderTooltip={(date, entry) => (
        <p>
          {/* Noon anchor keeps the UTC day from shifting in local time */}
          {formatSingleReadDate(`${date}T12:00:00`)}
          {entry &&
            entry.wallClockHours > 0 &&
            `: ${entry.wallClockHours.toFixed(1)}h${
              entry.finishes > 0
                ? ` · finished ${entry.finishes} book${entry.finishes > 1 ? "s" : ""}`
                : ""
            }`}
        </p>
      )}
    />
  );
}

export function ReadingStatsContent({ initialScope }: { initialScope: Scope }) {
  const [scope, setScope] = useState<Scope>(initialScope);
  const [metric, setMetric] = useState<Metric>(() =>
    readStoredChoice("metric", READING_METRICS, DEFAULT_READING_METRIC),
  );
  const [mode, setMode] = useState<Mode>(() =>
    readStoredChoice("mode", READING_MODES, DEFAULT_READING_MODE),
  );

  const updateMetric = (m: Metric) => {
    setMetric(m);
    storeChoice("metric", m);
  };
  const updateMode = (m: Mode) => {
    setMode(m);
    storeChoice("mode", m);
  };

  const {
    data: analytics,
    isError: analyticsFailed,
    isFetching: analyticsFetching,
    refetch: refetchAnalytics,
  } = api.books.getReadingAnalytics.useQuery(undefined, {
    staleTime: 5 * 60 * 1000,
  });

  const stats = useMemo(
    () => (analytics ? buildReadingStats(analytics, scope) : null),
    [analytics, scope],
  );

  const chartData = useMemo(
    () => (stats ? readingChartData(stats, metric, mode) : []),
    [stats, metric, mode],
  );

  if (!stats && analyticsFailed) {
    return (
      <LoadFailed
        message="Reading stats failed to load."
        retrying={analyticsFetching}
        onRetry={() => void refetchAnalytics()}
        className="py-6"
      />
    );
  }

  if (!stats) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  // Year stepping: oldest year ‹ … › newest year › All Time. "All" sits one
  // step to the right of the newest year rather than being its own control.
  const yearIndex = scope === "all" ? -1 : stats.years.indexOf(scope);
  const previousScope = stepReadingScope(stats.years, scope, "back");
  const nextScope = stepReadingScope(stats.years, scope, "forward");

  const stepBack = () => {
    if (previousScope) setScope(previousScope);
  };
  const stepForward = () => {
    if (nextScope) setScope(nextScope);
  };

  const pace = readingPaceParts(stats);

  const stepperButtonClass =
    "flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={stepperButtonClass}
            onClick={stepBack}
            disabled={!previousScope}
            aria-label="Previous year"
          >
            <CaretLeftIcon className="size-3" weight="bold" />
          </button>
          <span className="min-w-14 text-center text-sm font-semibold text-foreground">
            {readingScopeTitle(scope)}
          </span>
          <button
            type="button"
            className={stepperButtonClass}
            onClick={stepForward}
            disabled={!nextScope}
            aria-label={
              yearIndex === stats.years.length - 1 ? "All time" : "Next year"
            }
          >
            <CaretRightIcon className="size-3" weight="bold" />
          </button>
        </div>
        {stats.delta && (
          <button
            type="button"
            onClick={() => setScope(stats.delta!.prevYear)}
            className={`rounded px-1 text-xs font-medium transition-colors hover:bg-muted ${
              stats.delta.pct >= 0
                ? "text-green-600 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }`}
            aria-label={`View ${stats.delta.prevYear}`}
          >
            {readingDeltaText(stats)}
          </button>
        )}
      </div>

      <div className="flex justify-around gap-2">
        {READING_HEADLINES.map((m) => {
          const headline = readingHeadline(stats, m, mode);
          return (
            <div key={m} className="flex flex-col items-center gap-0.5">
              <span className="text-xl font-semibold text-foreground">
                {headline.value}
              </span>
              <span className="text-xs text-muted-foreground">
                {headline.label}
              </span>
            </div>
          );
        })}
      </div>

      {pace && (
        <p className="-mt-1 text-center text-xs text-muted-foreground">
          {pace[0]}
          <BookMetadataSeparator />
          {pace[1]}
        </p>
      )}

      <div className="flex items-center justify-between">
        <div className="flex gap-1">
          {READING_MODES.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => updateMode(m)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                mode === m
                  ? "bg-foreground/90 text-background"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {READING_METRICS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => updateMetric(m)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                metric === m
                  ? "bg-foreground/90 text-background"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {METRIC_LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      <ChartContainer config={chartConfig} className="aspect-auto h-24 w-full">
        <BarChart
          data={chartData}
          margin={{ top: 2, right: 0, bottom: 0, left: 0 }}
          barCategoryGap="20%"
        >
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            interval={0}
            tick={{ fontSize: 9 }}
            tickFormatter={(v: string) => readingAxisLabel(scope, v)}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 9 }}
            tickCount={3}
            allowDecimals={false}
            width={30}
            tickFormatter={formatAxisTick}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                hideIndicator
                formatter={(value, name, item) => {
                  if (name === "projected") {
                    if (!value) return null;
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    const actual = (item?.payload?.value ?? 0) as number;
                    return (
                      <div className="flex flex-1 justify-between gap-3 leading-none">
                        <span className="text-muted-foreground">Projected</span>
                        <span className="font-mono font-bold tabular-nums text-foreground">
                          {formatMetricValue(
                            metric,
                            mode,
                            actual + (value as number),
                          )}
                        </span>
                      </div>
                    );
                  }
                  return (
                    <div className="flex flex-1 justify-between gap-3 leading-none">
                      <span className="text-muted-foreground">
                        {METRIC_LABELS[metric]}
                        {MODE_SUFFIX[mode]}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-foreground">
                        {formatMetricValue(metric, mode, value as number)}
                      </span>
                    </div>
                  );
                }}
              />
            }
          />
          <Bar
            dataKey="value"
            stackId="a"
            fill="hsl(var(--foreground))"
            fillOpacity={0.85}
            isAnimationActive={false}
            // Square top corners when a projected segment stacks above, so
            // the solid bar meets the ghost flush
            shape={(props: unknown) => {
              const shapeProps = props as React.ComponentProps<
                typeof Rectangle
              > & { payload?: { projected?: number } };
              return (
                <Rectangle
                  {...shapeProps}
                  radius={shapeProps.payload?.projected ? 0 : [3, 3, 0, 0]}
                />
              );
            }}
          />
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

      {scope !== "all" && <ReadingHeatmap year={scope} />}
    </div>
  );
}

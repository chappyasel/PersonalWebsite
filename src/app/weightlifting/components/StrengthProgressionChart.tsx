"use client";

import { useMediaQuery } from "../hooks/useMediaQuery";
import { useStableDay } from "../lib/renderTime";
import { wlSearchParams } from "../lib/searchParams";
import {
  CHART_MODES,
  PROGRESSION_LABELS,
  TIME_RANGES,
  addableExercises,
  aggregateExplainer,
  aggregateStats,
  buildProgressionSeries,
  defaultChartMode,
  exerciseCountLabel,
  formatProgressionDate,
  formatProgressionDateFull,
  selectedCategory,
  shortenName,
  toggleSelectedExercise,
  yearLineYears,
} from "../lib/strengthProgression";
import { CACHED_QUERY_STALE_TIME, categoryColor } from "../lib/utils";
import { CaretDownIcon, PlusIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryStates } from "nuqs";
import { useMemo, useRef, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import { api } from "~/trpc/react";

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "~/components/ui/chart";
import { Skeleton } from "~/components/ui/skeleton";
import { tooltipSurfaceClassName } from "~/components/ui/tooltip";

import { QueryErrorFallback } from "./QueryErrorFallback";

function AggregateTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: Record<string, unknown> }[];
}) {
  if (!active || !payload?.length) return null;
  const data = payload[0]!.payload;
  const date = data.date as string;
  const total = data.total as number | undefined;
  const prCount = data.prCount as number | undefined;

  return (
    <div className={tooltipSurfaceClassName}>
      <p className="mb-1 font-medium text-neutral-700 dark:text-neutral-200">
        {formatProgressionDateFull(date)}
      </p>
      {total != null && (
        <p className="text-neutral-600 dark:text-neutral-300">
          {PROGRESSION_LABELS.total}:{" "}
          <span className="font-medium">{total.toLocaleString()} lbs</span>
        </p>
      )}
      {prCount != null && prCount > 0 && (
        <p className="text-neutral-500 dark:text-neutral-400">
          {PROGRESSION_LABELS.prCount}: <span className="font-medium">{prCount}</span>
        </p>
      )}
    </div>
  );
}

interface StrengthProgressionChartProps {
  selectedExercises: string[];
  setSelectedExercises: React.Dispatch<React.SetStateAction<string[]>>;
}

export function StrengthProgressionChart({
  selectedExercises,
  setSelectedExercises,
}: StrengthProgressionChartProps) {
  // mode: null = device auto; range: months, 0 = all
  const [{ mode: urlMode, range: timeRange }, setChartParams] = useQueryStates({
    mode: wlSearchParams.mode,
    range: wlSearchParams.range,
  });
  // undefined on the server / first client render → desktop defaults,
  // then reactive to viewport changes
  const isMobile = useMediaQuery("(max-width: 767px)");
  const chartMode = urlMode ?? defaultChartMode(isMobile ?? false);
  const [pillsOverride, setPillsOverride] = useState<boolean | null>(null);
  const pillsExpanded = pillsOverride ?? !(isMobile ?? false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [search, setSearch] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const {
    data: topExercises,
    isLoading: loadingExercises,
    isError: errorExercises,
    refetch: refetchExercises,
  } = api.weightlifting.getTopExercises.useQuery(
    { minSets: 10 },
    { staleTime: CACHED_QUERY_STALE_TIME },
  );

  const {
    data: progressionData,
    isLoading: loadingProgression,
    isError: errorProgression,
    refetch: refetchProgression,
  } = api.weightlifting.getStrengthProgression.useQuery(
    { exercises: selectedExercises },
    {
      enabled: selectedExercises.length > 0 && selectedExercises.length <= 20,
      staleTime: CACHED_QUERY_STALE_TIME,
    },
  );

  const now = useStableDay();
  const series = useMemo(
    () =>
      buildProgressionSeries(
        progressionData ?? [],
        selectedExercises,
        timeRange,
        chartMode,
        now,
      ),
    [progressionData, selectedExercises, timeRange, chartMode, now],
  );
  const trendline = series.mode === "aggregate" ? series.trendline : null;
  const dataKeys = series.mode === "aggregate" ? ["total"] : series.keys;
  const chartData: Record<string, unknown>[] =
    series.mode === "aggregate"
      ? series.points
      : series.points.map((p) => ({ date: p.date, ...p.values }));
  const chartConfig = useMemo<ChartConfig>(() => {
    if (series.mode === "aggregate") {
      return {
        total: {
          label: PROGRESSION_LABELS.total,
          theme: { light: "#3b82f6", dark: "#60a5fa" },
        },
        prCount: {
          label: PROGRESSION_LABELS.prCount,
          color: "hsl(var(--chart-2))",
        },
        trendTotal: {
          label: PROGRESSION_LABELS.trendline,
          theme: { light: "#ef4444", dark: "#f87171" },
        },
        target: {
          label: PROGRESSION_LABELS.target,
          theme: { light: "#22c55e", dark: "#4ade80" },
        },
      };
    }
    const config: ChartConfig = {};
    for (const exercise of series.keys) {
      config[exercise] = {
        label: shortenName(exercise),
        color: categoryColor(selectedCategory(exercise, topExercises ?? [])),
      };
    }
    return config;
  }, [series, topExercises]);

  const toggleExercise = (name: string) => {
    setSelectedExercises((prev) =>
      toggleSelectedExercise(prev, name, topExercises ?? []),
    );
  };

  const availableToAdd = useMemo(
    () => addableExercises(topExercises ?? [], selectedExercises, search),
    [topExercises, selectedExercises, search],
  );

  // Jan 1st vertical line timestamps
  const jan1Timestamps = useMemo(
    () =>
      yearLineYears(series.points.map((p) => p.date)).map((y) =>
        new Date(`${y}-01-01`).getTime(),
      ),
    [series],
  );

  const isLoading = loadingExercises || loadingProgression;

  if (errorExercises || errorProgression) {
    return (
      <QueryErrorFallback
        label="strength progression"
        onRetry={() => {
          if (errorExercises) void refetchExercises();
          if (errorProgression) void refetchProgression();
        }}
      />
    );
  }

  if (isLoading && selectedExercises.length > 0) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-[350px] w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Time range + mode toggle + exercise pills */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Time range pills */}
        <div className="flex gap-1 rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-700">
          {TIME_RANGES.map((range) => (
            <button
              key={range.label}
              onClick={() => void setChartParams({ range: range.months })}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                timeRange === range.months
                  ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              {range.label}
            </button>
          ))}
        </div>

        {/* Chart mode toggle */}
        <div className="flex gap-1 rounded-lg border border-neutral-200 p-0.5 dark:border-neutral-700">
          {CHART_MODES.map((mode) => (
            <button
              key={mode.value}
              onClick={() => void setChartParams({ mode: mode.value })}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                chartMode === mode.value
                  ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-neutral-200 dark:bg-neutral-700" />

        {/* Exercises toggle button (mobile) */}
        <button
          onClick={() => setPillsOverride(!pillsExpanded)}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 md:hidden"
        >
          {exerciseCountLabel(selectedExercises.length)}
          <CaretDownIcon
            className={`h-3 w-3 transition-transform ${pillsExpanded ? "rotate-180" : ""}`}
            weight="bold"
          />
        </button>

        {/* Exercise toggle pills - always visible on desktop */}
        <div className="hidden flex-wrap gap-1.5 md:flex">
          {selectedExercises.map((exercise) => {
            
            return (
              <button
                key={exercise}
                onClick={() => toggleExercise(exercise)}
                className="group flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:border-neutral-500"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: categoryColor(selectedCategory(exercise, topExercises ?? [])),
                  }}
                />
                {shortenName(exercise)}
                <XIcon className="h-3 w-3 text-neutral-400 transition-colors group-hover:text-neutral-600 dark:group-hover:text-neutral-200" />
              </button>
            );
          })}

          {/* Add exercise dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => {
                setDropdownOpen(!dropdownOpen);
                setSearch("");
              }}
              className="flex items-center gap-1 rounded-full border border-dashed border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-500 transition-colors hover:border-neutral-400 hover:text-neutral-700 dark:border-neutral-600 dark:text-neutral-400 dark:hover:border-neutral-500 dark:hover:text-neutral-200"
            >
              <PlusIcon className="h-3 w-3" weight="bold" />
              {PROGRESSION_LABELS.add}
            </button>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setDropdownOpen(false)}
                />
                <div className="absolute left-0 top-full z-20 mt-1 w-64 rounded-lg border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-800">
                  <div className="border-b border-neutral-100 p-2 dark:border-neutral-700">
                    <input
                      type="text"
                      placeholder={PROGRESSION_LABELS.searchPlaceholder}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="w-full rounded-md bg-neutral-50 px-2.5 py-1.5 text-xs text-neutral-800 placeholder:text-neutral-400 focus:outline-none dark:bg-neutral-900 dark:text-neutral-200 dark:placeholder:text-neutral-500"
                      autoFocus
                    />
                  </div>
                  <div className="max-h-48 overflow-y-auto p-1">
                    {availableToAdd.length === 0 ? (
                      <p className="px-2 py-3 text-center text-xs text-neutral-400">
                        {PROGRESSION_LABELS.noMatches}
                      </p>
                    ) : (
                      availableToAdd.map((exercise) => (
                        <button
                          key={exercise.displayName}
                          onClick={() => {
                            toggleExercise(exercise.displayName);
                            setDropdownOpen(false);
                            setSearch("");
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-neutral-700 transition-colors hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: categoryColor(exercise.category),
                            }}
                          />
                          <span className="truncate">
                            {exercise.displayName}
                          </span>
                          <span className="ml-auto shrink-0 text-neutral-400">
                            {Math.round(exercise.bestOneRM)} lbs
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Exercise toggle pills - mobile animated */}
      <AnimatePresence initial={false}>
        {pillsExpanded && (
          <motion.div
            className="flex flex-wrap gap-1.5 md:hidden"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            style={{ overflow: "hidden" }}
          >
            {selectedExercises.map((exercise) => {
              
              return (
                <button
                  key={exercise}
                  onClick={() => toggleExercise(exercise)}
                  className="group flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:border-neutral-500"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: categoryColor(selectedCategory(exercise, topExercises ?? [])),
                    }}
                  />
                  {shortenName(exercise)}
                  <XIcon className="h-3 w-3 text-neutral-400 transition-colors group-hover:text-neutral-600 dark:group-hover:text-neutral-200" />
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Aggregate stats bar */}
      {chartMode === "aggregate" && trendline && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
          {aggregateStats(trendline).map((stat) => (
            <span key={stat.label}>
              {stat.label}:{" "}
              <span className="font-medium text-neutral-700 dark:text-neutral-200">
                {stat.value}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Aggregate mode explainer */}
      {chartMode === "aggregate" && trendline && (
        <p className="text-xs leading-relaxed text-neutral-400 dark:text-neutral-500">
          {aggregateExplainer(selectedExercises.length)}
        </p>
      )}

      {/* Chart */}
      {selectedExercises.length === 0 ? (
        <div className="flex h-[350px] items-center justify-center rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700">
          <p className="text-sm text-neutral-400">
            {PROGRESSION_LABELS.emptySelection}
          </p>
        </div>
      ) : chartData.length === 0 ? (
        <div className="flex h-[350px] items-center justify-center rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700">
          <p className="text-sm text-neutral-400">
            {PROGRESSION_LABELS.noData}
          </p>
        </div>
      ) : (
        <ChartContainer
          config={chartConfig}
          className="aspect-auto h-[350px] w-full md:h-[350px]"
        >
          <ComposedChart
            data={chartData.map((d) => ({
              ...d,
              _ts: new Date(d.date as string).getTime(),
            }))}
            margin={{
              top: 5,
              right: chartMode === "aggregate" ? 40 : 10,
              left: 10,
              bottom: 5,
            }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={true}
              horizontal={true}
              className="stroke-neutral-300/60 dark:stroke-neutral-600/60"
            />
            {/* Jan 1st vertical lines */}
            {jan1Timestamps.map((ts) => (
              <ReferenceLine
                key={ts}
                yAxisId="left"
                x={ts}
                stroke="hsl(var(--muted-foreground) / 0.4)"
                strokeDasharray="4 4"
                strokeWidth={1}
                label={{
                  // Jan-1 timestamps are UTC midnight; local getFullYear
                  // would label them with the prior year west of UTC
                  value: new Date(ts).getUTCFullYear().toString(),
                  position: "top",
                  fill: "hsl(var(--muted-foreground) / 0.4)",
                  fontSize: 9,
                }}
              />
            ))}
            <XAxis
              dataKey="_ts"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickLine={false}
              axisLine={{
                className: "stroke-neutral-300 dark:stroke-neutral-600",
              }}
              tickMargin={8}
              tickFormatter={(value: number) =>
                formatProgressionDate(new Date(value).toISOString().slice(0, 10))
              }
              minTickGap={40}
              className="fill-neutral-500 text-[10px] dark:fill-neutral-400"
            />
            <YAxis
              yAxisId="left"
              tickLine={false}
              axisLine={{
                className: "stroke-neutral-300 dark:stroke-neutral-600",
              }}
              tickMargin={8}
              domain={["auto", "auto"]}
              tickFormatter={(value: number) => `${value}`}
              className="fill-neutral-500 text-[10px] dark:fill-neutral-400"
              label={{
                value:
                  chartMode === "aggregate"
                    ? PROGRESSION_LABELS.aggregateAxis
                    : PROGRESSION_LABELS.axis,
                angle: -90,
                position: "insideLeft",
                offset: 0,
                className: "text-[10px] fill-neutral-400 dark:fill-neutral-500",
              }}
            />
            {chartMode === "aggregate" && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickLine={false}
                axisLine={{
                  className: "stroke-neutral-300 dark:stroke-neutral-600",
                }}
                tickMargin={8}
                allowDecimals={false}
                className="fill-neutral-500 text-[10px] dark:fill-neutral-400"
                label={{
                  value: PROGRESSION_LABELS.prAxis,
                  angle: 90,
                  position: "insideRight",
                  offset: 0,
                  className:
                    "text-[10px] fill-neutral-400 dark:fill-neutral-500",
                }}
              />
            )}
            <ChartTooltip
              content={
                chartMode === "aggregate" ? (
                  <AggregateTooltip />
                ) : (
                  <ChartTooltipContent
                    labelFormatter={(_label, payload) => {
                      const item = (payload as Record<string, unknown>[])?.[0]
                        ?.payload as Record<string, unknown> | undefined;
                      return formatProgressionDateFull((item?.date as string) ?? "");
                    }}
                  />
                )
              }
            />
            {chartMode === "aggregate" && (
              <Bar
                yAxisId="right"
                dataKey="prCount"
                name={PROGRESSION_LABELS.prCount}
                fill="hsl(var(--chart-2))"
                opacity={0.25}
                activeBar={{ opacity: 0.6 }}
                barSize={20}
              />
            )}
            {/* Trendline (dashed red) */}
            {chartMode === "aggregate" && trendline && (
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="trendTotal"
                name={PROGRESSION_LABELS.trendline}
                stroke="var(--color-trendTotal)"
                strokeWidth={2}
                strokeDasharray="6 3"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            )}
            {/* Asymptote line (green dashed) */}
            {chartMode === "aggregate" && trendline && (
              <ReferenceLine
                yAxisId="left"
                y={Math.round(trendline.params.a)}
                stroke="var(--color-target)"
                strokeDasharray="6 3"
                strokeWidth={1.5}
                label={{
                  value: `${Math.round(trendline.params.a).toLocaleString()} lbs`,
                  position: "right",
                  fill: "var(--color-target)",
                  fontSize: 10,
                }}
              />
            )}
            {/* July 1st anchor points (red stars) */}
            {chartMode === "aggregate" &&
              trendline?.julyPoints.map((jp) => (
                <ReferenceDot
                  key={jp.date}
                  yAxisId="left"
                  x={jp._ts}
                  y={jp.total}
                  r={5}
                  fill="var(--color-trendTotal)"
                  stroke="var(--color-trendTotal)"
                  label={{
                    value: jp.total.toLocaleString(),
                    position: "top",
                    fill: "var(--color-trendTotal)",
                    fontSize: 9,
                    offset: 8,
                  }}
                />
              ))}
            {/* Next July 1st target (green star) */}
            {chartMode === "aggregate" && trendline?.targetPoint && (
              <ReferenceDot
                yAxisId="left"
                x={trendline.targetPoint._ts}
                y={trendline.targetPoint.total}
                r={6}
                fill="var(--color-target)"
                stroke="var(--color-target)"
                label={{
                  value: `${trendline.targetPoint.total.toLocaleString()} lbs`,
                  position: "top",
                  fill: "var(--color-target)",
                  fontSize: 10,
                  offset: 10,
                }}
              />
            )}
            {dataKeys.map((key) => (
              <Line
                key={key}
                yAxisId="left"
                type="monotone"
                dataKey={key}
                name={key}
                stroke={chartConfig[key]?.color ?? `var(--color-${key})`}
                strokeWidth={2}
                dot={false}
                connectNulls
              />
            ))}
          </ComposedChart>
        </ChartContainer>
      )}
    </div>
  );
}

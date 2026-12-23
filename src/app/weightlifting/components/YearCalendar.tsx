"use client";

import { useWlPath } from "../lib/paths";
import { useToday } from "../lib/renderTime";
import {
  cachedQueryStaleTime,
  QUERY_STALE_TIME,
  categoryColor,
} from "../lib/utils";
import {
  CALENDAR_DAY_HEADERS,
  CALENDAR_MONTH_NAMES,
  calendarYearBounds,
  dayBreakdown,
  dayLabel,
  monthCells,
} from "../lib/yearCalendar";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { parseAsInteger, useQueryState } from "nuqs";

import { recordModalOrigin } from "~/lib/originFlight";

import { openSheetRoute } from "~/components/modal-sheet/sheetRoute";
import { api } from "~/trpc/react";

import { Skeleton } from "~/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";

import { QueryErrorFallback } from "./QueryErrorFallback";

function DayCell({
  day,
  dateStr,
  categories,
  isToday,
  isCurrentMonth,
  onDayClick,
}: {
  day: number;
  dateStr: string;
  categories: Record<string, number> | undefined;
  isToday: boolean;
  isCurrentMonth: boolean;
  onDayClick: (dateStr: string, rect: DOMRect) => void;
}) {
  const router = useRouter();
  const wlPath = useWlPath();
  const utils = api.useUtils();
  const hasWorkout = categories && Object.keys(categories).length > 0;

  const handleMouseEnter = () => {
    if (!hasWorkout || !dateStr) return;
    void utils.weightlifting.getWorkoutPreview.prefetch(
      { date: dateStr },
      { staleTime: QUERY_STALE_TIME },
    );
    router.prefetch(wlPath(`/workout/${dateStr}`));
  };
  const sorted = dayBreakdown(categories);
  const total = sorted.reduce((sum, { count }) => sum + count, 0);
  const ariaLabel = hasWorkout ? (dayLabel(dateStr, categories) ?? undefined) : undefined;

  const cell = (
    <div
      role={hasWorkout ? "button" : undefined}
      tabIndex={hasWorkout ? 0 : undefined}
      aria-label={ariaLabel}
      className={`flex h-8 flex-col items-center justify-center ${
        !isCurrentMonth ? "opacity-0" : ""
      } ${hasWorkout ? "cursor-pointer rounded-md transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 dark:hover:bg-neutral-700 dark:focus-visible:ring-neutral-500" : ""}`}
      onClick={
        hasWorkout
          ? (e) => onDayClick(dateStr, e.currentTarget.getBoundingClientRect())
          : undefined
      }
      onKeyDown={
        hasWorkout
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onDayClick(dateStr, e.currentTarget.getBoundingClientRect());
              }
            }
          : undefined
      }
      onFocus={handleMouseEnter}
      onMouseEnter={handleMouseEnter}
    >
      <span
        className={`text-[10px] tabular-nums leading-tight ${
          hasWorkout
            ? "font-semibold text-neutral-800 dark:text-neutral-100"
            : "text-neutral-400 dark:text-neutral-500"
        } ${isToday ? "rounded-full bg-neutral-800 px-1 text-white dark:bg-neutral-200 dark:text-neutral-900" : ""}`}
      >
        {day}
      </span>
      {hasWorkout && total > 0 ? (
        <div className="mt-0.5 flex h-1.5 w-2/3 overflow-hidden rounded-full">
          {sorted.map(({ category: cat, count }) => (
            <div
              key={cat}
              style={{
                width: `${(count / total) * 100}%`,
                backgroundColor: categoryColor(cat),
              }}
            />
          ))}
        </div>
      ) : (
        <div className="mt-0.5 h-1.5" />
      )}
    </div>
  );

  if (!hasWorkout) return cell;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{cell}</TooltipTrigger>
      <TooltipContent sideOffset={6}>
        <p className="mb-1 font-medium">{ariaLabel?.split(":")[0]}</p>
        {sorted.map(({ category, count }) => (
          <p key={category} className="text-muted-foreground">
            {category}: <span className="text-foreground">{count}</span>
          </p>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

function MonthMiniCalendar({
  year,
  month,
  today,
  dayMap,
  onDayClick,
}: {
  year: number;
  month: number;
  /** YYYY-MM-DD */
  today: string;
  dayMap: Record<string, Record<string, number>>;
  onDayClick: (dateStr: string, rect: DOMRect) => void;
}) {
  const cells = monthCells(year, month);

  return (
    <div>
      <p className="mb-1.5 text-center text-xs font-medium text-neutral-600 dark:text-neutral-300">
        {CALENDAR_MONTH_NAMES[month]}
      </p>
      <div className="grid grid-cols-7 gap-x-0.5">
        {CALENDAR_DAY_HEADERS.map((d) => (
          <span
            key={d}
            className="text-center text-[9px] text-neutral-400 dark:text-neutral-500"
          >
            {d[0]}
          </span>
        ))}
        {cells.map((cell, i) => {
          const dateStr = cell.date;
          return (
            <DayCell
              key={i}
              day={cell.day}
              dateStr={dateStr}
              categories={dateStr ? dayMap[dateStr] : undefined}
              isToday={dateStr === today}
              isCurrentMonth={cell.day > 0}
              onDayClick={onDayClick}
            />
          );
        })}
      </div>
    </div>
  );
}

export function YearCalendar() {
  const router = useRouter();
  const wlPath = useWlPath();
  const { data: stats } = api.weightlifting.getStats.useQuery(undefined, {
    staleTime: cachedQueryStaleTime,
  });
  const today = useToday();
  const currentYear = Number(today.slice(0, 4));
  // No default in the parser: that would be the browser's year while the cached
  // HTML can still show the last one.
  const [yearParam, setYearParam] = useQueryState("year", parseAsInteger);
  const year = yearParam ?? currentYear;
  const goToYear = (next: number) =>
    void setYearParam(next === currentYear ? null : next);
  // A day opens the workout preview route — intercepted into a card sheet
  // over the calendar, popping from the clicked cell, or loaded as its own
  // page on a phone-sized viewport.
  const openDay = (dateStr: string, rect: DOMRect) => {
    recordModalOrigin(rect);
    openSheetRoute(wlPath(`/workout/${dateStr}`), router);
  };

  const {
    data: calendarData,
    isLoading,
    isError,
    refetch,
  } = api.weightlifting.getCalendarData.useQuery(
    { year },
    { staleTime: cachedQueryStaleTime },
  );

  const { min: minYear } = calendarYearBounds(stats?.earliestWorkout);

  const dayMap: Record<string, Record<string, number>> = {};
  if (calendarData) {
    for (const entry of calendarData) {
      dayMap[entry.date] = entry.categories;
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-center gap-3">
        <button
          onClick={() => goToYear(Math.max(minYear, year - 1))}
          disabled={year <= minYear}
          className="rounded-lg p-1.5 text-neutral-600 transition-colors hover:bg-neutral-100 disabled:opacity-30 dark:text-neutral-300 dark:hover:bg-neutral-700"
        >
          <CaretLeftIcon className="h-4 w-4" weight="bold" />
        </button>
        <span className="min-w-[3rem] text-center font-rounded text-lg font-semibold text-neutral-800 dark:text-neutral-100">
          {year}
        </span>
        <button
          onClick={() => goToYear(Math.min(currentYear, year + 1))}
          disabled={year >= currentYear}
          className="rounded-lg p-1.5 text-neutral-600 transition-colors hover:bg-neutral-100 disabled:opacity-30 dark:text-neutral-300 dark:hover:bg-neutral-700"
        >
          <CaretRightIcon className="h-4 w-4" weight="bold" />
        </button>
      </div>

      {isError ? (
        <QueryErrorFallback
          label="workout calendar"
          onRetry={() => void refetch()}
        />
      ) : isLoading ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-lg" />
          ))}
        </div>
      ) : (
        <TooltipProvider delayDuration={150} skipDelayDuration={100}>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {Array.from({ length: 12 }).map((_, month) => (
              <MonthMiniCalendar
                key={month}
                year={year}
                month={month}
                today={today}
                dayMap={dayMap}
                onDayClick={openDay}
              />
            ))}
          </div>
        </TooltipProvider>
      )}
    </div>
  );
}

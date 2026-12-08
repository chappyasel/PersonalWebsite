/**
 * All Workouts' logic (`YearCalendar.tsx`): twelve Monday-first month
 * grids, the year stepper's bounds, and each workout day's breakdown.
 * Pure, so the iOS app's native Lifts tab can be checked against the same
 * answers (`src/lib/weightlifting/parity`).
 */

export const CALENDAR_MONTH_NAMES = [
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

const MONTH_NAMES_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Monday first; the grid shows each one's initial. */
export const CALENDAR_DAY_HEADERS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
];

/** A month grid's cells: blanks (`day` 0) pad it to whole weeks. */
export function monthCells(
  year: number,
  month: number,
): { day: number; date: string }[] {
  const firstDay = new Date(Date.UTC(year, month, 1));
  const startOffset = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: { day: number; date: string }[] = [];
  for (let i = 0; i < startOffset; i++) cells.push({ day: 0, date: "" });
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      date: `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    });
  }
  while (cells.length % 7 !== 0) cells.push({ day: 0, date: "" });
  return cells;
}

/** The stepper's range: the first workout's year through this year. */
export function calendarYearBounds(
  earliestWorkout: string | null | undefined,
  now: Date = new Date(),
): { min: number; max: number } {
  const max = now.getFullYear();
  return {
    min: earliestWorkout ? new Date(earliestWorkout).getFullYear() : max,
    max,
  };
}

/** A workout day's categories, alphabetical as the bar stacks them. */
export function dayBreakdown(
  categories: Record<string, number> | undefined,
): { category: string; count: number }[] {
  if (!categories) return [];
  return Object.entries(categories)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, count]) => ({ category, count }));
}

/** "March 5: Chest 4, Triceps 2" — category names are the non-color cue. */
export function dayLabel(
  date: string,
  categories: Record<string, number> | undefined,
): string | null {
  const rows = dayBreakdown(categories);
  if (rows.length === 0) return null;
  return `${MONTH_NAMES_FULL[parseInt(date.slice(5, 7)) - 1]} ${parseInt(date.slice(8, 10))}: ${rows
    .map((r) => `${r.category} ${r.count}`)
    .join(", ")}`;
}

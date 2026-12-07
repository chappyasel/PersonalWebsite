export const HEATMAP_MONTH_LABELS = [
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

export type YearHeatmapGrid = {
  /** Column-major cells, seven per week, Monday first: an ISO date, or
   *  null for padding before 1 January, after 31 December, or in the future. */
  cells: (string | null)[];
  /** The column each month's first day falls in, for the label row. */
  monthCols: { label: string; col: number }[];
  weeks: number;
};

/** The day grid of a GitHub-style year heatmap (`YearHeatmap`). */
export function yearHeatmapGrid(
  year: string,
  nowMs: number = Date.now(),
): YearHeatmapGrid {
  const yearNum = Number(year);
  const yearStart = Date.UTC(yearNum, 0, 1);
  const daysInYear = Math.round(
    (Date.UTC(yearNum + 1, 0, 1) - yearStart) / MS_PER_DAY,
  );
  const startOffset = (new Date(yearStart).getUTCDay() + 6) % 7; // Monday = 0
  const totalCells = Math.ceil((startOffset + daysInYear) / 7) * 7;

  const cells = Array.from({ length: totalCells }, (_, i) => {
    const dayIndex = i - startOffset;
    if (dayIndex < 0 || dayIndex >= daysInYear) return null; // pad cell
    const dayMs = yearStart + dayIndex * MS_PER_DAY;
    if (dayMs > nowMs) return null; // future day
    return new Date(dayMs).toISOString().slice(0, 10);
  });

  const monthCols = HEATMAP_MONTH_LABELS.map((label, m) => {
    const firstDay = Math.round(
      (Date.UTC(yearNum, m, 1) - yearStart) / MS_PER_DAY,
    );
    return { label, col: Math.floor((startOffset + firstDay) / 7) };
  });

  return { cells, monthCols, weeks: totalCells / 7 };
}

"use client";

import { useMemo } from "react";

import { TooltipGrid } from "~/components/ui/tooltip-grid";
import { yearHeatmapGrid } from "~/components/ui/yearHeatmapGrid";

const CELL_GAP_PX = 2;

type YearHeatmapProps<D extends { date: string }> = {
  /** "YYYY" */
  year: string;
  /** Per-day entries keyed by ISO date; days without an entry render empty */
  days: readonly D[] | undefined;
  /** Foreground opacity for a day that has an entry */
  getOpacity: (entry: D) => number;
  renderTooltip: (date: string, entry: D | undefined) => React.ReactNode;
};

/** GitHub-style daily heatmap strip for one year (Monday rows) */
export function YearHeatmap<D extends { date: string }>({
  year,
  days,
  getOpacity,
  renderTooltip,
}: YearHeatmapProps<D>) {
  const grid = useMemo(() => {
    const { cells, monthCols, weeks } = yearHeatmapGrid(year);
    const dayMap = new Map(days?.map((d) => [d.date, d]) ?? []);
    return {
      cells: cells.map((date) =>
        date === null ? null : { date, entry: dayMap.get(date) },
      ),
      dayMap,
      monthCols,
      weeks,
    };
  }, [days, year]);

  return (
    <div>
      <div className="relative mb-0.5 h-3">
        {grid.monthCols.map(({ label, col }) => (
          <span
            key={label}
            className="absolute top-0 text-[8px] text-muted-foreground"
            style={{ left: `${(col / grid.weeks) * 100}%` }}
          >
            {label}
          </span>
        ))}
      </div>
      {/* Fluid cells: column tracks split the container width so the strip
          never overflows narrow popovers */}
      <TooltipGrid
        key={year}
        allowTapFirst
        delayDuration={150}
        skipDelayDuration={100}
        content={(date) => ({
          children: renderTooltip(date, grid.dayMap.get(date)),
        })}
        className="grid w-full grid-flow-col"
        style={{
          gridTemplateRows: "repeat(7, auto)",
          gridAutoColumns: "1fr",
          gap: CELL_GAP_PX,
        }}
      >
        {grid.cells.map((cell, i) =>
          cell === null ? (
            <div key={i} className="aspect-square w-full" />
          ) : (
            <div
              key={i}
              data-tooltip-cell={cell.date}
              className="aspect-square w-full rounded-[1px]"
              style={{
                backgroundColor: cell.entry
                  ? `hsl(var(--foreground) / ${getOpacity(cell.entry)})`
                  : "hsl(var(--foreground) / 0.07)",
              }}
            />
          ),
        )}
      </TooltipGrid>
    </div>
  );
}

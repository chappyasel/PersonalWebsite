"use client";

import * as React from "react";
import { flushSync } from "react-dom";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./tooltip";

/** Marks a cell of a `TooltipGrid`. The value is what `tooltip` receives. */
const CELL_ATTRIBUTE = "data-tooltip-cell";

const TRIGGER_EVENTS = {
  onPointerMove: "pointermove",
  onPointerLeave: "pointerleave",
  onPointerDown: "pointerdown",
  onPointerUp: "pointerup",
  onFocus: "focus",
  onBlur: "blur",
  onClick: "click",
} as const;

type TriggerProps = {
  [Handler in keyof typeof TRIGGER_EVENTS]?: (event: Event) => void;
} & { "aria-describedby"?: string; "data-state"?: string };

/**
 * Stands in for the trigger element, which the grid already rendered: hands
 * that element to Radix's ref and puts Radix's handlers and attributes on it.
 */
const CellTrigger = React.forwardRef<
  HTMLElement,
  TriggerProps & { cell: HTMLElement; focused: boolean }
>(function CellTrigger({ cell, focused, ...props }, ref) {
  const { "aria-describedby": describedBy, "data-state": state } = props;
  const latest = React.useRef<TriggerProps>(props);
  React.useImperativeHandle(ref, () => cell, [cell]);
  React.useLayoutEffect(() => {
    latest.current = props;
  });
  React.useLayoutEffect(() => {
    const listeners = Object.entries(TRIGGER_EVENTS).map(
      ([handler, type]) =>
        [
          type,
          (event: Event) =>
            latest.current[handler as keyof typeof TRIGGER_EVENTS]?.(event),
        ] as const,
    );
    for (const [type, listener] of listeners)
      cell.addEventListener(type, listener);
    return () => {
      for (const [type, listener] of listeners)
        cell.removeEventListener(type, listener);
    };
  }, [cell]);
  // The focus that created this trigger was over before it could listen.
  React.useLayoutEffect(() => {
    if (focused) latest.current.onFocus?.(new FocusEvent("focus"));
  }, [cell, focused]);
  React.useLayoutEffect(() => {
    if (!state) return;
    cell.setAttribute("data-state", state);
    return () => cell.removeAttribute("data-state");
  }, [cell, state]);
  React.useLayoutEffect(() => {
    // A cell's own description wins, as it does on a Radix trigger.
    if (!describedBy || cell.hasAttribute("aria-describedby")) return;
    cell.setAttribute("aria-describedby", describedBy);
    return () => {
      if (cell.getAttribute("aria-describedby") === describedBy)
        cell.removeAttribute("aria-describedby");
    };
  }, [cell, describedBy]);
  return null;
});

type CellContent = (id: string) => React.ComponentPropsWithoutRef<
  typeof TooltipContent
> | null;

const CellTooltip = React.memo(function CellTooltip({
  id,
  cell,
  focused,
  allowTapFirst,
  tooltip,
}: {
  id: string;
  cell: HTMLElement;
  focused: boolean;
  allowTapFirst?: boolean;
  tooltip: CellContent;
}) {
  const props = tooltip(id);
  if (!props) return null;
  return (
    <Tooltip allowTapFirst={allowTapFirst}>
      <TooltipTrigger asChild>
        <CellTrigger cell={cell} focused={focused} />
      </TooltipTrigger>
      <TooltipContent {...props} />
    </Tooltip>
  );
});

/**
 * A grid whose cells each have a tooltip, for calendars with a cell per day.
 *
 * A `Tooltip` around every cell costs more to mount than the calendar itself:
 * 365 of them were most of the time a homepage card took to appear.
 * Here a cell is a plain element marked with `data-tooltip-cell`, and gets its
 * tooltip the first time the pointer or keyboard focus reaches it. From then
 * on it is the same Radix tooltip, with the same delays and keyboard support.
 *
 * Render the cells from the grid's parent. The grid can't see a cell that
 * changes its id on its own.
 */
export function TooltipGrid({
  delayDuration,
  skipDelayDuration,
  allowTapFirst,
  tooltip,
  onPointerOver,
  onFocus,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"div"> &
  Pick<
    React.ComponentPropsWithoutRef<typeof TooltipProvider>,
    "delayDuration" | "skipDelayDuration"
  > & {
    /** As on `Tooltip`. */
    allowTapFirst?: boolean;
    /** The `TooltipContent` props for a cell, or null for no tooltip. */
    tooltip: CellContent;
  }) {
  const [reached, setReached] = React.useState<
    ReadonlyMap<string, { cell: HTMLElement; focused: boolean }>
  >(() => new Map());

  // A tooltip goes when its cell or its content does, or when the cell becomes
  // another one.
  React.useLayoutEffect(() => {
    const kept = [...reached].filter(
      ([id, { cell }]) =>
        cell.isConnected &&
        cell.getAttribute(CELL_ATTRIBUTE) === id &&
        tooltip(id),
    );
    if (kept.length < reached.size) setReached(new Map(kept));
  }, [children, reached, tooltip]);

  const reach = (target: EventTarget, focused: boolean) => {
    const cell = (target as Element).closest<HTMLElement>(
      `[${CELL_ATTRIBUTE}]`,
    );
    const id = cell?.getAttribute(CELL_ATTRIBUTE);
    if (!cell || !id || reached.get(id)?.cell === cell || !tooltip(id))
      return;
    // Now, not after the event: the pointermove or pointerdown that follows is
    // the one the tooltip listens for.
    flushSync(() =>
      setReached((current) => new Map(current).set(id, { cell, focused })),
    );
  };

  return (
    <TooltipProvider
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
    >
      <div
        {...props}
        onPointerOver={(event) => {
          onPointerOver?.(event);
          reach(event.target, false);
        }}
        onFocus={(event) => {
          onFocus?.(event);
          reach(event.target, true);
        }}
      >
        {children}
      </div>
      {Array.from(reached, ([id, { cell, focused }]) => (
        <CellTooltip
          key={id}
          id={id}
          cell={cell}
          focused={focused}
          allowTapFirst={allowTapFirst}
          tooltip={tooltip}
        />
      ))}
    </TooltipProvider>
  );
}

// @vitest-environment jsdom
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipGrid } from "./tooltip-grid";

let tapFirst = false;
beforeEach(() => {
  tapFirst = false;
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: tapFirst,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Days({
  days = ["1", "2", "3"],
  allowTapFirst,
}: {
  days?: string[];
  allowTapFirst?: boolean;
}) {
  return (
    <TooltipGrid
      delayDuration={100}
      allowTapFirst={allowTapFirst}
      tooltip={(id) => (id === "3" ? null : { children: `Day ${id}` })}
    >
      {days.map((day) => (
        <button key={day} data-tooltip-cell={day}>
          <span>{day}</span>
        </button>
      ))}
    </TooltipGrid>
  );
}

const day = (name: string) => screen.getByRole("button", { name });
const shown = () =>
  screen.queryAllByRole("tooltip").map((tooltip) => tooltip.textContent);
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

/** jsdom has no PointerEvent, so the type of pointer has to be added. */
function pointer(
  type: "pointerOver" | "pointerMove" | "pointerDown" | "pointerUp",
  target: Element,
  pointerType = "mouse",
) {
  const event = createEvent[type](target);
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(target, event);
}
function hover(target: Element) {
  pointer("pointerOver", target);
  pointer("pointerMove", target);
}

it("opens a cell's tooltip on the first hover, after the delay", () => {
  render(<Days />);
  const cell = day("1");
  hover(cell.firstElementChild!);
  wait(99);
  expect(shown()).toEqual([]);
  wait(1);
  expect(shown()).toEqual(["Day 1"]);
  expect(cell.dataset.state).toBe("delayed-open");
  expect(cell.getAttribute("aria-describedby")).toBe(
    screen.getByRole("tooltip").id,
  );
  fireEvent.keyDown(document, { key: "Escape" });
  expect(shown()).toEqual([]);
  expect(cell.hasAttribute("aria-describedby")).toBe(false);
  expect(day("1")).toBe(cell);
});

it("opens on keyboard focus and moves with it", () => {
  render(<Days />);
  act(() => day("1").focus());
  expect(shown()).toEqual(["Day 1"]);
  act(() => day("2").focus());
  expect(shown()).toEqual(["Day 2"]);
  act(() => day("1").focus());
  expect(shown()).toEqual(["Day 1"]);
  act(() => day("1").blur());
  expect(shown()).toEqual([]);
});

it("has no tooltip for a cell without content", () => {
  render(<Days />);
  act(() => day("3").focus());
  hover(day("3"));
  wait(200);
  expect(shown()).toEqual([]);
});

it("opens from a tap only where the grid allows it", () => {
  tapFirst = true;
  const tap = () => {
    pointer("pointerOver", day("1"), "touch");
    pointer("pointerDown", day("1"), "touch");
    pointer("pointerUp", day("1"), "touch");
  };
  const { unmount } = render(<Days />);
  tap();
  expect(shown()).toEqual([]);
  unmount();
  render(<Days allowTapFirst />);
  tap();
  expect(shown()).toEqual(["Day 1"]);
});

it("follows a cell to the element that replaces it", () => {
  const { rerender } = render(<Days />);
  act(() => day("1").focus());
  act(() => day("1").blur());
  rerender(<Days days={["2"]} />);
  rerender(<Days />);
  hover(day("1"));
  wait(100);
  expect(shown()).toEqual(["Day 1"]);
});

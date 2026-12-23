// @vitest-environment jsdom
import { RenderTimeProvider } from "../lib/renderTime";
import { YearCalendar } from "./YearCalendar";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act } from "react";
import { type Root, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calendarYears = vi.hoisted(() => [] as number[]);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("~/trpc/react", () => ({
  api: {
    useUtils: () => ({}),
    weightlifting: {
      getStats: {
        useQuery: () => ({ data: { earliestWorkout: "2015-06-01" } }),
      },
      getCalendarData: {
        useQuery: ({ year }: { year: number }) => {
          calendarYears.push(year);
          return { data: [], isLoading: false, isError: false };
        },
      },
    },
  },
}));

const RENDERED_AT = Date.parse("2026-12-31T20:00:00Z");
const page = (
  <NuqsAdapter>
    <RenderTimeProvider at={RENDERED_AT}>
      <YearCalendar />
    </RenderTimeProvider>
  </NuqsAdapter>
);
let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(async () => {
  await act(async () => root?.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("hydrates last year's cached page after New Year, then shows the new year", async () => {
  vi.setSystemTime(RENDERED_AT);
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  const shownYear = () => container.querySelector("span")?.textContent;
  expect(shownYear()).toBe("2026");

  vi.setSystemTime(new Date("2027-01-01T20:00:00Z"));
  calendarYears.length = 0;
  const onRecoverableError = vi.fn();
  await act(async () => {
    root = hydrateRoot(container, page, { onRecoverableError });
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(calendarYears[0]).toBe(2026);
  expect(shownYear()).toBe("2027");
});

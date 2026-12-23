// @vitest-environment jsdom
import { TRAINING_STORAGE_PREFIX } from "../lib/trainingHistory";
import { TrainingOverYears } from "./TrainingOverYears";
import { act } from "react";
import { type Root, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/trpc/react", () => {
  const bucket = {
    period: "2025",
    workouts: 200,
    volume: 5_000_000,
    hours: 250,
    sets: 4_000,
  };
  const settled = (data: unknown) => ({
    useQuery: () => ({ data, isPending: false, isError: false }),
  });
  return {
    api: {
      weightlifting: {
        getTrainingAnalytics: settled({
          weekly: [{ ...bucket, period: "2025-01-06" }],
          monthly: [{ ...bucket, period: "2025-01" }],
          yearly: [bucket],
          totals: bucket,
        }),
        getCategoryVolume: settled([
          { period: "2025", category: "Legs", volume: 5_000_000 },
        ]),
        getTrainingSplits: settled({ hoursByDow: [], workoutsByTime: [] }),
      },
    },
  };
});

let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  localStorage.clear();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  vi.unstubAllGlobals();
});

async function hydrate(saved: Record<string, string> = {}) {
  const container = document.createElement("div");
  container.innerHTML = renderToString(<TrainingOverYears />);
  const selected = () =>
    [...container.querySelectorAll("button")]
      .filter((button) => button.className.includes("bg-neutral-800 "))
      .map((button) => button.textContent);
  const served = selected();
  // After the server render, which can't see a visitor's storage.
  for (const [key, value] of Object.entries(saved)) {
    localStorage.setItem(`${TRAINING_STORAGE_PREFIX}${key}`, value);
  }
  const errors: unknown[] = [];
  const consoleError = vi
    .spyOn(console, "error")
    .mockImplementation((...args) => void errors.push(args[0]));
  await act(async () => {
    root = hydrateRoot(container, <TrainingOverYears />, {
      onRecoverableError: (error) => errors.push(error),
    });
  });
  consoleError.mockRestore();
  return { container, selected, served, errors };
}

it("hydrates cached HTML with the defaults, then shows the saved choices", async () => {
  const { served, selected, errors } = await hydrate({
    metric: "volume",
    mode: "week",
  });
  expect(served).toEqual(["Total", "Workouts"]);
  expect(errors).toEqual([]);
  expect(selected()).toEqual(["/wk", "Volume"]);
});

it("switches and saves a choice", async () => {
  const { container, selected } = await hydrate();
  const hours = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Hours",
  );
  await act(async () => hours?.click());
  expect(selected()).toEqual(["Total", "Hours"]);
  expect(localStorage.getItem(`${TRAINING_STORAGE_PREFIX}metric`)).toBe(
    "hours",
  );
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { WeightliftingDashboard } from "./WeightliftingDashboard";

const rendered = vi.hoisted(() => [] as string[]);
const section = vi.hoisted(() => (name: string) => () => {
  rendered.push(name);
  return null;
});
vi.mock("./StatsCards", () => ({ StatsCards: section("stats") }));
vi.mock("./SyncStatusIndicator", () => ({
  SyncStatusIndicator: section("sync"),
}));
vi.mock("./TrainingOverYears", () => ({
  TrainingOverYears: section("history"),
}));
vi.mock("./PersonalRecords", () => ({ PersonalRecords: section("records") }));
vi.mock("./YearCalendar", () => ({ YearCalendar: section("calendar") }));
vi.mock("./AllExercises", () => ({ AllExercises: section("directory") }));
vi.mock("./StrengthProgressionChart", () => ({
  StrengthProgressionChart: ({
    setSelectedExercises,
  }: {
    setSelectedExercises: (next: string[]) => void;
  }) => {
    rendered.push("strength");
    return (
      <button onClick={() => setSelectedExercises(["Back Squats"])}>Pick</button>
    );
  },
}));

beforeEach(() => {
  render(
    <NuqsTestingAdapter hasMemory>
      <WeightliftingDashboard />
    </NuqsTestingAdapter>,
  );
  expect(rendered).toContain("calendar");
  rendered.length = 0;
});
afterEach(() => {
  cleanup();
  rendered.length = 0;
});

it("renders no section when the pointer crosses the title", async () => {
  const title = screen.getByRole("link", { name: /Weightlifting App/ });
  fireEvent.mouseEnter(title);
  // The house replaces the app icon once that has faded out.
  await vi.waitFor(() => expect(title.querySelector("img")).toBeNull());
  fireEvent.mouseLeave(title);
  await vi.waitFor(() => expect(title.querySelector("img")).toBeTruthy());
  expect(rendered).toEqual([]);
});

it("renders only the sections that show the selection when it changes", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Pick" }));
  await vi.waitFor(() => expect(rendered).toContain("strength"));
  expect(rendered).toContain("records");
  for (const name of ["history", "calendar", "directory"])
    expect(rendered).not.toContain(name);
});

// @vitest-environment jsdom
import {
  CROSSING_TIMELINE,
  coordinationCrossing,
} from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CoordinationCrossingOverlay } from "./CoordinationCrossingOverlay";

beforeEach(() => {
  vi.useFakeTimers();
  coordinationCrossing.setEnabled(true);
  coordinationCrossing.setLeaveRoom(false);
  coordinationCrossing.begin({
    startedAt: performance.now() - 3000,
    theme: "dark",
    origin: { x: 2, y: 65 },
    glass: { x: -10, y: 65, diameter: 80, image: "/sun.webp" },
  });
  render(<CoordinationCrossingOverlay />);
});

afterEach(() => {
  cleanup();
  coordinationCrossing.finish();
  coordinationCrossing.setLeaveRoom(true);
  vi.useRealTimers();
});

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

it("has a local first frame even when the large sea image is missing", () => {
  const crossing = document.querySelector<HTMLElement>(".cr-crossing")!;
  expect(crossing.style.getPropertyValue("--preview")).toContain(
    "data:image/webp;base64,",
  );
});

it.each(["animationend", "animationcancel"])(
  "waits for %s even after a late mount",
  (eventName) => {
    const sign = document.querySelector(".cr-sign")!;
    advance(SEA_CROSSING_MS);
    expect(sign.isConnected).toBe(true);
    const end = new Event(eventName, { bubbles: true });
    Object.defineProperty(end, "animationName", { value: "cr-lift" });
    fireEvent(sign, end);
    advance(CROSSING_TIMELINE.previewRest);
    expect(sign.isConnected).toBe(false);
  },
);

it("still exits if the CSS animation never runs", () => {
  advance(5000);
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
});

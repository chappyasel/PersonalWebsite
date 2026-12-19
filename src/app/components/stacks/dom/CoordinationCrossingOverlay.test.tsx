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
  const motion = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => motion);
  const backdrop = document.createElement("div");
  backdrop.id = "cr-underlay";
  document.body.appendChild(backdrop);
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
  document.getElementById("cr-underlay")?.remove();
  coordinationCrossing.finish();
  coordinationCrossing.setLeaveRoom(true);
  vi.unstubAllGlobals();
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
  advance(SEA_CROSSING_MS + 850 + CROSSING_TIMELINE.previewRest);
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
});

it("loads only the sea behind the room and removes it on return", () => {
  const frame = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!;
  const url = new URL(frame.src);
  expect(url.origin).toBe("https://coordination.inc");
  expect(url.pathname).toBe("/home/room/tide.html");
  expect(url.searchParams.get("tide")).toMatch(/^(?:[0-9]|1[0-9]|2[0-3])$/);
  expect(frame.tabIndex).toBe(-1);
  act(() => {
    coordinationCrossing.finish();
  });
  expect(frame.isConnected).toBe(false);
});

it("ends the crossing when reduced motion is enabled without an animation event", () => {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  Object.assign(motion, { matches: true });
  motion.dispatchEvent(new Event("change"));
  advance(CROSSING_TIMELINE.previewRest);
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
});

it("only reveals the sea when its own CR frame reports ready", () => {
  const frame = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!;
  const signal = (origin: string, source: Window | null) =>
    window.dispatchEvent(
      new MessageEvent("message", { data: "cr:sea-ready", source, origin }),
    );
  const cr = "https://coordination.inc";
  fireEvent.load(frame);
  signal("https://example.com", frame.contentWindow);
  signal(cr, window);
  expect(frame.dataset.ready).toBeUndefined();
  signal(cr, frame.contentWindow);
  expect(frame.dataset.ready).toBe("true");
});

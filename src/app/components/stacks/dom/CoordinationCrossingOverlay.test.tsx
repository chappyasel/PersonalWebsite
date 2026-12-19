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

it("lets the local sea finish if the WebGL canvas never draws", () => {
  advance(SEA_CROSSING_MS);
  expect(coordinationCrossing.getSnapshot().run?.playback?.fallback).toBe(true);
  advance(1100 + CROSSING_TIMELINE.previewRest);
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
});

it("holds the sea globe until the shelf lands and exits only on the last frame", () => {
  const frame = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!;
  const clock = coordinationCrossing.getSnapshot().run!.playback!;
  clock.globe = "305-66";
  const send = vi.spyOn(frame.contentWindow!, "postMessage");
  frame.dataset.ready = "true";
  const draw = (ms: number) => {
    for (let i = 0; i < ms; i += 50) {
      advance(50);
      clock.step(performance.now());
    }
    advance(16);
  };
  clock.step(performance.now());
  draw(5900);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenLastCalledWith(
    { type: "cr:float", globe: "305-66", amount: 0 },
    "https://coordination.inc",
  );
  draw(650);
  expect(send).toHaveBeenLastCalledWith(
    { type: "cr:float", globe: "305-66", amount: 0.5 },
    "https://coordination.inc",
  );
  draw(650);
  expect(send).toHaveBeenLastCalledWith(
    { type: "cr:float", globe: "305-66", amount: 1 },
    "https://coordination.inc",
  );
  expect(frame.isConnected).toBe(true);
  draw(1200);
  advance(CROSSING_TIMELINE.previewRest);
  expect(frame.isConnected).toBe(false);
});

it("keeps the ready iframe in front if the room stops drawing", () => {
  const frame = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!;
  const clock = coordinationCrossing.getSnapshot().run!.playback!;
  frame.dataset.ready = "true";
  const host = document.getElementById("cr-underlay")!;
  host.dataset.drawing = "true";
  advance(1100);
  expect(clock.fallback).toBe(true);
  expect(host.dataset.drawing).toBeUndefined();
  expect(host.style.getPropertyValue("--cr-at")).not.toBe("");
  expect(document.querySelectorAll(".cr-water")).toHaveLength(1);
  expect(document.querySelector(".cr-backup iframe")).toBe(frame);
});

it("cancels the flight when returning through the back-forward cache", () => {
  act(() => {
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  });
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("loads only the sea behind the room and removes it on return", () => {
  const frame = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!;
  const url = new URL(frame.src);
  expect(url.origin).toBe("https://coordination.inc");
  expect(url.pathname).toBe("/home/room/tide.html");
  expect(url.searchParams.get("tide")).toMatch(/^(?:[0-9]|1[0-9]|2[0-3])$/);
  expect(url.searchParams.get("sync")).toBe("1");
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

it.each(["animationend", "animationcancel"])(
  "ignores %s before the water has played",
  (name) => {
    const end = new Event(name, { bubbles: true });
    Object.defineProperty(end, "animationName", { value: "cr-lift" });
    fireEvent(document.querySelector(".cr-sign")!, end);
    advance(CROSSING_TIMELINE.previewRest);
    expect(coordinationCrossing.getSnapshot().run).not.toBeNull();
  },
);

it("still exits if animation frames stop completely after the first tick", () => {
  vi.stubGlobal("requestAnimationFrame", () => 0);
  advance(10000);
  expect(coordinationCrossing.getSnapshot().run).not.toBeNull();
  advance(2100 + CROSSING_TIMELINE.previewRest);
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
});

it("suspends the exit deadline while the crossing is in a background tab", () => {
  const hidden = vi.spyOn(document, "hidden", "get");
  try {
    advance(32);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    advance(15000);
    expect(coordinationCrossing.getSnapshot().run).not.toBeNull();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    advance(SEA_CROSSING_MS + 1100 + CROSSING_TIMELINE.previewRest);
    expect(coordinationCrossing.getSnapshot().run).toBeNull();
  } finally {
    hidden.mockRestore();
  }
});

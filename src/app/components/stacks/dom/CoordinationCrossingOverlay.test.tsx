// @vitest-environment jsdom
import {
  CROSSING_TIMELINE,
  coordinationCrossing,
} from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS, requestSeaFrame } from "../scene/coordinationHandoff";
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
  const ui = document.createElement("div");
  ui.className = "stacks-og-ui contents";
  ui.innerHTML = `
    <div data-room-scene-chrome class="contents">
      <header class="stacks-wordmark"><button>Search</button></header>
    </div>
    <nav class="stacks-unit-rail-desktop"></nav>
    <nav class="stacks-unit-rail-mobile"></nav>
    <div data-room-scene-chrome class="contents">
      <div class="stacks-theme-toggle"></div>
    </div>
    <div class="stacks-placard-layer"></div>`;
  document.body.appendChild(ui);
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
  document.querySelector(".stacks-og-ui")?.remove();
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

it("fades the visible room controls together and restores them on Back", () => {
  const ui = document.querySelector(".stacks-og-ui")!;
  const surfaces = ui.querySelectorAll(
    "header, nav, .stacks-theme-toggle, .stacks-placard-layer",
  );
  expect(surfaces).toHaveLength(5);
  for (const el of surfaces) {
    const style = getComputedStyle(el);
    expect(style.opacity, el.className).toBe("0");
    expect(style.transition).toMatch(/opacity 420ms ease-out/);
  }
  expect(ui.hasAttribute("inert")).toBe(true);
  const back = new Event("pageshow");
  Object.defineProperty(back, "persisted", { value: true });
  fireEvent(window, back);
  expect(ui.hasAttribute("inert")).toBe(false);
  for (const el of surfaces) expect(getComputedStyle(el).opacity).not.toBe("0");
});

it("has a local first frame even when the large sea image is missing", () => {
  const crossing = document.querySelector<HTMLElement>(".cr-crossing")!;
  expect(crossing.style.getPropertyValue("--preview")).toContain(
    "data:image/webp;base64,",
  );
});

it("lets the mark make one full turn without stopping its climb to spin", () => {
  const css = document.querySelector(".cr-crossing style")!.textContent!;
  const motion = css.split("@keyframes cr-lift{")[1]!.split("@media")[0]!;
  expect(motion).toContain("var(--start-y)");
  expect(motion.match(/translateY\(/g)).toHaveLength(2);
  expect(motion).not.toMatch(/\b(top|left|width):/);
  expect(motion).toContain("rotate(360deg)");
});

it("interpolates the mark between draws without advancing the water", () => {
  const clock = coordinationCrossing.getSnapshot().run!.playback!;
  const stage = document.querySelector(".cr-crossing")!.parentElement!;
  const markTime = () => -parseFloat(stage.style.getPropertyValue("--cr-at"));
  advance(100);
  expect(markTime()).toBeCloseTo(0);
  clock.step(performance.now());
  advance(32);
  const between = markTime();
  expect(between).toBeGreaterThan(0);
  expect(between).toBeLessThanOrEqual(32);
  expect(clock.elapsedMs).toBe(0);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  try {
    advance(200);
    expect(markTime()).toBe(between);
  } finally {
    hidden.mockRestore();
  }
  advance(100);
  expect(markTime()).toBe(50);
  clock.step(performance.now());
  expect(clock.elapsedMs).toBe(50);
  advance(32);
  expect(markTime()).toBeGreaterThan(50);
});

it("holds the turn through a long task and resumes without skipping the splash", () => {
  const clock = coordinationCrossing.getSnapshot().run!.playback!;
  clock.step(0);
  clock.step(16);
  expect(clock.timeAt(32)).toBe(32);
  expect(clock.timeAt(4016)).toBe(66);
  clock.step(4016);
  expect(clock.elapsedMs).toBe(66);
  expect(clock.timeAt(4032)).toBe(82);
});

it("lets the local sea finish if the WebGL canvas never draws", () => {
  advance(SEA_CROSSING_MS);
  expect(coordinationCrossing.getSnapshot().run?.playback?.fallback).toBe(true);
  advance(1100 + CROSSING_TIMELINE.previewRest);
  expect(coordinationCrossing.getSnapshot().run).toBeNull();
});

it("accepts just one bounded still from the active CR frame", () => {
  const sea = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!.contentWindow!;
  const origin = "https://coordination.inc";
  const accept = vi.fn();
  const send = vi.spyOn(sea, "postMessage");
  requestSeaFrame(sea, origin, accept);
  expect(send).toHaveBeenCalledWith({ type: "cr:still" }, origin);
  const frame = "#room~3100~/9j/test";
  const reply = (value: string, from = origin, source = sea) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source,
        origin: from,
        data: { type: "cr:still", frame: value },
      }),
    );
  reply(frame, "https://other.example");
  reply(frame, origin, window);
  reply("https://other.example");
  reply(frame + "A".repeat(160000));
  reply(frame + "~1.2.3.4.100." + "z".repeat(30));
  expect(accept).not.toHaveBeenCalled();
  reply(frame);
  reply(frame);
  advance(500);
  expect(accept).toHaveBeenCalledExactlyOnceWith(frame);

  const lit = frame + "~-32002.5200.2234.7414.100." + "a1f4ee".repeat(5);
  const glass = vi.fn();
  requestSeaFrame(sea, origin, glass);
  reply(lit);
  expect(glass).toHaveBeenCalledExactlyOnceWith(lit);
});

it("bounds the wait for an older sea and cancels it on unmount", () => {
  const sea = document.querySelector<HTMLIFrameElement>(
    "#cr-underlay iframe",
  )!.contentWindow!;
  const accept = vi.fn();
  const origin = "https://coordination.inc";
  requestSeaFrame(sea, origin, accept)();
  advance(500);
  expect(accept).not.toHaveBeenCalled();
  requestSeaFrame(sea, origin, accept);
  advance(250);
  expect(accept).toHaveBeenCalledExactlyOnceWith(undefined);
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
  expect(send).toHaveBeenLastCalledWith(
    { type: "cr:seat" },
    "https://coordination.inc",
  );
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
  expect(url.pathname).toBe("/home/room/sea");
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

it("uses the active CR hero for the flight and keeps the fallback until it takes over", () => {
  const sea = document.querySelector<HTMLIFrameElement>("#cr-underlay iframe")!;
  const mark = document.querySelector<HTMLElement>(".cr-sign")!;
  const signal = (data: unknown, source: Window | null = sea.contentWindow) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data,
        source,
        origin: "https://coordination.inc",
      }),
    );
  const glass = {
    type: "cr:glass",
    face: '<svg id="glass"/>',
    glow: '<svg id="glow"/>',
  };
  signal(glass, window);
  signal({ ...glass, face: "https://example.org" });
  signal({ ...glass, glow: "<svg " + "x".repeat(33000) });
  expect(mark.dataset.lit).toBeUndefined();
  signal(glass);
  expect(mark.dataset.lit).toBe("true");
  expect(mark.style.getPropertyValue("--glass-face")).toContain(
    "data:image/svg+xml,%3Csvg",
  );
  expect(mark.style.getPropertyValue("--glass-glow")).toContain("glow");
  expect(mark.childElementCount).toBe(0);
  signal("cr:seated", window);
  expect(mark.dataset.seated).toBeUndefined();
  signal("cr:seated");
  expect(mark.dataset.seated).toBe("true");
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

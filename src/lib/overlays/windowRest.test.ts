// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { WINDOW_REST_DELAY_MS, createWindowRest } from "./windowRest";

let focused = false;
let hidden = false;
let desktop = true;
let media = new EventTarget();
let stop: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  focused = false;
  hidden = false;
  desktop = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  media = new EventTarget();
  vi.stubGlobal("matchMedia", () =>
    Object.assign(media, { matches: desktop }),
  );
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function start() {
  const rest = createWindowRest();
  stop = rest.subscribe(vi.fn());
  rest.setAllowed(true);
  return { rest, resting: () => rest.getSnapshot().resting };
}
const wait = (ms: number) => vi.advanceTimersByTime(ms);

it("rests 2 seconds after the window loses focus, and wakes when it returns", () => {
  focused = true;
  const { resting } = start();
  wait(60_000);
  expect(resting()).toBe(false);

  focused = false;
  window.dispatchEvent(new Event("blur"));
  wait(WINDOW_REST_DELAY_MS - 1);
  expect(resting()).toBe(false);
  wait(1);
  expect(resting()).toBe(true);

  focused = true;
  window.dispatchEvent(new Event("focus"));
  expect(resting()).toBe(false);
  wait(60_000);
  expect(resting()).toBe(false);
});

it.each(["wheel", "pointermove", "pointerdown", "pointerup", "keydown"])(
  "wakes for %s over an unfocused window, then rests again",
  (type) => {
    const { resting } = start();
    wait(WINDOW_REST_DELAY_MS);
    expect(resting()).toBe(true);
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new Event(type));
      expect(resting()).toBe(false);
      wait(WINDOW_REST_DELAY_MS - 100);
      expect(resting()).toBe(false);
    }
    wait(100);
    expect(resting()).toBe(true);
  },
);

it("keeps moving on touch devices", () => {
  desktop = false;
  const { resting } = start();
  wait(60_000);
  expect(resting()).toBe(false);
});

it("wakes for good when a tablet loses its mouse", () => {
  const { resting } = start();
  wait(WINDOW_REST_DELAY_MS);
  expect(resting()).toBe(true);
  desktop = false;
  media.dispatchEvent(new Event("change"));
  wait(60_000);
  expect(resting()).toBe(false);
});

it("follows focus in and out of an embedded frame, which sends no events", () => {
  focused = true;
  const frame = document.body.appendChild(document.createElement("iframe"));
  vi.spyOn(document, "activeElement", "get").mockReturnValue(frame);
  const { resting } = start();
  window.dispatchEvent(new Event("blur"));
  wait(60_000);
  expect(resting()).toBe(false);
  focused = false;
  wait(WINDOW_REST_DELAY_MS);
  expect(resting()).toBe(true);
  focused = true;
  wait(WINDOW_REST_DELAY_MS);
  expect(resting()).toBe(false);
  frame.remove();
});

it("waits for a boot or crossing to finish, and wakes for the next one", () => {
  const { rest, resting } = start();
  rest.setAllowed(false);
  wait(60_000);
  expect(resting()).toBe(false);
  rest.setAllowed(true);
  wait(WINDOW_REST_DELAY_MS);
  expect(resting()).toBe(true);
  rest.setAllowed(false);
  expect(resting()).toBe(false);
});

it("rests a tab that comes back into view without focus", () => {
  const { resting } = start();
  hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  wait(60_000);
  expect(resting()).toBe(false);
  hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  wait(WINDOW_REST_DELAY_MS);
  expect(resting()).toBe(true);
});

it("turns off and on from Scene Diagnostics", () => {
  const { rest, resting } = start();
  wait(WINDOW_REST_DELAY_MS);
  rest.setEnabled(false);
  expect(resting()).toBe(false);
  wait(60_000);
  expect(resting()).toBe(false);
  rest.setEnabled(true);
  wait(WINDOW_REST_DELAY_MS);
  expect(resting()).toBe(true);
});

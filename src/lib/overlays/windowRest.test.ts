// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { WINDOW_REST_DELAY_MS, createWindowRest } from "./windowRest";

let focused = false;
let hidden = false;
let desktop = true;
let stop: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  focused = false;
  hidden = false;
  desktop = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("matchMedia", () => ({ matches: desktop }));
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

it.each(["wheel", "pointermove", "pointerdown", "keydown"])(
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

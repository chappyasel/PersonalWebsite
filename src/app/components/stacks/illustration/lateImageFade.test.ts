// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fadeLateImages } from "./lateImageFade";

let root: HTMLElement;
let stop: () => void;
let animate: ReturnType<typeof vi.fn>;
let reduced = false;
let duration: number | undefined;

beforeEach(() => {
  reduced = false;
  duration = 900;
  animate = vi.fn();
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.spyOn(performance, "getEntriesByName").mockImplementation(() =>
    duration === undefined ? [] : [{ duration } as PerformanceEntry],
  );
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  root = document.createElement("div");
  root.innerHTML =
    '<div data-stacks-desktop-panel><img id="card"></div><img id="room">';
  document.body.append(root);
  stop = fadeLateImages(root);
});
afterEach(() => {
  stop();
  root.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const load = (id: string) =>
  root.querySelector(`#${id}`)!.dispatchEvent(new Event("load"));

it("fades in a card picture that came off a slow network", () => {
  load("card");
  expect(animate).toHaveBeenCalledTimes(1);
});

it("fades one the timing buffer no longer remembers", () => {
  duration = undefined;
  load("card");
  expect(animate).toHaveBeenCalledTimes(1);
});

it("leaves cached pictures and the room's own alone", () => {
  load("room");
  duration = 3;
  load("card");
  expect(animate).not.toHaveBeenCalled();
});

it("leaves late pictures alone under reduced motion", () => {
  reduced = true;
  load("card");
  expect(animate).not.toHaveBeenCalled();
});

it("doesn't fade a picture again when its card is reopened", () => {
  load("card");
  load("card");
  expect(animate).toHaveBeenCalledTimes(1);
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

import { ArrivingArtwork } from "./IllustrationStage";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<ArrivingArtwork unitIndex={1} theme="light" />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const image = () => host.querySelector("img")!;
const waiting = () => image().hasAttribute("data-arriving");

it("shows the drawing once it loads", () => {
  expect(waiting()).toBe(true);
  act(() => void image().dispatchEvent(new Event("load")));
  expect(waiting()).toBe(false);
});

it("keeps the bare shelf in place of a drawing that fails to load", () => {
  // A broken image also reports itself complete.
  Object.defineProperty(image(), "complete", { value: true });
  act(() => void image().dispatchEvent(new Event("error")));
  expect(waiting()).toBe(true);
});

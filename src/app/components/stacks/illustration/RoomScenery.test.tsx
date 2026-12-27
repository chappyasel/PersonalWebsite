// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { RoomScenery } from "./RoomScenery";
import { SCENERY_SHAPES, roomSceneryUrl } from "./sceneryStills";

let root: Root;
let host: HTMLDivElement;
let decode: () => void;
let fail: () => void;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      decode = () =>
        new Promise<void>((resolve, reject) => {
          decode = resolve;
          fail = () => reject(new Error("missing"));
        });
    },
  );
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const shown = () =>
  [...host.querySelectorAll("[data-scenery]")].map((node) =>
    Number(node.getAttribute("data-scenery")),
  );
const show = (position: number) =>
  act(() => root.render(<RoomScenery position={position} theme="dark" />));

it("has a still for every stop, theme and shape", () => {
  for (const position of [0, 1, 1.52, 2, 3, 4, 5, 6])
    for (const theme of ["light", "dark"] as const)
      for (const [shape] of SCENERY_SHAPES)
        expect(
          existsSync(`public${roomSceneryUrl(position, theme, shape)}`),
        ).toBe(true);
});

it("preloads the shape the stylesheet shows", () => {
  const css = readFileSync(
    "src/app/components/stacks/illustration/roomScenery.css",
    "utf8",
  );
  for (const [shape, query] of SCENERY_SHAPES)
    if (query)
      expect(css.split(`@media ${query} {`)[1]).toMatch(
        new RegExp(`^\\s*\\.room-scenery \\{\\s*--scenery-image: var\\(--scenery-light-${shape}\\)`),
      );
});

it("keeps the last view until the next one is decoded", async () => {
  show(0);
  expect(shown()).toEqual([0]);
  show(4);
  expect(shown()).toEqual([0]);
  await act(async () => decode());
  expect(shown()).toEqual([0, 4]);
});

it("drops a stop the visitor travelled past", async () => {
  show(0);
  show(1);
  const passed = decode;
  show(2);
  await act(async () => passed());
  expect(shown()).toEqual([0]);
  await act(async () => decode());
  expect(shown()).toEqual([0, 2]);
});

it("moves on when a still fails to load", async () => {
  show(0);
  show(3);
  await act(async () => fail());
  expect(shown()).toEqual([0, 3]);
});

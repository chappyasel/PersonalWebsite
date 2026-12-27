// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { continueOpeningSettle as ContinueOpeningSettle } from "./openingSettle";

let continueOpeningSettle: typeof ContinueOpeningSettle;
beforeEach(async () => {
  vi.resetModules();
  ({ continueOpeningSettle } = await import("./openingSettle"));
});
afterEach(() => document.body.replaceChildren());

function setup(playState: AnimationPlayState) {
  document.body.innerHTML = `
    <div class="room-first-paint-unit"><div class="room-illustration-stage"></div></div>
    <div data-illustration-selected><div class="room-illustration-stage"></div></div>`;
  const [shell, hydrated] = [
    ...document.querySelectorAll(".room-illustration-stage"),
  ] as [HTMLElement, HTMLElement];
  shell.getAnimations = () => [
    {
      animationName: "room-first-paint-settle",
      playState,
      currentTime: 310,
      effect: {
        getKeyframes: () => [{ opacity: 0 }],
        getTiming: () => ({ duration: 720 }),
      },
    } as unknown as Animation,
  ];
  const copy = { currentTime: 0, cancel: vi.fn() };
  const animate = vi.fn(() => copy as unknown as Animation);
  hydrated.animate = animate;
  return { animate, copy };
}

it("carries the first paint's blur on from the same moment", () => {
  const { animate, copy } = setup("running");
  const cancel = continueOpeningSettle(document);
  expect(animate).toHaveBeenCalledWith([{ opacity: 0 }], {
    duration: 720,
  });
  expect(copy.currentTime).toBe(310);
  cancel();
  expect(copy.cancel).toHaveBeenCalled();
});

it("leaves the hydrated shelf alone once the blur has cleared", () => {
  const { animate } = setup("finished");
  continueOpeningSettle(document);
  expect(animate).not.toHaveBeenCalled();
});

it("doesn't replay the blur when a return to 2D restarts the shell's", () => {
  setup("finished");
  continueOpeningSettle(document);
  const { animate } = setup("running");
  continueOpeningSettle(document);
  expect(animate).not.toHaveBeenCalled();
});

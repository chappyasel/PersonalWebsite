// @vitest-environment jsdom
import { worldBoot } from "../boot/worldBootSession";
import { useStacks } from "../store";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LoadingNumber } from "./LoadingNumber";

vi.mock("./RoomScenery", () => ({
  RoomScenery: ({ position }: { position: number }) => (
    <i data-meadow={position} />
  ),
}));

const number = () =>
  document.querySelector<HTMLElement>(".room-loading-number");
const shown = () => number()?.querySelector("[data-front]")?.textContent;
const props = { position: 0, theme: "dark", entered: false } as const;
const stage = (waitStage: string) =>
  vi
    .spyOn(worldBoot, "getView")
    .mockReturnValue({ ...worldBoot.getView(), waitStage } as never);

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it("shows nothing when no room is loading", () => {
  render(<LoadingNumber {...props} loading={false} />);
  expect(number()).toBeNull();
});

it("climbs with the gates, then sinks away as the room takes over", async () => {
  stage("assets");
  const view = render(<LoadingNumber {...props} loading />);
  expect(shown()).toBe("2.00");
  await pass(4000);
  const waiting = Number(shown());
  expect(waiting).toBeGreaterThan(2.2);
  expect(waiting).toBeLessThan(2.67);
  stage("opening");
  await pass(700);
  expect(shown()).toBe("3.00");
  expect(Number(number()!.style.getPropertyValue("--up"))).toBeCloseTo(1, 2);
  view.rerender(<LoadingNumber {...props} loading={false} entered />);
  expect(number()?.dataset.phase).toBe("leaving");
  await pass(1000);
  expect(number()).toBeNull();
});

it("stands in Golf's meadow for a visitor who arrived at Golf", () => {
  const meadow = () =>
    number()!.querySelector<HTMLElement>("[data-meadow]")!.dataset.meadow;
  useStacks.setState({ golfStop: true });
  document.documentElement.dataset.roomFirstUnit = "2";
  const view = render(<LoadingNumber {...props} position={2} loading />);
  expect(meadow()).toBe("2");
  view.unmount();
  document.documentElement.dataset.roomFirstUnit = "1.52";
  render(<LoadingNumber {...props} position={2} loading />);
  expect(meadow()).toBe("1.52");
  delete document.documentElement.dataset.roomFirstUnit;
  useStacks.setState({ golfStop: false });
});

it("leaves on its own when a reader holds the 2D view", async () => {
  stage("opening");
  render(<LoadingNumber {...props} loading />);
  await pass(3000);
  expect(number()?.dataset.phase).toBe("leaving");
  await pass(1000);
  expect(number()).toBeNull();
});

it("fades without a show when the load is called off", async () => {
  stage("assets");
  const view = render(<LoadingNumber {...props} loading />);
  await pass(1000);
  view.rerender(<LoadingNumber {...props} loading={false} />);
  expect(number()?.dataset.phase).toBe("dropped");
  await pass(1000);
  expect(number()).toBeNull();
});

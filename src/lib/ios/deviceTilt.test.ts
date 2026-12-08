import { describe, expect, it, vi } from "vitest";

import {
  DEVICE_TILT_STALE_MS,
  createDeviceTiltReceiver,
  installDeviceTilt,
} from "./deviceTilt";

describe("device tilt", () => {
  it("reads rest before the app sends anything", () => {
    const receiver = createDeviceTiltReceiver(() => 0);
    expect(receiver.read()).toEqual({ x: 0, y: 0 });
    expect(receiver.heard()).toBe(false);
  });

  it("holds the last tilt until it goes stale", () => {
    let clock = 1000;
    const receiver = createDeviceTiltReceiver(() => clock);
    receiver.receive(0.5, -0.25);
    expect(receiver.read()).toEqual({ x: 0.5, y: -0.25 });
    clock += DEVICE_TILT_STALE_MS;
    expect(receiver.read()).toEqual({ x: 0.5, y: -0.25 });
    clock += 1;
    expect(receiver.read()).toEqual({ x: 0, y: 0 });
    expect(receiver.heard()).toBe(true);
  });

  it("clamps to the pointer's range and drops non-numbers", () => {
    const receiver = createDeviceTiltReceiver(() => 0);
    receiver.receive(4, Number.NaN);
    expect(receiver.read()).toEqual({ x: 1, y: 0 });
  });

  it("tells subscribers about each reading", () => {
    const receiver = createDeviceTiltReceiver(() => 0);
    const listener = vi.fn();
    const stop = receiver.subscribe(listener);
    receiver.receive(0.1, 0.2);
    stop();
    receiver.receive(0.3, 0.4);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ x: 0.1, y: 0.2 });
  });

  it("installs the global the app calls, once", () => {
    const receiver = createDeviceTiltReceiver(() => 0);
    const target = {} as Window & {
      __chappyTilt?: (x: number, y: number) => void;
    };
    installDeviceTilt(target, receiver);
    const first = target.__chappyTilt;
    installDeviceTilt(
      target,
      createDeviceTiltReceiver(() => 0),
    );
    expect(target.__chappyTilt).toBe(first);
    target.__chappyTilt?.(-0.5, 0.5);
    expect(receiver.read()).toEqual({ x: -0.5, y: 0.5 });
  });
});

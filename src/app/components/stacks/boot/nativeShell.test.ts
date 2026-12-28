import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

import {
  installNativeHomeTravel,
  isNativeShell,
  nativeShellAnnounceScript,
  reportNativeShellLoading,
  tellNativeShell,
} from "./nativeShell";

const APP_AGENT = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 ChappyApp/1";
const SAFARI_AGENT =
  "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Safari/605.1.15";

/** Runs the inline script against just the globals it reads. */
function runInline(userAgent: string, webkit?: unknown) {
  runInNewContext(nativeShellAnnounceScript, {
    navigator: { userAgent },
    window: { webkit },
  });
}

function handler() {
  const postMessage = vi.fn();
  return {
    postMessage,
    webkit: { messageHandlers: { chappyRoom: { postMessage } } },
  };
}

describe("native shell", () => {
  it("recognises the app's user agent only", () => {
    expect(isNativeShell(APP_AGENT)).toBe(true);
    expect(isNativeShell(SAFARI_AGENT)).toBe(false);
  });

  it("announces a room page to the app during parse", () => {
    const app = handler();
    runInline(APP_AGENT, app.webkit);
    expect(app.postMessage).toHaveBeenCalledWith({
      boot: "starting",
      epoch: 0,
    });
    const safari = handler();
    runInline(SAFARI_AGENT, safari.webkit);
    expect(safari.postMessage).not.toHaveBeenCalled();
  });

  it("never throws without the app's handler", () => {
    expect(() => runInline(APP_AGENT)).not.toThrow();
    expect(() => runInline(APP_AGENT, { messageHandlers: {} })).not.toThrow();
  });

  it("reports each step of the load once and stops when the boot settles", () => {
    const app = handler();
    const frames: (() => void)[] = [];
    vi.stubGlobal("window", {
      webkit: app.webkit,
      requestAnimationFrame: (step: () => void) => frames.push(step),
    });
    const steps = [
      { loading: "assets", loaded: 0.1 },
      { loading: "assets", loaded: 0.101 },
      { loading: "assets", loaded: 0.5 },
      { loading: "firstFrame", loaded: 0.5 },
      null,
    ] as const;
    let index = 0;
    try {
      reportNativeShellLoading(() => steps[index++] ?? null);
      while (frames.length) frames.shift()!();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(index).toBe(steps.length);
    expect(app.postMessage.mock.calls).toEqual([
      [{ loading: "assets", loaded: 0.1 }],
      [{ loading: "assets", loaded: 0.5 }],
      [{ loading: "firstFrame", loaded: 0.5 }],
    ]);
  });

  it("tells the app why a fallback has no room, so it can reload a failed boot", () => {
    const target = globalThis as typeof globalThis & { window?: unknown };
    const saved = target.window;
    try {
      const app = handler();
      Object.defineProperty(globalThis, "window", {
        value: { webkit: app.webkit },
        configurable: true,
      });
      tellNativeShell("fallback", 1, "hang");
      tellNativeShell("fallback", 2);
      tellNativeShell("live", 3);
      expect(app.postMessage.mock.calls).toEqual([
        [{ boot: "fallback", epoch: 1, failure: "hang" }],
        [{ boot: "fallback", epoch: 2 }],
        [{ boot: "live", epoch: 3 }],
      ]);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: saved,
        configurable: true,
      });
    }
  });

  it("offers the Home tab's travel to the app only, until unmounted", () => {
    const target = globalThis as typeof globalThis & {
      window?: { chappyRoomHome?: () => boolean };
      navigator?: { userAgent: string };
    };
    const saved = { window: target.window, navigator: target.navigator };
    try {
      const travel = vi.fn(() => true);
      const fakeWindow: { chappyRoomHome?: () => boolean } = {};
      Object.defineProperty(globalThis, "window", {
        value: fakeWindow,
        configurable: true,
      });
      Object.defineProperty(globalThis, "navigator", {
        value: { userAgent: SAFARI_AGENT },
        configurable: true,
      });
      installNativeHomeTravel(travel)();
      expect(fakeWindow.chappyRoomHome).toBeUndefined();

      Object.defineProperty(globalThis, "navigator", {
        value: { userAgent: APP_AGENT },
        configurable: true,
      });
      const uninstall = installNativeHomeTravel(travel);
      expect(fakeWindow.chappyRoomHome?.()).toBe(true);
      expect(travel).toHaveBeenCalledOnce();
      uninstall();
      expect(fakeWindow.chappyRoomHome).toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: saved.window,
        configurable: true,
      });
      Object.defineProperty(globalThis, "navigator", {
        value: saved.navigator,
        configurable: true,
      });
    }
  });
});

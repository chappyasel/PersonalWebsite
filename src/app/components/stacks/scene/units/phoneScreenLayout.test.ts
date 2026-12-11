import { describe, expect, it } from "vitest";

import {
  IPHONE_18_PRO_SCREEN,
  PHONE_SCREEN_ASPECT,
  type PhoneScreenPainter,
  paintPhoneScreen,
  phoneScreenLayout,
} from "./phoneScreenLayout";

describe("phone screen layout", () => {
  it("keeps the iPhone 18 Pro panel's proportions at any texture width", () => {
    const layout = phoneScreenLayout(512);
    expect(layout.height).toBe(Math.round(512 * PHONE_SCREEN_ASPECT));
    expect(layout.height / layout.width).toBeCloseTo(874 / 402, 2);
    const scale = 512 / IPHONE_18_PRO_SCREEN.widthPt;
    expect(layout.corner).toBeCloseTo(62 * scale, 6);
  });

  it("centres the 18 Pro's Dynamic Island as a pill 14 pt below the top", () => {
    const layout = phoneScreenLayout(402);
    expect(layout.island).toEqual({
      x: (402 - 95) / 2,
      y: 14,
      width: 95,
      height: 37,
    });
    expect(layout.island.x + layout.island.width / 2).toBe(402 / 2);
  });
});

describe("phone screen painter", () => {
  function recorder() {
    const calls: string[] = [];
    const ctx = {
      fillStyle: "" as string,
      clearRect: () => calls.push("clear"),
      save: () => calls.push("save"),
      restore: () => calls.push("restore"),
      beginPath: () => calls.push("begin"),
      roundRect: (x: number, y: number, w: number, h: number, r: number) =>
        calls.push(`round ${x},${y},${w},${h},${r}`),
      clip: () => calls.push("clip"),
      fill: () => calls.push(`fill ${ctx.fillStyle}`),
      drawImage: () => calls.push("image"),
    };
    return { ctx: ctx as unknown as PhoneScreenPainter, calls };
  }

  it("clips the picture to the corners, then paints the island over it", () => {
    const layout = phoneScreenLayout(402);
    const { ctx, calls } = recorder();
    paintPhoneScreen(ctx, {} as CanvasImageSource, layout);
    expect(calls).toEqual([
      "clear",
      "save",
      "begin",
      "round 0,0,402,874,62",
      "clip",
      "image",
      "begin",
      "round 153.5,14,95,37,18.5",
      "fill #000000",
      "restore",
    ]);
  });

  it("leaves the panel black before the picture arrives", () => {
    const layout = phoneScreenLayout(402);
    const { ctx, calls } = recorder();
    paintPhoneScreen(ctx, null, layout);
    expect(calls).not.toContain("image");
    expect(calls.filter((c) => c === "fill #000000")).toHaveLength(2);
  });
});

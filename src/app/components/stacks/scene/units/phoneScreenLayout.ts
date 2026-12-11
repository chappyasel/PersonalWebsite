// The phone's display, in the iPhone 18 Pro's own proportions: 1206 × 2622
// px, the 402 × 874 pt grid at 3x, on a 66.57 × 144.73 mm active area (Apple's
// dimensional drawing). The screenshots are simulator captures of other sizes,
// within half a percent of that aspect, so they fill the panel as they are.
//
// A screenshot carries the status bar but not the Dynamic Island: the island is a
// hole in the panel, so a screenshot never shows it. Putting the picture on a
// screen means painting the island back in, at the size and place the panel
// has it, and clipping the corners the way the glass does. Everything below
// is in points of that grid, scaled to whatever texture width the scene asks
// for, so the geometry cannot drift from the device it describes.

export const IPHONE_18_PRO_SCREEN = {
  widthPt: 402,
  heightPt: 874,
  /** Display corner radius: the body's corner (3.80 in at the diagonal, a
   * 13 mm round) taken 2.64 in to the active area, 10.3 mm. */
  cornerPt: 62,
  /** The Dynamic Island: a centred pill with fully round ends, 15.68 × 6.07
   * mm centred 7.99 mm below the top of the phone (detail M), which is 5.35
   * mm below the top of the active area. */
  island: { widthPt: 95, heightPt: 37, topPt: 14 },
} as const;

/** Held up, the phone fills a good third of a retina viewport; 512 read as
 * soft there ("too low res"). 1024 is the 402 pt grid at 2.5x. */
export const PHONE_SCREEN_TEXTURE_WIDTH = 1024;

export type PhoneScreenLayout = {
  width: number;
  height: number;
  corner: number;
  island: { x: number; y: number; width: number; height: number };
};

export function phoneScreenLayout(
  width = PHONE_SCREEN_TEXTURE_WIDTH,
  device = IPHONE_18_PRO_SCREEN,
): PhoneScreenLayout {
  const scale = width / device.widthPt;
  return {
    width,
    height: Math.round(device.heightPt * scale),
    corner: device.cornerPt * scale,
    island: {
      x: ((device.widthPt - device.island.widthPt) / 2) * scale,
      y: device.island.topPt * scale,
      width: device.island.widthPt * scale,
      height: device.island.heightPt * scale,
    },
  };
}

/** Display aspect, height over width, for the quad the texture lands on. */
export const PHONE_SCREEN_ASPECT =
  IPHONE_18_PRO_SCREEN.heightPt / IPHONE_18_PRO_SCREEN.widthPt;

export type PhoneScreenPainter = Pick<
  CanvasRenderingContext2D,
  | "clearRect"
  | "save"
  | "restore"
  | "beginPath"
  | "roundRect"
  | "clip"
  | "fill"
  | "drawImage"
> & { fillStyle: CanvasRenderingContext2D["fillStyle"] };

/** The picture clipped to the panel's corners, the island painted over it.
 * Without a picture the panel is simply off: black glass, same corners. */
export function paintPhoneScreen(
  ctx: PhoneScreenPainter,
  image: CanvasImageSource | null,
  layout: PhoneScreenLayout,
) {
  const { width, height, corner, island } = layout;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, corner);
  ctx.clip();
  if (image) ctx.drawImage(image, 0, 0, width, height);
  else {
    ctx.fillStyle = "#000000";
    ctx.fill();
  }
  ctx.fillStyle = "#000000";
  ctx.beginPath();
  ctx.roundRect(
    island.x,
    island.y,
    island.width,
    island.height,
    island.height / 2,
  );
  ctx.fill();
  ctx.restore();
}

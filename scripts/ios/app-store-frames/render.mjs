// Composes the App Store screenshots from raw simulator captures: a caption in
// Georgia Pro over a sky, the capture in an iPhone bezel, and the site's SF
// skyline along the horizon. The frames run through a day, dawn to night, as
// the Daylight pages do.
//
// Usage: node scripts/ios/app-store-frames/render.mjs --raw <dir> --out <dir> [--only <id>]
// <dir> holds `<screen>.png`, or an xcresult attachment export whose
// manifest.json names each file (AppStoreScreenshotsTests' names).
// The layout is after the Weightlifting App's screenshots/render.mjs.
import {
  SKYLINE_HEIGHT,
  SKYLINE_NIGHT,
  SKYLINE_SHAPES,
  SKYLINE_WIDTH,
} from "../../../src/components/daylight/skylineGeometry.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({
  options: {
    raw: { type: "string" },
    out: { type: "string" },
    only: { type: "string" },
  },
});
if (!args.raw || !args.out) throw new Error("--raw and --out are required");

const config = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));
// The night scene's lights, as src/lib/og/daylight.tsx NIGHT measures them.
const NIGHT = config.night;
const dataURL = (path) =>
  `data:image/png;base64,${readFileSync(path).toString("base64")}`;

// An xcresult export names files by UUID; its manifest has the test's names.
function rawPaths(dir) {
  const paths = {};
  const manifest = join(dir, "manifest.json");
  if (existsSync(manifest)) {
    for (const test of JSON.parse(readFileSync(manifest, "utf8"))) {
      for (const shot of test.attachments) {
        const name = shot.suggestedHumanReadableName.replace(
          /_\d+_[0-9A-F-]+\.png$/,
          "",
        );
        paths[name] = join(dir, shot.exportedFileName);
      }
    }
  }
  return (name) => paths[name] ?? join(dir, `${name}.png`);
}
const raw = rawPaths(args.raw);

const fontDir = join(homedir(), "Library/Fonts");
const fonts = `
@font-face { font-family: Title; src: url("${pathToFileURL(join(fontDir, "GeorgiaPro-SemiBold.ttf")).href}"); }
@font-face { font-family: Subtitle; src: url("${pathToFileURL(join(fontDir, "GeorgiaPro-Regular.ttf")).href}"); }
html, body { margin: 0; }`;

// The skyline strip from skylineGeometry.ts, one paint, with the bridge in its
// own color and, at night, the lit windows, beacons and deck lamps.
function skylineSVG(sky) {
  const bridge = sky.lights ? NIGHT.ggb : "#b74727";
  const shapes = SKYLINE_SHAPES.map((shape) => {
    const fill = shape.tone === "ggb" ? bridge : sky.land;
    const opacity = shape.opacity ?? 1;
    if (shape.kind === "fill")
      return `<path d="${shape.d}" fill="${fill}" fill-opacity="${opacity}"/>`;
    if (shape.kind === "rect") {
      return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${fill}" fill-opacity="${opacity}"/>`;
    }
    return `<path d="${shape.d}" fill="none" stroke="${fill}" stroke-width="${shape.width}" stroke-opacity="${opacity}"/>`;
  });
  const lights = !sky.lights
    ? []
    : SKYLINE_NIGHT.map((shape) => {
        if (shape.kind === "rect") {
          const color = shape.tone === "crown" ? NIGHT.crown : NIGHT.window;
          return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${color}"/>`;
        }
        if (shape.kind === "dot") {
          const color = shape.tone === "beacon" ? NIGHT.beacon : NIGHT.window;
          return `<circle cx="${shape.x}" cy="${shape.y}" r="${shape.r}" fill="${color}"/>`;
        }
        return `<path d="${shape.d}" fill="none" stroke="${NIGHT.lamp}" stroke-width="${shape.width}"/>`;
      });
  return `<svg class="skyline" viewBox="0 0 ${SKYLINE_WIDTH} ${SKYLINE_HEIGHT}" preserveAspectRatio="none">${shapes.join("")}${lights.join("")}</svg>`;
}

function box({ x, y, width, height }) {
  return `left:${x}px;top:${y}px;width:${width}px;height:${height}px;`;
}

function html(frame) {
  const [width, height] = config.canvas;
  const { bezel, layout, text, skyline } = config;
  const sky = config.skies[frame.sky];
  const scale = layout.screenWidth / bezel.screen.width;
  const screen = {
    x: (width - layout.screenWidth) / 2,
    y: layout.screenTop,
    width: layout.screenWidth,
    height: bezel.screen.height * scale,
  };
  const art = {
    x: screen.x - bezel.screen.x * scale,
    y: screen.y - bezel.screen.y * scale,
  };
  const stripHeight = (skyline.width * SKYLINE_HEIGHT) / SKYLINE_WIDTH;
  return `<!doctype html><html><head><style>${fonts}
.canvas { position: relative; overflow: hidden; width: ${width}px; height: ${height}px;
  background: linear-gradient(180deg, ${sky.top} 0%, ${sky.mid} 58%, ${sky.low} 100%); }
.canvas > *, .device > * { position: absolute; }
.skyline { left: ${skyline.left}px; bottom: ${skyline.bottom}px; width: ${skyline.width}px;
  height: ${stripHeight}px; }
.caption { left: ${(width - text.width) / 2}px; top: ${text.top}px; width: ${text.width}px;
  text-align: center; color: #fff; }
.title { font-family: Title; font-size: ${text.title}px; line-height: 1.08;
  letter-spacing: -0.01em; }
.subtitle { font-family: Subtitle; font-size: ${text.subtitle}px; line-height: 1.25;
  margin-top: ${text.subtitle * 0.45}px; opacity: 0.86; }
.device { left: 0; top: 0; width: ${width}px; height: ${height}px;
  filter: drop-shadow(0 ${30 * scale}px ${80 * scale}px rgb(0 0 0 / 0.35)); }
.screen { ${box(screen)} overflow: hidden;
  mask-image: url("${dataURL(join(here, bezel.mask))}"); mask-size: 100% 100%; }
.screen img { width: 100%; height: 100%; }
.bezel { left: ${art.x}px; top: ${art.y}px; transform-origin: 0 0; transform: scale(${scale}); }
</style></head><body><div class="canvas">
${skylineSVG(sky)}
<div class="caption"><div class="title">${frame.title}</div>
<div class="subtitle">${frame.subtitle}</div></div>
<div class="device"><div class="screen"><img src="${dataURL(raw(frame.screen))}"></div>
<img class="bezel" src="${dataURL(join(here, bezel.src))}"></div>
</div></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: config.canvas[0], height: config.canvas[1] },
  deviceScaleFactor: 1,
});
mkdirSync(args.out, { recursive: true });
for (const frame of config.frames) {
  if (args.only && frame.id !== args.only) continue;
  if (!existsSync(raw(frame.screen))) {
    console.warn(`skipped ${frame.id}: no capture named ${frame.screen}`);
    continue;
  }
  // A file:// page can load the local fonts; setContent pages cannot.
  const source = resolve(args.out, `${frame.id}.html`);
  writeFileSync(source, html(frame));
  await page.goto(pathToFileURL(source).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const path = join(args.out, `${frame.id}.png`);
  // App Store Connect refuses screenshots with an alpha channel.
  await page.locator(".canvas").screenshot({ path, omitBackground: false });
  console.log(path);
}
await browser.close();

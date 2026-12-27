// Capture the 3D room's own sky, skyline and meadow, without shelves or
// anything that drifts, as the stills behind the 2D shelves.
//
//   pnpm generate:room-scenery [--origin URL] [--only <regex>]
//
// Writes public/images/stacks/scenery/<stop>-<theme>-<shape>.avif. Each stop
// has its own still because the camera stands somewhere else at each shelf, so
// opening 3D changes the shelf and not the view behind it. The shapes match
// the media queries in src/app/components/stacks/illustration/sceneryStills.ts.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, "public/images/stacks/scenery");
const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : process.argv[index + 1];
};
const origin = option("origin", "https://www.chappyasel.com");
const only = new RegExp(option("only", "."));

const STOPS = {
  about: "/",
  books: "/#books",
  golf: "/#golf",
  weightlifting: "/#weightlifting",
  systems: "/#systems",
  projects: "/#projects",
  musings: "/#musings",
  talks: "/#talks",
};
// The room's camera holds its vertical angle within each shape, so one still
// per shape covers every window in it with a center crop.
const SHAPES = {
  desktop: { viewport: { width: 2160, height: 900 }, scale: 1.25 },
  landscape: { viewport: { width: 1180, height: 820 }, scale: 1.25, touch: true },
  portrait: { viewport: { width: 820, height: 1180 }, scale: 1.25, touch: true },
  phone: { viewport: { width: 412, height: 844 }, scale: 2, touch: true },
};
/** Share of the frame, from the top, that is open sky in every shape. */
const SKY = 0.27;
const FRAMES = 5;

const median = (values) => values.sort((a, b) => a - b)[values.length >> 1];

/** Shooting stars, satellites and birds cross the sky. Taking each sky pixel's
 * median over a few seconds leaves them out. The grass keeps one frame, so it
 * stays sharp. */
async function stillSky(frames) {
  const raw = await Promise.all(
    frames.map((frame) => sharp(frame).removeAlpha().raw().toBuffer({ resolveWithObject: true })),
  );
  const { width, height } = raw[0].info;
  const result = Buffer.from(raw[0].data);
  const end = Math.floor(height * SKY) * width * 3;
  for (let i = 0; i < end; i++) result[i] = median(raw.map(({ data }) => data[i]));
  return sharp(result, { raw: { width, height, channels: 3 } });
}

/** Runs in the page: hide every shelf and every drifting thing. Golf keeps its
 * flag, which stands on the green in the meadow though Training's shelf owns
 * it. */
function hideResidents(keepFlag) {
  const unitOf = (object) =>
    object && (/^room-unit:/.test(object.name) || unitOf(object.parent));
  const scene = window.__scenes.find((s) => s.isScene && s.getObjectByName("room-unit:0"));
  const hidden = [];
  const kept = new Set();
  if (keepFlag) {
    let flag;
    scene.traverse((object) => {
      if (object.name.includes("Flag_of_Portugal")) flag ??= object;
    });
    if (!flag) throw new Error("the golf flag isn't in the scene");
    // Up to the group that also holds the pole, and that group's contents.
    let pole = flag;
    while (!pole.children.some((child) => child.geometry?.type === "CylinderGeometry"))
      pole = pole.parent;
    pole.traverse((object) => kept.add(object));
    for (let parent = pole.parent; parent; parent = parent.parent) kept.add(parent);
  }
  scene.traverse((object) => {
    let parent = object.parent;
    while (parent && parent.name !== "meadow-geometry") parent = parent.parent;
    const drifting = object.isPoints || (object.isInstancedMesh && !parent);
    if (kept.has(object)) return;
    // Beside the flag's own ancestors, the rest of its shelf goes too.
    const besideFlag = kept.has(object.parent) && object.parent !== scene && unitOf(object);
    if (besideFlag || drifting || /^room-unit:|monstera|^butterfly:|^insect|^sky:jasper/.test(object.name))
      hidden.push(object);
  });
  // Frozen rather than set once, because the room's own loop shows them again.
  for (const object of hidden)
    Object.defineProperty(object, "visible", {
      get: () => false,
      set: () => undefined,
    });
  return hidden.length;
}

async function capture(browser, stop, theme, shape) {
  const { viewport, scale, touch = false } = SHAPES[shape];
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    colorScheme: theme,
    isMobile: touch,
    hasTouch: touch,
  });
  const page = await context.newPage();
  await page.addInitScript((value) => {
    localStorage.setItem("theme", value);
    window.__scenes = [];
    const devtools = new EventTarget();
    devtools.addEventListener("observe", (event) => window.__scenes.push(event.detail));
    window.__THREE_DEVTOOLS__ = devtools;
  }, theme);
  await page.goto(origin + STOPS[stop], { waitUntil: "domcontentloaded" });
  await page.waitForSelector('html[data-world="ready"]', { state: "attached", timeout: 60000 });
  await page.waitForTimeout(3500);
  const hidden = await page.evaluate(hideResidents, stop === "golf");
  await page.addStyleTag({
    content:
      "body *{visibility:hidden!important} canvas,.stacks-world-shell:has(canvas){visibility:visible!important}",
  });
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    await page.waitForTimeout(700);
    frames.push(await page.screenshot());
  }
  await context.close();
  const name = `${stop}-${theme}-${shape}.avif`;
  const { size } = await (await stillSky(frames))
    .avif({ quality: 45, effort: 6 })
    .toFile(path.join(out, name));
  console.log(name, `${(size / 1024).toFixed(0)} KB`, `${hidden} hidden`);
}

mkdirSync(out, { recursive: true });
const jobs = Object.keys(STOPS)
  .flatMap((stop) =>
    ["light", "dark"].flatMap((theme) => Object.keys(SHAPES).map((shape) => [stop, theme, shape])),
  )
  .filter((job) => only.test(job.join("-")));
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=metal"],
});
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    while (jobs.length) await capture(browser, ...jobs.shift());
  }),
);
await browser.close();

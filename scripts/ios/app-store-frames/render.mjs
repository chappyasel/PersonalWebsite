// Composes the App Store screenshots and the listing's header: a caption over
// a shelf of the 3D room, day to night, with the app's own screen in an iPhone
// bezel under it. The first frame is the room alone.
//
// Usage: node scripts/ios/app-store-frames/render.mjs --art <dir> --raw <dir> --out <dir>
//   [--only <id>] (a frame's id, or `header`)
// <art> holds room-art.mjs's renders. <raw> holds `light/` and `dark/`, each
// with `<screen>.png` or an xcresult attachment export whose manifest.json
// names each file (AppStoreScreenshotsTests' names).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({
  options: {
    art: { type: "string" },
    raw: { type: "string" },
    out: { type: "string" },
    only: { type: "string" },
  },
});
if (!args.art || !args.raw || !args.out)
  throw new Error("--art, --raw and --out are required");

const config = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));
const { bezel, layout, text } = config;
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
const looks = {
  light: rawPaths(join(args.raw, "light")),
  dark: rawPaths(join(args.raw, "dark")),
};
const raw = (screen) => {
  const [look, name] = screen.split("/");
  return looks[look](name);
};
const art = (name) => join(args.art, `${name}.png`);

// Embedded, so a missing font fails here rather than rendering a fallback.
const font = (file) =>
  `data:font/ttf;base64,${readFileSync(join(here, "../../../src/fonts", file)).toString("base64")}`;
const fonts = `
@font-face { font-family: Title; src: url("${font("GeorgiaPro-SemiBold.ttf")}"); }
@font-face { font-family: Subtitle; src: url("${font("GeorgiaPro-Regular.ttf")}"); }
html, body { margin: 0; }
.canvas { position: relative; overflow: hidden; }
.canvas > *, .device > * { position: absolute; }
.caption { text-align: center; color: #fff; }
.title { font-family: Title; line-height: 1.06; letter-spacing: -0.012em; text-wrap: balance; }
.subtitle { font-family: Subtitle; line-height: 1.28; text-wrap: balance; }`;

/** The capture in its bezel, its screen `width` wide with its corner at x, y. */
function phone({ screen, left, top, width, turn = 0 }) {
  const scale = width / bezel.screen.width;
  const height = bezel.screen.height * scale;
  return `<div class="device" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;transform:rotate(${turn}deg);filter:drop-shadow(0 ${40 * scale}px ${70 * scale}px rgb(0 0 0 / 0.45))">
<div style="inset:0;overflow:hidden;mask-image:url('${dataURL(join(here, bezel.mask))}');mask-size:100% 100%"><img src="${dataURL(raw(screen))}" style="width:100%;display:block"></div>
<img src="${dataURL(join(here, bezel.src))}" style="left:${-bezel.screen.x * scale}px;top:${-bezel.screen.y * scale}px;transform-origin:0 0;transform:scale(${scale})"></div>`;
}

const page = ([width, height], body) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${fonts}</style></head><body><div class="canvas" style="width:${width}px;height:${height}px">${body}</div></body></html>`;

/** The shelf's render with the stars taken out from under the caption, where
 * one beside a letter reads as a comma or a period. */
async function clearCaption(frame) {
  const picture = sharp(art(frame.art));
  const { width } = await picture.metadata();
  const scale = width / config.canvas[0];
  const region = {
    left: Math.round(((config.canvas[0] - text.width) / 2) * scale),
    top: Math.round(text.top * scale),
    width: Math.round(text.width * scale),
    height: Math.round(text.title * 2.4 * scale),
  };
  // A median drops specks smaller than its window and keeps the gradient.
  const sky = await sharp(art(frame.art)).extract(region).median(31).toBuffer();
  const cleared = await picture
    .composite([{ input: sky, left: region.left, top: region.top }])
    .png()
    .toBuffer();
  return `data:image/png;base64,${cleared.toString("base64")}`;
}

function room(source, { left, top, width }) {
  const picture = `<img src="${source}" style="left:${left}px;top:${top}px;width:${width}px">`;
  if (top <= 0) return picture;
  // The render starts below the frame's top edge, so its sky is mirrored above.
  const height = (width * bezel.screen.height) / bezel.screen.width;
  return `<img src="${source}" style="left:${left}px;top:${top - height + 1}px;width:${width}px;transform:scaleY(-1)">${picture}`;
}

const frameHTML = async (frame) =>
  page(
    config.canvas,
    `${room(frame.artBox ? dataURL(art(frame.art)) : await clearCaption(frame), frame.artBox ?? { left: 0, top: 0, width: config.canvas[0] })}
${frame.screen ? phone({ screen: frame.screen, left: (config.canvas[0] - layout.screenWidth) / 2, top: layout.screenTop, width: layout.screenWidth }) : ""}
<div class="caption" style="left:${(config.canvas[0] - text.width) / 2}px;top:${text.top}px;width:${text.width}px">
<div class="title" style="font-size:${text.title}px">${frame.title}</div>
<div class="subtitle" style="font-size:${text.subtitle}px;margin-top:${text.subtitle * 0.54}px">${frame.subtitle}</div></div>`,
  );

const headerHTML = ({
  canvas,
  art: name,
  artBox,
  phones,
  title,
  titleTop,
  titleSize,
}) =>
  page(
    canvas,
    `${room(dataURL(art(name)), artBox)}${phones.map(phone).join("")}
<div class="caption title" style="left:0;top:${titleTop}px;width:${canvas[0]}px;font-size:${titleSize}px">${title}</div>`,
  );

const jobs = [
  ...config.frames.map((frame) => ({
    id: frame.id,
    canvas: config.canvas,
    art: frame.art,
    screens: frame.screen ? [frame.screen] : [],
    html: () => frameHTML(frame),
  })),
  {
    id: "header",
    canvas: config.header.canvas,
    art: config.header.art,
    screens: config.header.phones.map(({ screen }) => screen),
    html: () => headerHTML(config.header),
  },
].filter(({ id }) => !args.only || id === args.only);
if (!jobs.length) throw new Error(`no frame with id ${args.only}`);

// A listing with a frame missing or wrong is a wrong listing: stop before
// writing any. A capture must be a PNG at the bezel's screen size, read from
// its IHDR chunk.
function pngSize(path) {
  if (!existsSync(path)) throw new Error(`${path} is missing`);
  const png = readFileSync(path);
  const signature = "89504e470d0a1a0a";
  if (png.length < 24 || png.subarray(0, 8).toString("hex") !== signature)
    throw new Error(`${path} isn't a PNG`);
  // A cut-off PNG still decodes, drawing only its top: it must end in IEND.
  if (png.subarray(-8, -4).toString("latin1") !== "IEND")
    throw new Error(`${path} is cut off (no IEND chunk)`);
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}
for (const job of jobs) {
  pngSize(art(job.art));
  for (const screen of job.screens) {
    const size = pngSize(raw(screen));
    const { width, height } = bezel.screen;
    if (size[0] !== width || size[1] !== height)
      throw new Error(
        `${raw(screen)} is ${size.join("×")}, not ${width}×${height}`,
      );
  }
}

const browser = await chromium.launch();
mkdirSync(args.out, { recursive: true });
for (const job of jobs) {
  const view = await browser.newPage({
    viewport: { width: job.canvas[0], height: job.canvas[1] },
    deviceScaleFactor: 1,
  });
  const source = resolve(args.out, `${job.id}.html`);
  writeFileSync(source, await job.html());
  await view.goto(pathToFileURL(source).href, { waitUntil: "load" });
  const loaded = await view.evaluate(async () => {
    const faces = ["12px Title", "12px Subtitle"];
    await Promise.all(faces.map((face) => document.fonts.load(face)));
    return faces.every((face) => document.fonts.check(face));
  });
  if (!loaded) throw new Error(`frame ${job.id}: Georgia Pro didn't load`);
  // The load event fires even when an image fails, so decode each one.
  const broken = await view.evaluate(async () => {
    const results = await Promise.allSettled(
      [...document.images].map((image) => image.decode()),
    );
    return results.filter((result) => result.status === "rejected").length;
  });
  if (broken)
    throw new Error(`frame ${job.id}: ${broken} image(s) didn't decode`);
  const path = join(args.out, `${job.id}.png`);
  // App Store Connect refuses screenshots with an alpha channel.
  await view.locator(".canvas").screenshot({ path, omitBackground: false });
  console.log(path);
  await view.close();
}
await browser.close();

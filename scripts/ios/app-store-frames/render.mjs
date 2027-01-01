// Composes the App Store screenshots and the listing's header: a shelf of the
// 3D room, day to night, with the app's own screen in an iPhone bezel under it.
// The first frame is the room alone. A frame's title is its section's icon and
// plain name, or nothing: the owner found the selling lines cringe
// (2026-12-27). Each shelf is centered between the title and the phone from its
// edges in config.json, so nothing behind it moves it. The iPhone Duo has its
// own wide set of frames, `duo` in config.json.
//
// Usage: node scripts/ios/app-store-frames/render.mjs --art <dir> --raw <dir> --out <dir>
//   [--only <id>] (a frame's id, `duo` or `header`)
// Without --only it writes the iPhone's six frames and the header.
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

/** A capture as a data URL, upright and at the bezel's screen size. The Duo's
 * open screen comes out of XCTest on its side, marked with the turn, and a
 * pixel short each way. */
async function capture(screen, { screen: { width, height } }) {
  const upright = await sharp(raw(screen)).rotate().toBuffer();
  const png = await sharp(upright)
    .resize(width, height, { fit: "fill" })
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

// Embedded, so a missing font fails here rather than rendering a fallback.
const titleFont = `data:font/ttf;base64,${readFileSync(join(here, "../../../src/fonts/GeorgiaPro-SemiBold.ttf")).toString("base64")}`;
const css = `
@font-face { font-family: Title; src: url("${titleFont}"); }
html, body { margin: 0; }
.canvas { position: relative; overflow: hidden; }
.canvas > *, .device > * { position: absolute; }
.title { left: 0; width: 100%; text-align: center; color: #fff; font-family: Title; line-height: 1.06; letter-spacing: -0.012em; }`;

/** Over a scrolled capture, whose page runs behind the clock: the status bar
 * from a capture of the same screen before it scrolled, solid down to `solid`
 * and faded out by `clear` so the page's card has no cut edge. */
async function statusBar(bezel, screen, scale) {
  const { from, solid, clear } = config.statusBars[screen] ?? {};
  if (!from) return "";
  const mask = `linear-gradient(#000 ${solid * scale}px,transparent ${clear * scale}px)`;
  return `<img src="${await capture(from, bezel)}" style="position:absolute;left:0;top:0;width:100%;mask-image:${mask}">`;
}

/** The capture in its bezel, its screen `width` wide with its corner at x, y. */
async function phone(bezel, { screen, left, top, width, turn = 0 }) {
  const scale = width / bezel.screen.width;
  const height = bezel.screen.height * scale;
  return `<div class="device" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;transform:rotate(${turn}deg);filter:drop-shadow(0 ${40 * scale}px ${70 * scale}px rgb(0 0 0 / 0.45))">
<div style="inset:0;overflow:hidden;mask-image:url('${dataURL(join(here, bezel.mask))}');mask-size:100% 100%"><img src="${await capture(screen, bezel)}" style="width:100%;display:block">${await statusBar(bezel, screen, scale)}</div>
<img src="${dataURL(join(here, bezel.src))}" style="left:${-bezel.screen.x * scale}px;top:${-bezel.screen.y * scale}px;transform-origin:0 0;transform:scale(${scale})"></div>`;
}

const page = ([width, height], body) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div class="canvas" style="width:${width}px;height:${height}px">${body}</div></body></html>`;

function room(source, { left, top, width, height }) {
  const picture = `<img src="${source}" style="left:${left}px;top:${top}px;width:${width}px">`;
  if (top <= 0) return picture;
  // The render starts below the frame's top edge, so its sky is mirrored above.
  return `<img src="${source}" style="left:${left}px;top:${top - height + 1}px;width:${width}px;transform:scaleY(-1)">${picture}`;
}

/** The section's icon in the app, in the title's white. */
function glyph(name, { size }) {
  if (!name) return "";
  const asset = `ph.${name}.bold`;
  // One the app doesn't have is in icons/.
  const own = join(here, `icons/${asset}.svg`);
  const inApp = `../../../ios/Chappy/Assets.xcassets/Phosphor/${asset}.imageset/${asset}.svg`;
  const svg = readFileSync(existsSync(own) ? own : join(here, inApp), "utf8");
  return svg
    .replace(/ (width|height)="[^"]*"/g, "")
    .replace(/fill="[^"]*"/, 'fill="#fff"')
    .replace(
      "<svg",
      `<svg style="width:${size * 0.82}px;margin-right:${size * 0.12}px;vertical-align:${-size * 0.1}px"`,
    );
}

const caption = (title, place, icon) =>
  title
    ? `<div class="title" style="top:${place.top}px;font-size:${place.size}px">${glyph(icon, place)}${title}</div>`
    : "";

/** Where the render goes so its shelf is `layout.shelfWidth` wide and sits
 * midway between the title, or the frame's top edge, and the phone. A phone
 * shown whole covers its shelf, which stays at `layout.shelfMiddle`. */
function shelfBox({ canvas, layout, text }, { art: name, screen, title }) {
  const { shelf, viewport } = config.art[name];
  const scale = layout.shelfWidth / (shelf.right - shelf.left);
  const above = title ? text.baseline : 0;
  const below = screen ? layout.phoneTop : canvas[1];
  const middle = (shelf.top + shelf.bottom) / 2;
  const at = layout.shelfMiddle ?? (above + below) / 2;
  return {
    left: Math.round(
      canvas[0] / 2 - ((shelf.left + shelf.right) / 2) * scale,
    ),
    top: Math.round(at - middle * scale),
    // The render is three pixels to a point (room-art.mjs).
    width: Math.round(viewport[0] * 3 * scale),
    height: Math.round(viewport[1] * 3 * scale),
  };
}

/** The render with the sky behind the title smoothed, where a star or a
 * butterfly beside a letter reads as a comma or a period. */
async function clearTitle({ canvas, text }, name, box) {
  const { width } = await sharp(art(name)).metadata();
  const scale = width / box.width;
  // A wide frame's scenery beside the title stays sharp.
  const across = text.width ?? canvas[0];
  const edge = (canvas[0] - across) / 2 - box.left;
  const region = {
    left: Math.max(0, Math.round(edge * scale)),
    top: Math.round((text.top - text.size * 0.4 - box.top) * scale),
    width: Math.round(across * scale) - 1,
    height: Math.round(text.size * 1.9 * scale),
  };
  // A median drops specks smaller than its window and keeps the gradient.
  const sky = await sharp(art(name)).extract(region).median(41).toBuffer();
  const cleared = await sharp(art(name))
    .composite([{ input: sky, left: region.left, top: region.top }])
    .png()
    .toBuffer();
  return `data:image/png;base64,${cleared.toString("base64")}`;
}

async function shelfRoom(set, frame) {
  const box = shelfBox(set, frame);
  const clear = frame.title && box.top < 0;
  return room(
    clear ? await clearTitle(set, frame.art, box) : dataURL(art(frame.art)),
    box,
  );
}

function framePhone({ canvas, bezel, layout }, { screen }) {
  const { screenWidth: width, screenTop: top } = layout;
  return phone(bezel, { screen, left: (canvas[0] - width) / 2, top, width });
}

const frameHTML = async (set, frame) =>
  page(
    set.canvas,
    `${await shelfRoom(set, frame)}
${frame.screen ? await framePhone(set, frame) : ""}${caption(frame.title, set.text, frame.icon)}`,
  );

const headerHTML = async ({ canvas, art: name, artBox, phones, title, text }) =>
  page(
    canvas,
    `${room(dataURL(art(name)), artBox)}${(await Promise.all(phones.map((at) => phone(config.bezel, at)))).join("")}${caption(title, text)}`,
  );

const jobs = [
  ...[config, config.duo].flatMap((set) =>
    set.frames.map((frame) => {
      // A Duo frame may show another of its screens, laid out its own way.
      const own = { ...set, ...set.poses?.[frame.pose] };
      return {
        id: frame.id,
        set: set === config.duo ? "duo" : "phone",
        canvas: own.canvas,
        art: frame.art,
        bezel: own.bezel,
        screens: frame.screen ? [frame.screen] : [],
        html: () => frameHTML(own, frame),
      };
    }),
  ),
  {
    id: "header",
    set: "phone",
    canvas: config.header.canvas,
    art: config.header.art,
    bezel: config.bezel,
    screens: config.header.phones.map(({ screen }) => screen),
    html: () => headerHTML(config.header),
  },
].filter(({ id, set }) =>
  args.only ? [id, set].includes(args.only) : set === "phone",
);
if (!jobs.length) throw new Error(`no frame with id ${args.only}`);

// A listing with a frame missing or wrong is a wrong listing: stop before
// writing any. A capture must be a PNG at the bezel's screen size, give or
// take the pixel `capture` makes up.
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
  const bars = job.screens.map((s) => config.statusBars[s]?.from);
  for (const screen of [...job.screens, ...bars.filter(Boolean)]) {
    pngSize(raw(screen));
    const { info } = await sharp(raw(screen))
      .rotate()
      .toBuffer({ resolveWithObject: true });
    const size = [info.width, info.height];
    const { width, height } = job.bezel.screen;
    if (Math.abs(size[0] - width) > 1 || Math.abs(size[1] - height) > 1)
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
    await document.fonts.load("12px Title");
    return document.fonts.check("12px Title");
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

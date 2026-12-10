// Writes the iOS app's icons from the site's own Phosphor package and brand
// marks, so the app draws the same glyphs the site does (AGENTS.md "iOS app
// parity"). Each icon becomes a template SVG image set in
// ios/Chappy/Assets.xcassets/Phosphor, named `ph.<Name>` (regular, for the
// tab bar, as the site's navigation uses outlined weights) or
// `ph.<Name>.bold` (controls, menus and search rows, as the site's books
// controls and Command palette draw them bold at 16 to 18px), plus
// `ph.<Name>.fill` for a selected control state.
//
// `ph.<Name>.duotone` is the weight the Daylight pages draw their section,
// page and callout glyphs in (SectionIcon, SiteLink, NotionCallout); a
// template image keeps the duotone's 20% layer as alpha, so one tint draws
// both tones. The `Daylight` folder holds the native Systems page's sky: the
// SF skyline's layers (skylineGeometry.ts, one template per paint) and the
// cloud tile.
//
// Run `pnpm generate:ios-icons` after changing a list below; the asset
// catalogs are committed. `--check` exits 1 when a catalog is stale.
import {
  SKYLINE_NIGHT,
  SKYLINE_SHAPES,
  SKYLINE_VIEWBOX,
} from "../../src/components/daylight/skylineGeometry.ts";
import {
  defaultTagOrder,
  getTagIconName,
} from "../../src/lib/books/tagColors.ts";
import * as Phosphor from "@phosphor-icons/react/dist/ssr";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const ROOT = new URL("../../", import.meta.url).pathname;
const ASSETS = join(ROOT, "ios/Chappy/Assets.xcassets");
const FOLDERS = ["Phosphor", "Daylight"];

/** Navigation: the tab bar's sections, in the site's outlined weight. */
const NAV = ["House", "Books", "Barbell", "Gear", "MagnifyingGlass"];
const NAV_SIZE = 24;

/** Controls, menus and search rows, bold as the site draws them. */
const CONTROLS = [
  // Books bar and menus (BookSearch, BookFilters, BookSort, ZoomOutButton,
  // SectionHeadersToggle).
  "MagnifyingGlass",
  "Tag",
  "SortAscending",
  "SortDescending",
  "DotsThree",
  "ChartBar",
  "Clock",
  "TextAa",
  "Star",
  "CalendarBlank",
  "Headphones",
  "BookOpenText",
  "Palette",
  "Notebook",
  "TextAlignLeft",
  "ArrowsClockwise",
  "BookmarkSimple",
  "List",
  "Hash",
  "GridNine",
  "SquaresFour",
  "Square",
  "ArrowsIn",
  "ArrowsOut",
  "Rows",
  "X",
  "SlidersHorizontal",
  // The routine's supplement stacks (SupplementCards).
  "Sun",
  "MoonStars",
  // Cover badges (BookCard) and the stats sheet.
  "BookOpen",
  "FileText",
  "Check",
  "CaretLeft",
  "CaretRight",
  // A book's menu (BookDetailContent, ReadNavigation, theme-toggle).
  "Link",
  "Export",
  "ArrowClockwise",
  "ArrowCounterClockwise",
  "CircleHalf",
  "Sun",
  "Moon",
  "ArrowUpRight",
  // Search rows (UniversalSearchPalette ICONS and source glyphs).
  "House",
  "Books",
  "Barbell",
  "Gear",
  "User",
  "Code",
  "PenNib",
  "DiceFive",
  "CaretDown",
  "Scales",
  // The Lifts dashboard's section headers and Add (WeightliftingDashboard,
  // StrengthProgressionChart).
  "Trophy",
  "ChartLineUp",
  "CalendarDots",
  "Plus",
  "WarningCircle",
  // The room's scene sound (SoundToggle).
  "SpeakerHigh",
  "SpeakerSlash",
  // The Systems page: a dropdown title's arrow, a "Read more" link, the
  // Sections menu (NotionToggle, RichTextRenderer, DaylightTOC).
  "ArrowRight",
  "ArrowBendRightDown",
  "ListBullets",
  // Settings' Tilt to Look (DeviceTilt).
  "DeviceRotate",
  // Settings' privacy policy row (/privacy).
  "ShieldCheck",
  // Offline reading: Settings' count and the saved notes' banner.
  "CloudCheck",
  "CloudSlash",
  // Home's room card: each unit's title (stacks/data.ts UNITS) and the
  // collapsed pill's caret (PlacardLayer).
  "MicrophoneStage", "CaretUp",
  // Glass the app draws natively over the room (data-glass-icon, see
  // src/lib/ios/nativeGlass.ts): the photo viewer, captions and labels.
  "X", "ArrowLeft", "ArrowRight", "ArrowUpRight", "ArrowSquareOut",
  "ArrowsOut", "ArrowClockwise", "WarningCircle",
  // Each tag's badge icon (tagColors.ts), in the Filters menu's Tags list,
  // and the fallback for a tag the curated list lacks.
  ...defaultTagOrder.map(getTagIconName), "Book",
];
const CONTROL_SIZE = 18;

/** The Daylight pages' glyphs, duotone as SectionIcon draws them: the
 * Systems page's sections and layers (sectionIcons.tsx), the site pages a
 * link can name (SitePageHoverCard SITE_PAGE_GLYPH), and the callout icons
 * (NotionCallout). SystemsParityTests fails when the manifest names one this
 * list lacks. */
const DUOTONE = [
  "MapTrifold",
  "Stack",
  "Scales",
  "Lightbulb",
  "Books",
  "Wall",
  "Compass",
  "CalendarCheck",
  "RocketLaunch",
  "ChatsCircle",
  "FolderOpen",
  "Wrench",
  "Gear",
  "BookOpenText",
  "SunHorizon",
  "Barbell",
  "Warning",
  "PushPin",
  "Info",
  // The manual's and the routine's sections, on their cards and pages.
  "Alarm",
  "Sun",
  "MoonStars",
  "Pill",
  "Pulse",
  "Coffee",
  "Moon",
  "ArrowsClockwise",
  "Dna",
  "Handshake",
  "Megaphone",
  "ChatCircleText",
];
const DUOTONE_SIZE = 22;

/** Selected control states, filled as AGENTS.md allows. */
const FILLED = ["SlidersHorizontal"];

/** The site's brand marks (public/images/brands), drawn like controls. */
const BRANDS = ["audible", "notion"];

function phosphorSvg(name, weight, size) {
  const Icon = Phosphor[`${name}Icon`];
  if (!Icon) throw new Error(`No Phosphor icon named ${name}`);
  return renderToStaticMarkup(
    React.createElement(Icon, { weight, size }),
  ).replace('fill="currentColor"', 'fill="#000000"');
}

/** A brand mark fitted inside a size-by-size box, keeping its shape. */
function brandSvg(name, size) {
  const svg = readFileSync(
    join(ROOT, `public/images/brands/${name}.svg`),
    "utf8",
  ).trim();
  const [, , w, h] = svg
    .match(/viewBox="([^"]+)"/)[1]
    .split(/\s+/)
    .map(Number);
  const scale = size / Math.max(w, h);
  const width = +(w * scale).toFixed(2);
  const height = +(h * scale).toFixed(2);
  return svg
    .replace(/\s(width|height)="[^"]*"/g, "")
    .replace("<svg", `<svg width="${width}" height="${height}"`);
}

function imageSet(filename, template = true) {
  return `${JSON.stringify(
    {
      images: [{ filename, idiom: "universal" }],
      info: { author: "xcode", version: 1 },
      properties: template
        ? {
            "preserves-vector-representation": true,
            "template-rendering-intent": "template",
          }
        : { "template-rendering-intent": "original" },
    },
    null,
    2,
  )}\n`;
}

/** One paint of the skyline strip as a template SVG (Skyline.tsx). */
function skylineSvg(tone) {
  const body = SKYLINE_SHAPES.filter((shape) => shape.tone === tone)
    .map((shape) => {
      const opacity =
        shape.opacity === undefined ? "" : ` opacity="${shape.opacity}"`;
      if (shape.kind === "rect") {
        return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="#000000"${opacity}/>`;
      }
      if (shape.kind === "stroke") {
        return `<path d="${shape.d}" fill="none" stroke="#000000" stroke-width="${shape.width}"${opacity}/>`;
      }
      return `<path d="${shape.d}" fill="#000000"${opacity}/>`;
    })
    .join("");
  const [, , w, h] = SKYLINE_VIEWBOX.split(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SKYLINE_VIEWBOX}" width="${w}" height="${h}">${body}</svg>`;
}

/** One colour of the night layer (DocSkyline's lights) as a template SVG,
 * at the opacity the site draws it. */
function lightsSvg(tones) {
  const body = SKYLINE_NIGHT.filter((shape) => tones.includes(shape.tone))
    .map((shape) => {
      if (shape.kind === "stroke") {
        return `<path d="${shape.d}" fill="none" stroke="#000000" stroke-width="${shape.width}" stroke-dasharray="2 1.6" opacity="0.55"/>`;
      }
      if (shape.kind === "dot") {
        const opacity = shape.tone === "beacon" ? 0.8 : 0.85;
        return `<circle cx="${shape.x}" cy="${shape.y}" r="${shape.r}" fill="#000000" opacity="${opacity}"/>`;
      }
      const opacity = shape.tone === "crown" ? 0.5 : 0.8;
      return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="#000000" opacity="${opacity}"/>`;
    })
    .join("");
  const [, , w, h] = SKYLINE_VIEWBOX.split(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SKYLINE_VIEWBOX}" width="${w}" height="${h}">${body}</svg>`;
}

function build() {
  const files = new Map();
  const add = (asset, svg, folder = "Phosphor") => {
    files.set(`${folder}/${asset}.imageset/${asset}.svg`, `${svg}\n`);
    files.set(
      `${folder}/${asset}.imageset/Contents.json`,
      imageSet(`${asset}.svg`),
    );
  };
  for (const name of NAV)
    add(`ph.${name}`, phosphorSvg(name, "regular", NAV_SIZE));
  for (const name of CONTROLS)
    add(`ph.${name}.bold`, phosphorSvg(name, "bold", CONTROL_SIZE));
  for (const name of FILLED)
    add(`ph.${name}.fill`, phosphorSvg(name, "fill", CONTROL_SIZE));
  for (const name of DUOTONE)
    add(`ph.${name}.duotone`, phosphorSvg(name, "duotone", DUOTONE_SIZE));
  for (const name of BRANDS) add(`brand.${name}`, brandSvg(name, CONTROL_SIZE));
  for (const [asset, tone] of [
    ["skyline.base", undefined],
    ["skyline.ggb", "ggb"],
    ["skyline.sutro-red", "sutro-red"],
    ["skyline.sutro-white", "sutro-white"],
  ]) {
    add(asset, skylineSvg(tone), "Daylight");
  }
  for (const [asset, tones] of [
    ["skyline.windows", ["window", "window-slow", "baylight"]],
    ["skyline.beacons", ["beacon"]],
    ["skyline.crown", ["crown"]],
    ["skyline.lamps", ["lamps"]],
  ]) {
    add(asset, lightsSvg(tones), "Daylight");
  }
  files.set(
    "Daylight/daylight.clouds.imageset/daylight-clouds.png",
    readFileSync(join(ROOT, "public/images/daylight-clouds.png")),
  );
  files.set(
    "Daylight/daylight.clouds.imageset/Contents.json",
    imageSet("daylight-clouds.png", false),
  );
  for (const folder of FOLDERS) {
    files.set(
      `${folder}/Contents.json`,
      `${JSON.stringify({ info: { author: "xcode", version: 1 } }, null, 2)}\n`,
    );
  }
  return files;
}

function listCatalog(dir, prefix = "") {
  let out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory())
      out = out.concat(listCatalog(join(dir, entry.name), path));
    else out.push(path);
  }
  return out;
}

const files = build();
if (process.argv.includes("--check")) {
  let stale = [];
  try {
    const present = FOLDERS.flatMap((folder) =>
      listCatalog(join(ASSETS, folder), folder),
    );
    stale = present.filter((path) => !files.has(path));
    for (const [path, body] of files) {
      let current = null;
      try {
        current = readFileSync(join(ASSETS, path));
      } catch {}
      if (!current || !current.equals(Buffer.from(body))) stale.push(path);
    }
  } catch {
    stale = ["(missing catalog)"];
  }
  if (stale.length) {
    console.error(
      `iOS icons are stale; run pnpm generate:ios-icons:\n${stale.join("\n")}`,
    );
    process.exit(1);
  }
  console.log(`iOS icons fresh (${files.size} files)`);
} else {
  for (const folder of FOLDERS) {
    rmSync(join(ASSETS, folder), { recursive: true, force: true });
  }
  for (const [path, body] of files) {
    mkdirSync(join(ASSETS, path, ".."), { recursive: true });
    writeFileSync(join(ASSETS, path), body);
  }
  console.log(`Wrote ${files.size} files to ${ASSETS}`);
}

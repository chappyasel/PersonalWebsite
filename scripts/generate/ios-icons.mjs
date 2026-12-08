// Writes the iOS app's icons from the site's own Phosphor package and brand
// marks, so the app draws the same glyphs the site does (AGENTS.md "iOS app
// parity"). Each icon becomes a template SVG image set in
// ios/Chappy/Assets.xcassets/Phosphor, named `ph.<Name>` (regular, for the
// tab bar, as the site's navigation uses outlined weights) or
// `ph.<Name>.bold` (controls, menus and search rows, as the site's books
// controls and Command palette draw them bold at 16 to 18px), plus
// `ph.<Name>.fill` for a selected control state.
//
// Run `pnpm generate:ios-icons` after changing a list below; the asset
// catalog is committed. `--check` exits 1 when the catalog is stale.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Phosphor from "@phosphor-icons/react/dist/ssr";

const ROOT = new URL("../../", import.meta.url).pathname;
const CATALOG = join(ROOT, "ios/Chappy/Assets.xcassets/Phosphor");

/** Navigation: the tab bar's sections, in the site's outlined weight. */
const NAV = ["House", "Books", "Barbell", "Gear", "MagnifyingGlass"];
const NAV_SIZE = 24;

/** Controls, menus and search rows, bold as the site draws them. */
const CONTROLS = [
  // Books bar and menus (BookSearch, BookFilters, BookSort, ZoomOutButton,
  // SectionHeadersToggle).
  "MagnifyingGlass", "Tag", "SortAscending", "SortDescending", "DotsThree",
  "ChartBar", "Clock", "TextAa", "Star", "CalendarBlank", "Headphones",
  "BookOpenText", "Palette", "Notebook", "TextAlignLeft", "ArrowsClockwise",
  "BookmarkSimple", "List", "Hash", "GridNine", "SquaresFour", "Square",
  "ArrowsIn", "ArrowsOut", "Rows", "X", "SlidersHorizontal",
  // Cover badges (BookCard) and the stats sheet.
  "BookOpen", "FileText", "Check", "CaretLeft", "CaretRight",
  // A book's menu (BookDetailContent, ReadNavigation, theme-toggle).
  "Link", "Export", "ArrowClockwise", "ArrowCounterClockwise", "CircleHalf",
  "Sun", "Moon", "ArrowUpRight",
  // Search rows (UniversalSearchPalette ICONS and source glyphs).
  "House", "Books", "Barbell", "Gear", "User", "Code", "PenNib", "DiceFive",
  "CaretDown", "Scales",
  // The Lifts dashboard's section headers and Add (WeightliftingDashboard,
  // StrengthProgressionChart).
  "Trophy", "ChartLineUp", "CalendarDots", "Plus", "WarningCircle",
  // The room's scene sound (SoundToggle).
  "SpeakerHigh", "SpeakerSlash",
];
const CONTROL_SIZE = 18;

/** Selected control states, filled as AGENTS.md allows. */
const FILLED = ["SlidersHorizontal"];

/** The site's brand marks (public/images/brands), drawn like controls. */
const BRANDS = ["audible", "notion"];

function phosphorSvg(name, weight, size) {
  const Icon = Phosphor[`${name}Icon`];
  if (!Icon) throw new Error(`No Phosphor icon named ${name}`);
  return renderToStaticMarkup(React.createElement(Icon, { weight, size }))
    .replace('fill="currentColor"', 'fill="#000000"');
}

/** A brand mark fitted inside a size-by-size box, keeping its shape. */
function brandSvg(name, size) {
  const svg = readFileSync(join(ROOT, `public/images/brands/${name}.svg`), "utf8").trim();
  const [, , w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  const scale = size / Math.max(w, h);
  const width = +(w * scale).toFixed(2);
  const height = +(h * scale).toFixed(2);
  return svg
    .replace(/\s(width|height)="[^"]*"/g, "")
    .replace("<svg", `<svg width="${width}" height="${height}"`);
}

function imageSet(svgName) {
  return `${JSON.stringify(
    {
      images: [{ filename: svgName, idiom: "universal" }],
      info: { author: "xcode", version: 1 },
      properties: {
        "preserves-vector-representation": true,
        "template-rendering-intent": "template",
      },
    },
    null,
    2,
  )}\n`;
}

function build() {
  const files = new Map();
  const add = (asset, svg) => {
    files.set(`${asset}.imageset/${asset}.svg`, `${svg}\n`);
    files.set(`${asset}.imageset/Contents.json`, imageSet(`${asset}.svg`));
  };
  for (const name of NAV) add(`ph.${name}`, phosphorSvg(name, "regular", NAV_SIZE));
  for (const name of CONTROLS) add(`ph.${name}.bold`, phosphorSvg(name, "bold", CONTROL_SIZE));
  for (const name of FILLED) add(`ph.${name}.fill`, phosphorSvg(name, "fill", CONTROL_SIZE));
  for (const name of BRANDS) add(`brand.${name}`, brandSvg(name, CONTROL_SIZE));
  files.set(
    "Contents.json",
    `${JSON.stringify({ info: { author: "xcode", version: 1 } }, null, 2)}\n`,
  );
  return files;
}

function listCatalog(dir, prefix = "") {
  let out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out = out.concat(listCatalog(join(dir, entry.name), path));
    else out.push(path);
  }
  return out;
}

const files = build();
if (process.argv.includes("--check")) {
  let stale = [];
  try {
    const present = listCatalog(CATALOG);
    stale = present.filter((path) => !files.has(path));
    for (const [path, body] of files) {
      let current = null;
      try {
        current = readFileSync(join(CATALOG, path), "utf8");
      } catch {}
      if (current !== body) stale.push(path);
    }
  } catch {
    stale = ["(missing catalog)"];
  }
  if (stale.length) {
    console.error(`iOS icons are stale; run pnpm generate:ios-icons:\n${stale.join("\n")}`);
    process.exit(1);
  }
  console.log(`iOS icons fresh (${files.size} files)`);
} else {
  rmSync(CATALOG, { recursive: true, force: true });
  for (const [path, body] of files) {
    mkdirSync(join(CATALOG, path, ".."), { recursive: true });
    writeFileSync(join(CATALOG, path), body);
  }
  console.log(`Wrote ${files.size} files to ${CATALOG}`);
}

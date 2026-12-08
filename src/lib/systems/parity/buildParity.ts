/**
 * The /systems page's rules and answers, written to JSON so the iOS app's
 * native Systems tab (`ios/Chappy/Systems`) can be tested against them
 * (`ios/ChappyTests/SystemsParityTests.swift`). Everything here comes from
 * the site's own modules and stylesheets; `parity.test.ts` fails when the
 * committed files drift from them.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Icon } from "@phosphor-icons/react";
import twColors from "tailwindcss/colors";

import fixture from "./systems-fixture.json";
import type { SystemsData } from "~/app/systems/types";
import {
  LAYERS_FOLDED_BY_DEFAULT,
  SECTIONS_FOLDED_BY_DEFAULT,
  TOC_SHORT_LABELS,
  revealPath,
  systemsToc,
} from "~/app/systems/lib/outline";
import { deepPageForLocation } from "~/app/components/AnalyticsRouteTracker";
import { lastUpdatedLabel } from "~/components/daylight/lastUpdated";
import {
  accentById,
  iconByEmoji,
  iconById,
  sectionIcon,
} from "~/components/daylight/sectionIcons";
import {
  RAPID_RECAP_ID,
  calloutColorMap,
  calloutIconMap,
} from "~/components/notion/NotionCallout";
import { notionColorMap } from "~/components/notion/RichTextRenderer";
import { SYSTEM_STATUS_DOT } from "~/components/notion/StatusDot";
import { PRINT_MAX_HEIGHT, printWidth } from "~/components/notion/printSize";
import { classifyRun } from "~/components/notion/runs";
import {
  SYSTEM_STATUSES,
  SYSTEM_STATUS_LABEL,
} from "~/components/notion/systemStatus";
import { splitToggleTitle } from "~/components/notion/toggleTitle";
import type { NotionBlock, RichText } from "~/components/notion/types";
import { SITE_PAGE_GLYPH } from "~/components/site/SitePageHoverCard";
import { sectionShareUrl } from "~/lib/site/sectionShare";
import { SITE_PAGES, type SitePageKey } from "~/lib/site/pages";

export const SYSTEMS_ORIGIN = "https://www.chappyasel.com";

/** The synthetic page the vectors are computed over: every block and run
 * kind the renderer knows, so a Notion sync never changes the vectors. */
const systemsDocument = fixture as unknown as SystemsData;

/** "WallIcon" -> "Wall", the name `pnpm generate:ios-icons` exports. */
const glyphName = (icon: Icon) => (icon.displayName ?? "").replace(/Icon$/, "");

function mapValues<T, U>(record: Record<string, T>, fn: (value: T) => U) {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, fn(value)]),
  );
}

// ---- Stylesheet tokens -------------------------------------------------

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

/** Every `--name: value;` in blocks whose selector is exactly `selector`. */
function cssTokens(file: string, selector: string): Record<string, string> {
  const css = readFileSync(`${ROOT}${file}`, "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const tokens: Record<string, string> = {};
  const opener = new RegExp(
    `(^|[\\n}])\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`,
    "g",
  );
  for (const match of css.matchAll(opener)) {
    const start = match.index + match[0].length;
    const end = css.indexOf("}", start);
    for (const [, name, value] of css
      .slice(start, end)
      .matchAll(/--([\w-]+):\s*([^;]+);/g)) {
      tokens[name!] = value!.trim();
    }
  }
  return tokens;
}

/** An `H S% L%` triplet as numbers. */
function hsl(value: string | undefined): [number, number, number] | null {
  const m = /^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/.exec(value ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function themed(
  light: Record<string, string>,
  dark: Record<string, string>,
  names: readonly string[],
) {
  return Object.fromEntries(
    names.map((name) => {
      const resolve = (block: Record<string, string>, value?: string): string | undefined => {
        const ref = /^var\(--([\w-]+)\)$/.exec(value ?? "");
        return ref ? resolve(block, block[ref[1]!]) : value;
      };
      const l = hsl(resolve(light, light[name]));
      const d = hsl(resolve(dark, dark[name]) ?? resolve(light, light[name]));
      if (!l || !d) throw new Error(`No HSL value for --${name}`);
      return [name, { light: l, dark: d }];
    }),
  );
}

/** "text-emerald-500/75" -> { hex, alpha } from Tailwind's palette. */
function twColor(cls: string, prefix: string) {
  const m = new RegExp(`(?:^|\\s)${prefix}-(\\w+)-(\\d+)(?:/\\[?([\\d.]+)\\]?)?`).exec(cls);
  if (!m) return null;
  const palette = (twColors as unknown as Record<string, Record<string, string>>)[m[1]!];
  const hex = palette?.[m[2]!];
  if (!hex) return null;
  const raw = m[3] ? Number(m[3]) : 1;
  return { hex, alpha: raw > 1 ? raw / 100 : raw };
}

function twThemed(cls: string, prefix: string) {
  const light = twColor(cls.replace(/dark:\S+/g, ""), prefix);
  const darkClass = /dark:(\S+)/.exec(cls)?.[1];
  const dark = darkClass ? twColor(darkClass, prefix) : light;
  return light ? { light, dark: dark ?? light } : null;
}

// ---- Manifest ------------------------------------------------------------

const ACCENT_TOKENS = {
  am: "dl-am",
  pm: "dl-pm",
  plum: "dl-plum",
  moss: "dl-ic-moss",
  coral: "dl-ic-coral",
  coffee: "dl-ic-coffee",
  indigo: "dl-ic-indigo",
} as const;

const DAYLIGHT_TOKENS = [
  "dl-sky-top",
  "dl-sky-mid",
  "dl-sky-low",
  "dl-sky-glow",
  "dl-sky-ink",
  "dl-sil",
  "dl-ggb",
  "dl-sutro-red",
  "dl-sutro-white",
  "dl-arc0",
  "dl-arc1",
  "dl-arc2",
  "dl-mat",
  "dl-frame",
] as const;

export function buildManifest() {
  const globalsLight = cssTokens("src/styles/globals.css", ":root");
  const globalsDark = cssTokens("src/styles/globals.css", ".dark");
  const dayLight = cssTokens("src/styles/daylight.css", ".daylight-root");
  const dayDark = cssTokens("src/styles/daylight.css", ".dark .daylight-root");
  const accentHsl = themed(globalsLight, globalsDark, Object.values(ACCENT_TOKENS));
  const accentByToken = Object.fromEntries(
    Object.entries(ACCENT_TOKENS).map(([accent, token]) => [token, accent]),
  );

  return {
    page: {
      title: SITE_PAGES.systems.title,
      shortTitle: SITE_PAGES.systems.label,
      path: SITE_PAGES.systems.path,
      origin: SYSTEMS_ORIGIN,
      data: "/data/systems.json",
      heroGlyph: glyphName(SITE_PAGE_GLYPH.systems.Icon),
    },
    analytics: {
      visit: {
        event: "deep_page_entered",
        properties: { page: deepPageForLocation("/systems", "www.chappyasel.com") },
      },
    },
    folds: {
      sectionsFolded: [...SECTIONS_FOLDED_BY_DEFAULT],
      layersFolded: [...LAYERS_FOLDED_BY_DEFAULT],
      /** Below 640px the layers are an accordion, all folded at first. */
      phoneLayers: "accordion",
    },
    tocShortLabels: TOC_SHORT_LABELS,
    glyphs: {
      byId: mapValues(iconById, glyphName),
      byEmoji: mapValues(iconByEmoji, glyphName),
      accents: accentById,
      sitePages: Object.fromEntries(
        (Object.keys(SITE_PAGE_GLYPH) as SitePageKey[]).map((key) => [
          key,
          {
            glyph: glyphName(SITE_PAGE_GLYPH[key].Icon),
            accent: SITE_PAGE_GLYPH[key].accent,
            title: SITE_PAGES[key].title,
            path: SITE_PAGES[key].path,
            host: SITE_PAGES[key].host,
          },
        ]),
      ),
    },
    callouts: {
      icons: mapValues(calloutIconMap, ({ glyph, className }) => ({
        glyph: glyphName(glyph),
        accent: accentByToken[/--([\w-]+)\)/.exec(className)?.[1] ?? ""] ?? null,
      })),
      borders: mapValues(calloutColorMap, (cls) => twThemed(cls, "border")),
      recapId: RAPID_RECAP_ID,
    },
    statuses: SYSTEM_STATUSES.map((status) => ({
      status,
      label: SYSTEM_STATUS_LABEL[status],
      color: twThemed(SYSTEM_STATUS_DOT[status], "text"),
    })),
    notionColors: mapValues(notionColorMap, (cls) => ({
      kind: cls.startsWith("bg-") ? "wash" : "ink",
      color: twThemed(cls, cls.startsWith("bg-") ? "bg" : "text"),
    })),
    colors: {
      accents: mapValues(ACCENT_TOKENS, (token) => accentHsl[token]),
      ink: themed(globalsLight, globalsDark, [
        "background",
        "foreground",
        "muted-foreground",
        "border",
      ]),
      daylight: themed(dayLight, dayDark, DAYLIGHT_TOKENS),
    },
    print: { maxHeight: PRINT_MAX_HEIGHT },
  };
}

// ---- Vectors ---------------------------------------------------------------

const hasGlyph = (id: string) => sectionIcon(id) !== null;

function walk(blocks: NotionBlock[], visit: (block: NotionBlock) => void) {
  for (const block of blocks) {
    visit(block);
    if (block.type === "toggle") walk(block.children, visit);
    if (block.type === "callout") walk(block.content, visit);
    if (block.type === "bulleted_list" || block.type === "numbered_list") {
      for (const item of block.items) walk(item, visit);
    }
  }
}

function allBlocks(): NotionBlock[] {
  const out: NotionBlock[] = [];
  const doc = systemsDocument;
  walk(doc.intro, (b) => out.push(b));
  for (const section of doc.sections) {
    walk(section.blocks ?? [], (b) => out.push(b));
    for (const layer of section.layers ?? []) walk(layer.blocks, (b) => out.push(b));
  }
  return out;
}

function runsOf(block: NotionBlock): RichText[] {
  if (block.type === "paragraph" || block.type === "quote" || block.type === "heading") {
    return block.content;
  }
  if (block.type === "toggle") return block.title;
  return [];
}

export function buildVectors() {
  const blocks = allBlocks();
  const doc = systemsDocument;
  const ids = [
    ...doc.sections.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id)]),
    ...blocks.flatMap((b) =>
      (b.type === "toggle" || b.type === "heading") && b.id ? [b.id] : [],
    ),
    "not-on-the-page",
  ];
  return {
    runs: blocks.flatMap(runsOf).map((run) => ({
      run,
      plain: classifyRun(run, hasGlyph),
      secondary: classifyRun(run, hasGlyph, true),
    })),
    toggleTitles: blocks.flatMap((b) =>
      b.type === "toggle"
        ? [{ title: b.title, status: b.status ?? null, segments: splitToggleTitle(b.title, b.status) }]
        : [],
    ),
    reveal: ids.map((id) => ({ id, path: revealPath(doc, id) })),
    toc: systemsToc(doc),
    shareUrls: ids.slice(0, -1).map((id) => ({
      id,
      url: sectionShareUrl(`${SYSTEMS_ORIGIN}/systems`, id),
    })),
    lastUpdated: [
      "2026-09-11T16:01:00.000Z",
      "2026-01-31T23:30:00.000Z",
      "2025-12-01T00:15:00.000Z",
    ].map((iso) => ({ iso, label: lastUpdatedLabel(iso) })),
    printWidths: [
      [2400, 1200],
      [800, 2000],
      [600, 400],
      [3000, 500],
    ].map(([width, height]) => ({ width, height, cssWidth: printWidth(width!, height!) })),
  };
}

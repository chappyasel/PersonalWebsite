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
import {
  DOC_CARDS,
  DOC_SECTION,
  DOC_SKY_PAINT,
  EMBER_GLOW,
  MANUAL_CARD_LABELS,
  ROUTINE_CARD_BEATS,
  ROUTINE_CARD_SECTIONS,
  type SkyPaint,
} from "~/app/components/docCards";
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
import { NIGHT } from "~/lib/og/daylight";
import { MANUAL_PHONE_TITLE } from "~/app/manual/heroTitle";
import {
  RANTS_START_FOLDED,
  RANT_LABELS,
  ROUTINE_ARMS,
  ROUTINE_PHONE_TITLE,
  SUPP_STACKS,
  WHY_EARLY,
} from "~/app/routine/outline";
import { shortTitleById } from "~/components/daylight/sectionTitles";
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
  // The routine's timeline spines and dots.
  "dl-am-line",
  "dl-am-chip",
  "dl-pm-line",
  "dl-pm-chip",
] as const;

/** A CSS colour as #rrggbbaa: hex as written, `hsl(h s% l%)`, or
 * `transparent`, so Swift reads one form. */
export function hex8(color: string): string {
  if (color === "transparent") return "#00000000";
  if (color.startsWith("#")) {
    const hex = color.slice(1).toLowerCase();
    return `#${hex.length === 6 ? `${hex}ff` : hex}`;
  }
  const match = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(color);
  if (!match) throw new Error(`Unreadable colour ${color}`);
  const [h, sat, light] = [Number(match[1]), Number(match[2]) / 100, Number(match[3]) / 100];
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) =>
    Math.round(255 * (light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(0)}${channel(8)}${channel(4)}ff`;
}

function skyForSwift(paint: SkyPaint) {
  return {
    top: hex8(paint.top),
    mid: hex8(paint.mid),
    low: hex8(paint.low),
    ember: hex8(paint.ember),
    ink: hex8(paint.ink),
    silhouette: hex8(paint.silhouette),
    ggb: hex8(paint.ggb),
    stars: paint.stars,
    glow: paint.glow && {
      ...paint.glow,
      stops: paint.glow.stops.map((stop) => ({ ...stop, color: hex8(stop.color) })),
    },
    lights: paint.lights ?? null,
  };
}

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
    /** The manual, drawn by the same Daylight page as Systems. */
    manual: {
      title: SITE_PAGES.manual.title,
      phoneTitle: MANUAL_PHONE_TITLE,
      shortTitle: SITE_PAGES.manual.label,
      path: SITE_PAGES.manual.path,
      data: "/data/manual.json",
      heroGlyph: glyphName(SITE_PAGE_GLYPH.manual.Icon),
      /** Sections whose title wraps at phone width show this instead. */
      sectionShortTitles: shortTitleById,
      /** Every section opens unless the page says otherwise; none does. */
      sectionsFolded: [] as string[],
      visit: {
        event: "deep_page_entered",
        properties: { page: deepPageForLocation("/manual", "www.chappyasel.com") },
      },
    },
    /** The routine: its own sections around the synced document. */
    routine: {
      title: SITE_PAGES.routine.title,
      phoneTitle: ROUTINE_PHONE_TITLE,
      shortTitle: SITE_PAGES.routine.label,
      path: SITE_PAGES.routine.path,
      data: "/data/routine.json",
      heroGlyph: glyphName(SITE_PAGE_GLYPH.routine.Icon),
      whyEarly: WHY_EARLY,
      arms: ROUTINE_ARMS.map((arm) => ({ ...arm })),
      suppStacks: {
        id: SUPP_STACKS.id,
        title: SUPP_STACKS.title,
        stacks: SUPP_STACKS.stacks.map((stack) => ({ ...stack })),
      },
      rantLabels: RANT_LABELS,
      rantsStartFolded: RANTS_START_FOLDED,
      visit: {
        event: "deep_page_entered",
        properties: { page: deepPageForLocation("/routine", "www.chappyasel.com") },
      },
    },
    /** The homepage's Personal Systems section, which the tab opens on. */
    cards: {
      title: DOC_SECTION.title,
      glyph: DOC_SECTION.glyph,
      order: [...DOC_SECTION.order],
      documents: mapValues(DOC_CARDS, (card) => ({
        ...card,
        data: `/data${card.href}.json`,
      })),
      manualLabels: MANUAL_CARD_LABELS,
      routineBeats: ROUTINE_CARD_BEATS.map((beat) => ({ ...beat })),
      routineSections: ROUTINE_CARD_SECTIONS,
      /** A beat is AM when its time ends in "am", any case. */
      morningSuffix: "am",
      ember: EMBER_GLOW,
      skies: mapValues(DOC_SKY_PAINT, skyForSwift),
      /** The lit windows' colours (DocSkyline), one per light asset. */
      lights: {
        windows: hex8(NIGHT.window),
        beacons: hex8(NIGHT.beacon),
        crown: hex8(NIGHT.crown),
        lamps: hex8(NIGHT.lamp),
      },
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
        "muted",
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

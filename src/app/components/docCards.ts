/**
 * The homepage's Personal Systems section: three document cards, in order.
 * The site's cards (DocCard and the three around it) and the iOS app's
 * Systems tab both read this, through the systems parity manifest, so the
 * words, glyphs and skies cannot drift apart.
 */

/**
 * The hour each document's cover keeps. The routine is a 3:45 wake-up, so
 * its sky is the one it starts under; the manual is the working day; the
 * systems doc, the long view, gets the night the share cards use.
 */
export type DocSky = "dawn" | "day" | "night";

/** A one-pixel star: position in percent of the cover, alpha 0 to 1. */
export type SkyStar = { x: number; y: number; alpha: number };

/** A radial glow as CSS draws one: its ellipse, centre (percent of the
 * cover) and colour stops (offset in percent of the radius). */
export type SkyGlow = {
  width: number;
  height: number;
  x: number;
  y: number;
  stops: { color: string; at: number }[];
};

export type SkyPaint = {
  /** Three gradient stops, top to horizon. */
  top: string;
  mid: string;
  low: string;
  /** The ember low on the right, as an 8-digit hex (alpha baked in). */
  ember: string;
  /** Ink for the title over the sky. */
  ink: string;
  silhouette: string;
  ggb: string;
  stars: SkyStar[];
  /** The dawn's rising glow, under the stars. */
  glow?: SkyGlow;
  /** Opacity of the lit-windows layer; unset leaves the city dark. */
  lights?: number;
};

/** The ember sits low on the right of every cover. */
export const EMBER_GLOW = { width: 62, height: 58, x: 92, y: 100, fade: 70 };

// Day and night are the share cards' own hexes (src/lib/og/daylight.tsx).
// Dawn is the hour before the routine's first entry: deep blue overhead,
// mauve, then peach at the horizon where the sun is about to come up, and
// the last few windows still on downtown.
export const DOC_SKY_PAINT: Record<DocSky, SkyPaint> = {
  day: {
    top: "#126bb0",
    mid: "#4f8ab3",
    low: "#6a9aba",
    ember: "#f5c78dcc",
    ink: "hsl(40 30% 96%)",
    silhouette: "#5b7288",
    ggb: "hsl(8 36% 42%)",
    stars: [],
  },
  night: {
    top: "#1c284d",
    mid: "#2e3e67",
    low: "#2b3050",
    ember: "#e07c3e73",
    ink: "hsl(220 25% 92%)",
    silhouette: "#191a2c",
    ggb: "#a63a46",
    stars: (
      [
        [12, 24, 0xd9],
        [21, 62, 0x8c],
        [33, 18, 0xb3],
        [44, 40, 0x80],
        [55, 14, 0xcc],
        [63, 48, 0x8c],
        [72, 10, 0xb3],
        [93, 52, 0x99],
        [97, 16, 0xcc],
        [7, 58, 0x80],
      ] as const
    ).map(([x, y, a]) => ({ x, y, alpha: a / 255 })),
    lights: 1,
  },
  dawn: {
    top: "#243761",
    mid: "#7c6f96",
    low: "#d8a27a",
    ember: "#ffcf8ae6",
    ink: "hsl(40 30% 96%)",
    silhouette: "#2a2c45",
    ggb: "#8f3a42",
    glow: {
      width: 70,
      height: 62,
      x: 78,
      y: 104,
      stops: [
        { color: "#ffd08ae6", at: 0 },
        { color: "#ff9f6a80", at: 42 },
        { color: "transparent", at: 74 },
      ],
    },
    stars: (
      [
        [18, 22, 0x8c],
        [41, 12, 0xa6],
        [9, 44, 0x66],
      ] as const
    ).map(([x, y, a]) => ({ x, y, alpha: a / 255 })),
    lights: 0.55,
  },
};

const hexAlpha = (alpha: number) =>
  Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0");

/** The cover's sky as CSS background layers, front to back. */
export function skyBackground(paint: SkyPaint): string {
  const glow = paint.glow
    ? [
        `radial-gradient(${paint.glow.width}% ${paint.glow.height}% at ${paint.glow.x}% ${paint.glow.y}%, ${paint.glow.stops
          .map((stop) =>
            stop.at === 0 ? stop.color : `${stop.color} ${stop.at}%`,
          )
          .join(", ")})`,
      ]
    : [];
  const stars = paint.stars.map(
    ({ x, y, alpha }) =>
      `radial-gradient(circle at ${x}% ${y}%, #ffffff${hexAlpha(alpha)} 0 1px, transparent 1.7px)`,
  );
  return [
    ...glow,
    ...stars,
    `radial-gradient(${EMBER_GLOW.width}% ${EMBER_GLOW.height}% at ${EMBER_GLOW.x}% ${EMBER_GLOW.y}%, ${paint.ember}, transparent ${EMBER_GLOW.fade}%)`,
    `linear-gradient(180deg, ${paint.top} 0%, ${paint.mid} 62%, ${paint.low} 100%)`,
  ].join(", ");
}

export type DocCardKey = "manual" | "systems" | "routine";

export type DocCardCopy = {
  href: string;
  title: string;
  /** The Phosphor glyph's name, drawn duotone. */
  glyph: string;
  sky: DocSky;
  description: string;
};

/** The section's own heading and its cards, top to bottom. */
export const DOC_SECTION = {
  title: "Personal Systems",
  glyph: "Gear",
  order: ["manual", "systems", "routine"] as const satisfies DocCardKey[],
};

export const DOC_CARDS: Record<DocCardKey, DocCardCopy> = {
  manual: {
    href: "/manual",
    title: "Personal Operating Manual",
    glyph: "BookOpenText",
    sky: "day",
    description:
      "How I work, think, and collaborate. A guide to understanding what drives me and how to work with me best.",
  },
  systems: {
    href: "/systems",
    title: "Personal Systems",
    glyph: "Gear",
    sky: "night",
    description:
      "The seven layers I use to run my life, from who I am and where I am headed down to the tools that make it automatic. The manual above and the routine below are two of its parts.",
  },
  routine: {
    href: "/routine",
    title: "Core Daily Routine",
    glyph: "SunHorizon",
    sky: "dawn",
    description:
      "My infamously early morning routine, from a 3:45am wake-up through workout, work, and wind-down by 9:15pm.",
  },
};

/** The manual card's shorter labels, by section id. */
export const MANUAL_CARD_LABELS: Record<string, string> = {
  "personality-strengths-blind-spots": "Personality & Strengths",
};

/** The routine card's four beats: the timeline entry each reads its time
 * from, and the word under it. */
export const ROUTINE_CARD_BEATS = [
  { entry: "Wake Up", label: "Wake" },
  { entry: "Lift", label: "Lift" },
  { entry: "Work", label: "Work" },
  { entry: "Sleep", label: "Sleep" },
] as const;

// The owner's short list of what the routine page covers, by the page's
// section ids so each row wears the page's own glyph.
export const ROUTINE_CARD_SECTIONS = [
  { id: "why-early", label: "Why So Early?" },
  { id: "morning", label: "Morning" },
  { id: "evening", label: "Evening" },
  { id: "supp-stacks", label: "Supplement Stacks" },
  { id: "caffeine", label: "Caffeine" },
  { id: "sleep-duration", label: "Sleep & Recovery" },
];

/** A beat is AM when its time says so ("3:45am"). */
export function isMorningTime(time: string) {
  return /am$/i.test(time);
}

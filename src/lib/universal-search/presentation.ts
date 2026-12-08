import type { AsyncSearchGroup } from "./useProgressiveSearch";

/**
 * What the Command palette shows besides results: its group headings, the
 * public sections' document-id prefixes, its fixed words, and how it marks
 * the query. The palette draws them (`UniversalSearchPalette.tsx`), and the
 * iOS app's Search tab is checked against them through
 * `parity/search-manifest.json` and `parity/search-vectors.json`.
 */

export const ASYNC_GROUP_HEADINGS: Record<AsyncSearchGroup, string> = {
  books: "Book Notes",
  "public-writing": "Site",
  weightlifting: "Weightlifting",
  dad: "Dad's Journal",
};

/** Public-writing results split under the site's own section names, keyed by
 * the stable document-id prefixes the index generator assigns. The grouped
 * "Site" heading survives only as the provider-error label. */
export const PUBLIC_SOURCE_HEADINGS = [
  { prefix: "public:manual:", heading: "Manual" },
  { prefix: "public:routine:", heading: "Routine" },
  { prefix: "public:systems:", heading: "Systems" },
  { prefix: "public:musing:", heading: "Musings" },
  { prefix: "public:project:", heading: "Projects" },
] as const;

export type PublicSourceHeading = (typeof PUBLIC_SOURCE_HEADINGS)[number];

/** The palette's own words. */
export const PALETTE_COPY = {
  touchPlaceholder: "Search...",
  keyboardPlaceholder: "Search or type a command...",
  recent: "Recent",
  destinations: "Destinations",
  actions: "Actions",
  inNotes: "In notes",
  close: "Close search",
  showMore: (count: number) => `Show ${count} more`,
  unavailable: (heading: string) => `${heading} search unavailable`,
  noResults: (query: string) => `No results for “${query}”`,
} as const;

const ESCAPE_REGEX = /[.*+?^${}()|[\]\\]/g;

export type HighlightPart = { text: string; match: boolean };

/** Marks occurrences of the query (or, failing that, its words of two
 * letters or more) in result text, ignoring case, the way the AIC platform
 * highlights matched search text. Split with one capture group puts matches
 * at odd indices. Empty pieces are dropped. */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const trimmed = query.trim();
  if (!trimmed) return text ? [{ text, match: false }] : [];
  let parts = text.split(
    new RegExp(`(${trimmed.replace(ESCAPE_REGEX, "\\$&")})`, "gi"),
  );
  if (parts.length === 1 && /\s/.test(trimmed)) {
    const words = trimmed
      .split(/\s+/)
      .filter((word) => word.length >= 2)
      .map((word) => word.replace(ESCAPE_REGEX, "\\$&"));
    if (words.length > 0) {
      parts = text.split(new RegExp(`(${words.join("|")})`, "gi"));
    }
  }
  return parts
    .map((part, index) => ({ text: part, match: index % 2 === 1 }))
    .filter((part) => part.text.length > 0);
}

import { defaultTagOrder } from "~/lib/books/tagColors";

/**
 * The filter sidebar's controls and words (`BookFilters`), kept here so the
 * iOS app's Filters menu can be checked against them
 * (`src/lib/books/parity`).
 */

export const FILTERS_TITLE = "Filters";
export const CLEAR_FILTERS_LABEL = "Clear";
export const TAGS_LABEL = "Tags";
export const MIN_RATING_LABEL = "Min Rating";
export const MIN_RATING_STARS = [1, 2, 3, 4, 5] as const;

/** The switches, in order. Each sets its parameter to true or clears it. */
export const FILTER_SWITCHES = [
  { param: "hasNotes", id: "has-notes", label: "Has Notes" },
  { param: "hasSummary", id: "is-summarized", label: "Is Summarized" },
  { param: "isReread", id: "is-reread", label: "Re-reads" },
  { param: "abandoned", id: "abandoned", label: "Show Abandoned" },
] as const;

export type FilterSwitchParam = (typeof FILTER_SWITCHES)[number]["param"];

export const TAG_SORT_MODES = [
  { mode: "default", label: "Natural" },
  { mode: "count", label: "By Count" },
  { mode: "alphabetical", label: "A-Z" },
] as const;

export type TagSortMode = (typeof TAG_SORT_MODES)[number]["mode"];

/**
 * The tags the list offers, in the chosen order. `tags` is the server's
 * list (`books.getTags`, most used first); `counts` is `books.getStats`'s
 * `categoryBreakdown`.
 */
export function sortFilterTags(
  tags: readonly string[],
  mode: TagSortMode,
  counts: Readonly<Record<string, number>> | undefined,
): string[] {
  switch (mode) {
    case "default":
      // Use curated order, append any missing tags at the end
      return defaultTagOrder.filter((t) => tags.includes(t));
    case "count":
      return tags
        .filter((t) => defaultTagOrder.includes(t))
        .sort((a, b) => (counts?.[b] ?? 0) - (counts?.[a] ?? 0));
    case "alphabetical":
      return tags.filter((t) => defaultTagOrder.includes(t)).sort();
    default:
      return [...tags];
  }
}

/** The count after a tag, "(12)", or null when the tag has none. */
export function tagCountLabel(count: number): string | null {
  return count > 0 ? `(${count})` : null;
}

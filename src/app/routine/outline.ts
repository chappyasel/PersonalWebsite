import type { RoutineData, RoutineSection, Supplement } from "./types";

/**
 * The routine page's own words and order, outside the Notion data: the
 * sections it builds around the synced document, the rail's short labels,
 * and the supplement stacks' headings. The page (`page.tsx` and its
 * components) and the iOS app's native Routine (through the systems parity
 * manifest) both read this.
 */

/** The hero's title below the `sm` breakpoint; the full one is
 * `SITE_PAGES.routine.title`. */
export const ROUTINE_PHONE_TITLE = "Daily Routine";

/** The collapsible preface, built from `whyEarly`. */
export const WHY_EARLY = {
  id: "why-early",
  title: "Why So Early?",
  icon: "⏰",
} as const;

/** The two arms of the day, each a folding section of timeline entries. */
export const ROUTINE_ARMS = [
  { id: "morning", label: "Morning", arc: "am" },
  { id: "evening", label: "Evening", arc: "pm" },
] as const;

/** The supplement section: the supp-stacks essay's prose (its tables are
 * the cards) above the two stacks. */
export const SUPP_STACKS = {
  id: "supp-stacks",
  title: "Supp Stacks",
  stacks: [
    { label: "Morning Stack", glyph: "Sun", arc: "am" },
    { label: "Evening Stack", glyph: "MoonStars", arc: "pm" },
  ],
} as const;

/** The rail's short labels for the essays. */
export const RANT_LABELS: Record<string, string> = {
  "sinusoidal-vs-square-wave-alertness": "Alertness",
  caffeine: "Caffeine",
  "sleep-duration": "Sleep",
  "getting-back-on-track": "Recovery",
};

/** The essays are long, so they start folded (owner's call); a deep link
 * or a rail click opens one. */
export const RANTS_START_FOLDED = true;

/** The essays after the timeline: every one but supp-stacks, whose prose
 * the supplement section takes. */
export function otherRants(data: Pick<RoutineData, "rants">): RoutineSection[] {
  return data.rants.filter((rant) => rant.id !== SUPP_STACKS.id);
}

/** The rail, in page order. */
export function routineToc(data: Pick<RoutineData, "rants">) {
  return [
    { id: WHY_EARLY.id, label: WHY_EARLY.title },
    ...ROUTINE_ARMS.map((arm) => ({ id: arm.id, label: arm.label })),
    { id: SUPP_STACKS.id, label: SUPP_STACKS.title },
    ...otherRants(data).map((rant) => ({
      id: rant.id,
      label: RANT_LABELS[rant.id] ?? rant.title,
      emoji: rant.icon,
    })),
  ];
}

/** A stack's daily cost: the first number in each "$0.42"-style cost. */
export function stackCostPerDay(supplements: Supplement[]): number {
  return supplements.reduce((sum, supplement) => {
    const match = /[\d.]+/.exec(supplement.costPerDay);
    return sum + (match ? parseFloat(match[0]) : 0);
  }, 0);
}

/** "$4.12/day total". */
export function stackCostLabel(supplements: Supplement[]): string {
  return `$${stackCostPerDay(supplements).toFixed(2)}/day total`;
}

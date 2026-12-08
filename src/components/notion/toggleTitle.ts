import type { SystemStatus } from "./systemStatus";
import type { RichText } from "./types";

/** One piece of a dropdown's title line, in order. */
export type ToggleTitleSegment =
  /** A run of the title; `soft` runs come after the arrow (secondary ink). */
  | { kind: "run"; run: RichText; soft: boolean }
  /** A "→" drawn as Phosphor's ArrowRight. */
  | { kind: "arrow" }
  /** The system's status dot. */
  | { kind: "dot"; status: SystemStatus };

const LEADING_ARROW = /^\s*→\s*/u;

/**
 * A dropdown title as NotionToggle draws it: a run that opens with "→" has
 * the arrow drawn as an icon and the words after it softened, and the status
 * dot sits right after the system's name, before the first arrow when there
 * is one, else after the last run. Pure, so the iOS app is tested against it.
 */
export function splitToggleTitle(
  title: RichText[],
  status?: SystemStatus,
): ToggleTitleSegment[] {
  const arrowAt = title.findIndex((run) => LEADING_ARROW.test(run.text));
  const segments: ToggleTitleSegment[] = [];
  title.forEach((run, index) => {
    const match = LEADING_ARROW.exec(run.text);
    if (!match) {
      segments.push({ kind: "run", run, soft: arrowAt !== -1 && index > arrowAt });
      return;
    }
    if (index === arrowAt && status) segments.push({ kind: "dot", status });
    segments.push({ kind: "arrow" });
    const remaining = run.text.slice(match[0].length);
    if (remaining) {
      segments.push({ kind: "run", run: { ...run, text: remaining }, soft: true });
    }
  });
  if (arrowAt === -1 && status) segments.push({ kind: "dot", status });
  return segments;
}

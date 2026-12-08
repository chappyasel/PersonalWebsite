/**
 * The weightlifting dashboard's words and small rules outside its three
 * charts: the header, the story, the section order, the Featured Lifts
 * table, the sync line, and All Exercises' controls. Pure, so the iOS app's
 * native Lifts tab can be checked against the same answers
 * (`src/lib/weightlifting/parity`).
 */
import { EXERCISE_SORTS, type ExerciseSort } from "./exerciseDirectory";

import { formatRelativeTime } from "~/lib/util";

export const DASHBOARD_TITLE = "Chappy's Weightlifting";

/** The story under the header; `link` is the linked phrase inside it. */
export const DASHBOARD_STORY = {
  before: "Every workout and every set since 2017 – all logged in ",
  link: "an app I originally built in high school",
  after:
    "! I'm a competitive natural bodybuilder and nerding out over the data is half the fun: everything on this page comes straight from that log and learnings over the years!",
  href: "https://apps.apple.com/us/app/id1266077653",
} as const;

/** The sections in page order, each with the Phosphor icon its header
 * draws (bold, except All Exercises' regular barbell). */
export const DASHBOARD_SECTIONS = [
  { id: "history", title: "Training History", icon: "ChartBar" },
  { id: "featured", title: "Featured Lifts", icon: "Trophy" },
  { id: "progression", title: "Strength Progression", icon: "ChartLineUp" },
  { id: "calendar", title: "All Workouts", icon: "CalendarDots" },
  { id: "exercises", title: "All Exercises", icon: "Barbell" },
] as const;

/** Each section's error card names what failed to load. */
export const SECTION_ERROR_LABELS = {
  history: "training history",
  featured: "personal records",
  progression: "strength progression",
  calendar: "workout calendar",
  exercises: "exercises",
} as const;

export const FEATURED_LABELS = {
  exercise: "Exercise",
  oneRM: "Est. 1RM",
  empty: "No records found.",
} as const;

export type PersonalRecord = {
  exerciseName: string;
  category: string;
  bestOneRM: number;
  reps: number;
  weight: number;
  instanceCount: number;
  slug: string | null;
};

/** The Featured Lifts table: the chart's lifts, strongest first. */
export function featuredRecords(
  records: readonly PersonalRecord[],
  selected: readonly string[],
): PersonalRecord[] {
  return records
    .filter((r) => selected.includes(r.exerciseName))
    .sort((a, b) => b.bestOneRM - a.bestOneRM);
}

/** A table row's text: "52 instances", "331 lbs", "10x246". */
export function featuredRowText(record: PersonalRecord) {
  return {
    instances: `${record.instanceCount} instance${record.instanceCount !== 1 ? "s" : ""}`,
    oneRM: `${Math.round(record.bestOneRM)} lbs`,
    set: `${record.reps}x${Math.round(record.weight)}`,
  };
}

/** `getSyncStatus`: Dates on the site, ISO strings in the app's JSON. */
export type SyncStatus = {
  latest: { status: string } | null;
  lastSuccess: { triggeredBy: string } | null;
  dataReceivedAt: Date | string | null;
  latestWorkoutAt: Date | string | null;
  phoneSyncedAt: Date | string | null;
};

/**
 * The line under the title and the details its tooltip shows. Null when
 * nothing has synced. Dates are in the reader's zone unless `timeZone` is
 * given; the parity vectors pin one.
 */
export function syncStatusText(
  data: SyncStatus,
  now: Date = new Date(),
  timeZone?: string,
): { line: string; failed: boolean; details: string[] } | null {
  // Prefer the phone's upload time (the actual sync); fall back to when
  // the server ingested the data if S3 metadata is unavailable
  const syncedAt = data.phoneSyncedAt ?? data.dataReceivedAt;
  if (!syncedAt) return null;
  const failed = data.latest?.status === "failed";
  const details = [
    `Phone synced ${new Date(syncedAt).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    })}`,
  ];
  if (data.latestWorkoutAt) {
    details.push(
      `Last workout ${new Date(data.latestWorkoutAt).toLocaleDateString(
        "en-US",
        { month: "short", day: "numeric", year: "numeric", timeZone },
      )}`,
    );
  }
  if (data.dataReceivedAt) {
    details.push(
      `Ingested ${formatRelativeTime(data.dataReceivedAt, now)} · ${data.lastSuccess?.triggeredBy}`,
    );
  }
  if (failed) details.push("Last sync attempt failed");
  return {
    line: `Synced ${formatRelativeTime(syncedAt, now)}`,
    failed,
    details,
  };
}

export const EXERCISE_SORT_LABELS: Record<ExerciseSort, string> = {
  recent: "Most recent",
  instances: "Most instances",
  name: "Name",
};

export const DIRECTORY_LABELS = {
  search: "Search exercises",
  allCategories: "All categories",
  category: "Exercise category",
  sort: "Sort exercises",
  showMore: "Show more exercises",
  noMatches: "No exercises match your search.",
  empty: "No exercises logged yet.",
} as const;

export const DIRECTORY_DEFAULT_SORT: ExerciseSort = EXERCISE_SORTS[0];

/** All Exercises shows this many rows, and this many more per tap. */
export const DIRECTORY_PAGE_SIZE = 25;

export function directoryCountLabel(count: number): string {
  return `${count} ${count === 1 ? "exercise" : "exercises"}`;
}

/** A directory row's text: "320 instances", "Last Nov 19, 2026". */
export function directoryInstancesLabel(count: number): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "instance" : "instances"}`;
}

/** The category menu's options: every category present, alphabetical. */
export function directoryCategories(
  entries: readonly { category: string }[],
): string[] {
  return [...new Set(entries.map((e) => e.category))].sort();
}

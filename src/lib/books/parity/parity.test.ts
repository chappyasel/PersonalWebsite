import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { SORT_OPTIONS } from "~/app/books/components/BookSort";
import { FILTER_SWITCHES, TAG_SORT_MODES } from "~/app/books/lib/filters";
import { searchParamsParsers } from "~/app/books/lib/searchParams";
import type { AnalyticsEventProperties } from "~/lib/analytics";

import { SHELF_ANALYTICS, buildManifest, buildVectors } from "./buildParity";

/**
 * The iOS app's native shelf is tested against manifest.json and
 * vectors.json (`ios/ChappyTests/ShelfParityTests.swift`). These tests keep
 * both files equal to what the web shelf's own modules produce, so a change
 * to the site's shelf fails here until the files are regenerated, and then
 * fails the Swift tests until the app follows.
 *
 * Regenerate with `pnpm generate:books-parity`.
 */

const update = process.env.BOOKS_PARITY_UPDATE === "1";

function checkFile(name: string, value: unknown) {
  const path = fileURLToPath(new URL(`./${name}`, import.meta.url));
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (update) {
    writeFileSync(path, text);
    return;
  }
  const committed = readFileSync(path, "utf8");
  expect(
    committed,
    `${name} is stale: run \`pnpm generate:books-parity\`, then make the iOS shelf pass ios/ChappyTests`,
  ).toBe(text);
}

describe("books shelf parity files", () => {
  // Vectors group finished-date sections by local year; the fixture keeps
  // every date clear of New Year in any zone, so this holds in CI too.
  it("manifest.json matches the web shelf's controls", () => {
    checkFile("manifest.json", buildManifest());
  });

  it("vectors.json matches the web shelf's answers", () => {
    checkFile("vectors.json", buildVectors());
  });
});

describe("books shelf manifest", () => {
  const manifest = buildManifest();

  it("lists the sort menu BookSort renders", () => {
    expect(manifest.sort.options.map((o) => [o.field, o.label])).toEqual(
      SORT_OPTIONS.map((o) => [o.field, o.label]),
    );
  });

  it("lists the switches and tag orders BookFilters renders", () => {
    expect(manifest.filters.switches.map((s) => s.param)).toEqual(
      FILTER_SWITCHES.map((s) => s.param),
    );
    expect(manifest.filters.tagSortModes).toEqual(TAG_SORT_MODES);
  });

  it("lists every parameter the shelf reads from its address", () => {
    expect(manifest.url.params.map((p) => p.key)).toEqual(
      Object.keys(searchParamsParsers),
    );
  });

  it("names events in the analytics contract", () => {
    const events: (keyof AnalyticsEventProperties)[] = [
      SHELF_ANALYTICS.shelfVisit.event,
      SHELF_ANALYTICS.linkCopied.event,
    ];
    expect(events).toEqual(["deep_page_entered", "book_link_copied"]);
    expect(SHELF_ANALYTICS.shelfVisit.properties.page).toBe("books");
    const copied: (keyof AnalyticsEventProperties["book_link_copied"])[] = [
      ...SHELF_ANALYTICS.linkCopied.properties,
    ];
    expect(copied).toEqual(["book_id", "book_title"]);
  });
});

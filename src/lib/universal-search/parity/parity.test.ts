import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { COMMAND_ENTRIES } from "../registry";

import { buildManifest, buildVectors } from "./buildParity";

/**
 * The iOS app's native Search tab is tested against search-manifest.json
 * and search-vectors.json (`ios/ChappyTests/SearchParityTests.swift`). These tests keep
 * both files equal to what the Command palette's own modules produce, so a
 * change to the palette's corpus, ranking or layout fails here until the
 * files are regenerated, and then fails the Swift tests until the app
 * follows.
 *
 * Regenerate with `pnpm generate:search-parity`.
 */

const update = process.env.SEARCH_PARITY_UPDATE === "1";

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
    `${name} is stale: run \`pnpm generate:search-parity\`, then make the iOS Search tab pass ios/ChappyTests`,
  ).toBe(text);
}

describe("universal search parity files", () => {
  it("search-manifest.json matches the palette's corpus and words", () => {
    checkFile("search-manifest.json", buildManifest());
  });

  it("search-vectors.json matches the palette's answers", () => {
    checkFile("search-vectors.json", buildVectors());
  });
});

describe("universal search manifest", () => {
  it("lists every destination and no action", () => {
    expect(buildManifest().destinations.map((entry) => entry.id)).toEqual(
      COMMAND_ENTRIES.filter((entry) => entry.kind === "destination").map(
        (entry) => entry.id,
      ),
    );
  });
});

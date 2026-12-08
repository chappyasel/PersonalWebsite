import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { AnalyticsEventProperties } from "~/lib/analytics";

import { buildManifest, buildVectors } from "./buildParity";

/**
 * The iOS app's native Systems tab is tested against systems-manifest.json and
 * systems-vectors.json (`ios/ChappyTests/SystemsParityTests.swift`). These tests
 * keep both files equal to what the site's own modules and stylesheets
 * produce, so a change to the page's rules fails here until the files are
 * regenerated, and then fails the Swift tests until the app follows.
 *
 * Regenerate with `pnpm generate:systems-parity`.
 */

const update = process.env.SYSTEMS_PARITY_UPDATE === "1";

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
    `${name} is stale: run \`pnpm generate:systems-parity\`, then make the iOS Systems tab pass ios/ChappyTests`,
  ).toBe(text);
}

describe("systems parity files", () => {
  it("systems-manifest.json matches the page's rules", () => {
    checkFile("systems-manifest.json", buildManifest());
  });

  it("systems-vectors.json matches the page's answers", () => {
    checkFile("systems-vectors.json", buildVectors());
  });
});

describe("systems manifest", () => {
  const manifest = buildManifest();

  it("names every section and layer glyph", () => {
    for (const name of Object.values(manifest.glyphs.byId)) {
      expect(name).toMatch(/^[A-Z]\w+$/);
    }
  });

  it("resolves every colour it lists", () => {
    for (const status of manifest.statuses) expect(status.color).not.toBeNull();
    for (const accent of Object.values(manifest.colors.accents)) {
      expect(accent).toBeDefined();
    }
    expect(manifest.notionColors.yellow_background?.color).not.toBeNull();
  });

  it("sends the visit event the site sends", () => {
    const properties: AnalyticsEventProperties["deep_page_entered"] =
      manifest.analytics.visit.properties as AnalyticsEventProperties["deep_page_entered"];
    expect(manifest.analytics.visit.event).toBe("deep_page_entered");
    expect(properties.page).toBe("systems");
  });
});

describe("systems vectors", () => {
  const vectors = buildVectors();

  it("opens a nested dropdown's whole chain", () => {
    expect(vectors.reveal.find((r) => r.id === "deep-think-weeks")?.path).toEqual([
      "the-seven-layers",
      "domain-systems",
      "reading-pipeline",
      "deep-think-weeks",
    ]);
  });

  it("covers every run kind the renderer draws", () => {
    const kinds = new Set(
      vectors.runs.map((r) =>
        r.plain.kind === "text" ? `link:${r.plain.link?.kind ?? "none"}` : r.plain.kind,
      ),
    );
    for (const kind of ["emoji", "mbti", "book", "link:section", "link:site", "link:link", "link:none"]) {
      expect(kinds).toContain(kind);
    }
  });
});

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { DASHBOARD_SECTIONS } from "~/app/weightlifting/lib/dashboard";
import { wlSearchParams } from "~/app/weightlifting/lib/searchParams";
import type { AnalyticsEventProperties } from "~/lib/analytics";

import { LIFTS_ANALYTICS, buildManifest, buildVectors } from "./buildParity";

/**
 * The iOS app's native Lifts tab is tested against lifts-manifest.json and
 * lifts-vectors.json (`ios/ChappyTests/LiftsParityTests.swift`). These
 * tests keep both files equal to what the dashboard's own modules produce,
 * so a change to the dashboard fails here until the files are regenerated,
 * and then fails the Swift tests until the app follows.
 *
 * Regenerate with `pnpm generate:lifts-parity`.
 */

const update = process.env.LIFTS_PARITY_UPDATE === "1";

function checkFile(name: string, value: unknown) {
  const path = fileURLToPath(new URL(`./${name}`, import.meta.url));
  // Arrays of numbers and strings stay on one line
  const text = `${JSON.stringify(value, null, 2).replace(
    /\[\n\s*((?:-?[\d.e+-]+|null|"[^"\n]*")(?:,\n\s*(?:-?[\d.e+-]+|null|"[^"\n]*"))*)\n\s*\]/g,
    (_, items: string) => `[${items.split(/,\n\s*/).join(", ")}]`,
  )}\n`;
  if (update) {
    writeFileSync(path, text);
    return;
  }
  const committed = readFileSync(path, "utf8");
  expect(
    committed,
    `${name} is stale: run \`pnpm generate:lifts-parity\`, then make the iOS Lifts tab pass ios/ChappyTests`,
  ).toBe(text);
}

describe("lifts dashboard parity files", () => {
  // The fixture's "now" sits mid-month at 18:00 UTC, so local-time month
  // math lands on the same dates in any zone CI runs in.
  it("lifts-manifest.json matches the dashboard's controls", () => {
    checkFile("lifts-manifest.json", buildManifest());
  });

  it("lifts-vectors.json matches the dashboard's answers", () => {
    checkFile("lifts-vectors.json", buildVectors());
  });
});

describe("lifts dashboard manifest", () => {
  const manifest = buildManifest();

  it("lists every parameter the dashboard reads from its address", () => {
    expect(manifest.url.params).toEqual(Object.keys(wlSearchParams));
  });

  it("lists the five sections in page order", () => {
    expect(manifest.dashboard.sections.map((s) => s.title)).toEqual(
      DASHBOARD_SECTIONS.map((s) => s.title),
    );
  });

  it("names an event in the analytics contract", () => {
    const event: keyof AnalyticsEventProperties = LIFTS_ANALYTICS.visit.event;
    expect(event).toBe("deep_page_entered");
    expect(LIFTS_ANALYTICS.visit.properties.page).toBe("weightlifting");
  });
});

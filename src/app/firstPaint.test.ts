import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** A stylesheet in the root head holds every page's first paint until its host
 * answers. Adobe's took two servers, for a font only the Field Notes album uses. */
it("keeps other hosts' stylesheets out of the root document's head", () => {
  const layout = readFileSync("src/app/layout.tsx", "utf8");
  expect(layout).not.toMatch(/rel="stylesheet"[^>]*href="https?:/);
  expect(layout).not.toContain("typekit");
});

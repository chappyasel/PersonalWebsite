import fs from "node:fs";
import { describe, expect, it } from "vitest";

/** Each plant carries its own baked textures. Mounted without
 * `variant="authored"` it takes the shared atlas and shows the wrong colours,
 * and nothing else fails. */
const MOUNTS = [
  "Scene.tsx",
  "units/ShelfSucculent.tsx",
  "units/UnitAbout.tsx",
  "units/UnitProjects.tsx",
  "units/UnitSystems.tsx",
  "units/UnitTalks.tsx",
];
const PLANT =
  /url="\/models\/(?:cactus|monstera|pothos|potted-plant|sansevieria|succulent-pot|yucca-plant)\.glb"/g;

describe("plant mounts", () => {
  it.each(MOUNTS)("%s keeps each plant's own material", (file) => {
    const source = fs.readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
    const mounts = [...source.matchAll(PLANT)];
    expect(mounts.length).toBeGreaterThan(0);
    for (const { index } of mounts)
      expect(source.slice(index, source.indexOf("/>", index))).toContain(
        'variant="authored"',
      );
  });
});

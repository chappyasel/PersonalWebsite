import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BADGE_THEMES } from "./tagColors";

describe("BADGE_THEMES", () => {
  it("matches the --badge-* values in globals.css, light then dark", () => {
    const css = readFileSync(
      join(process.cwd(), "src/styles/globals.css"),
      "utf8",
    );
    const read = (name: string) =>
      [...css.matchAll(new RegExp(`--badge-${name}:\\s*(\\d+)%`, "g"))].map(
        (match) => Number(match[1]),
      );
    const saturation = read("bg-saturation");
    const bg = read("bg-lightness");
    const fg = read("fg-lightness");
    expect(saturation).toHaveLength(2);
    expect({
      light: {
        saturation: saturation[0],
        bgLightness: bg[0],
        fgLightness: fg[0],
      },
      dark: {
        saturation: saturation[1],
        bgLightness: bg[1],
        fgLightness: fg[1],
      },
    }).toEqual(BADGE_THEMES);
  });
});

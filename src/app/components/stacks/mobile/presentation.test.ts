import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CARD_BESIDE_GAP_PX,
  CARD_BESIDE_ROOM_QUERY,
  CARD_BESIDE_WIDTH,
  cardBesideRoom,
  cardBesideWidthPx,
  interactionProfileForPointer,
  presentationProfileForViewport,
} from "./presentation";

describe("presentation and interaction profiles", () => {
  it("selects presentation only from geometry", () => {
    expect(presentationProfileForViewport(390, 844)).toBe("portrait");
    expect(presentationProfileForViewport(768, 1024)).toBe("portrait");
    expect(presentationProfileForViewport(844, 390)).toBe("short-landscape");
    expect(presentationProfileForViewport(1199, 900)).toBe("wide");
    expect(presentationProfileForViewport(1200, 1600)).toBe("wide");
  });

  it("classifies every actual pointer event independently", () => {
    expect(interactionProfileForPointer("touch")).toBe("coarse");
    expect(interactionProfileForPointer("mouse")).toBe("fine");
    expect(interactionProfileForPointer("pen")).toBe("fine");
  });
});

describe("the section card beside the room", () => {
  const css = readFileSync(
    new URL("../illustration/roomBootShell.css", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  /** Answers the query for a window, one term at a time. */
  const matches = (query: string, width: number, height: number) =>
    query.split(" and ").every((term) => {
      if (term === "(orientation: landscape)") return width > height;
      // Only min and max: the build breaks `width < 1200px` in here.
      const [, limit, name, px] =
        /^\((min|max)-(width|height): ([\d.]+)px\)$/.exec(term) ?? [];
      if (!name) throw new Error(`Unknown term ${term}`);
      const value = name === "width" ? width : height;
      return limit === "max" ? value <= Number(px) : value >= Number(px);
    });

  it.each([
    ["an open iPhone Duo in Safari", 951, 584, true],
    ["an open iPhone Duo", 951, 669, true],
    ["an iPad mini on its side", 1024, 690, true],
    ["the widest window under the desktop layout", 1199, 700, true],
    ["an open iPhone Duo held tall", 669, 866, false],
    ["a closed iPhone Duo", 466, 678, false],
    ["an iPhone", 402, 874, false],
    ["a large iPhone on its side", 956, 440, false],
    ["an iPad held tall", 820, 1180, false],
    ["the desktop layout", 1200, 700, false],
  ])("%s", (_, width, height, beside) => {
    expect(cardBesideRoom(width, height)).toBe(beside);
    expect(matches(CARD_BESIDE_ROOM_QUERY, width, height)).toBe(beside);
  });

  it("is drawn from the same numbers before script runs", () => {
    expect(css).toContain(`@media ${CARD_BESIDE_ROOM_QUERY} {`);
    expect(css).toContain(
      `--room-inset-card: calc(${CARD_BESIDE_GAP_PX}px + ${CARD_BESIDE_WIDTH})`,
    );
    expect(cardBesideWidthPx(800)).toBe(320);
    expect(cardBesideWidthPx(951)).toBeCloseTo(370.89);
    expect(cardBesideWidthPx(1199)).toBe(400);
  });
});

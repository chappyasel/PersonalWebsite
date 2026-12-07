import {
  CalendarBlankIcon,
  ClockIcon,
} from "@phosphor-icons/react/dist/ssr";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SORT_OPTIONS } from "./BookSort";

const sortOption = (field: string) =>
  SORT_OPTIONS.find((option) => option.field === field);
const detailSource = readFileSync(
  new URL("./BookDetailContent.tsx", import.meta.url),
  "utf8",
);

describe("book metadata icons", () => {
  it("uses the blank calendar for the publication sort", () => {
    expect(sortOption("publicationYear")).toMatchObject({
      label: "Published",
      icon: CalendarBlankIcon,
    });
  });

  it("uses the read-date clock for completed readings", () => {
    expect(sortOption("finished")).toMatchObject({
      label: "Read Date",
      icon: ClockIcon,
    });
    expect(detailSource).toMatch(
      /key="read"[\s\S]*?icon=\{<ClockIcon size=\{14\} weight="bold" \/>\}/,
    );
    expect(detailSource).toMatch(
      /index > 0[\s\S]*?<ArrowsClockwiseIcon[\s\S]*?: \([\s\S]*?<ClockIcon/,
    );
  });
});

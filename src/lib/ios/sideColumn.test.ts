import { describe, expect, it } from "vitest";

import { wantsSideCover } from "./sideColumn";

describe("the sky beside an iPhone Duo's side column", () => {
  it("asks for the column only when the window is wider than the page", () => {
    const closed = { innerWidth: 382, outerWidth: 466, insets: 0 };
    expect(wantsSideCover({ ...closed, covering: false })).toBe(true);
    const phone = { innerWidth: 402, outerWidth: 402, insets: 0 };
    expect(wantsSideCover({ ...phone, covering: false })).toBe(false);
  });

  it("keeps it while the column is there and gives it back on a fold", () => {
    const covered = { innerWidth: 466, outerWidth: 466, covering: true };
    expect(wantsSideCover({ ...covered, insets: 84 })).toBe(true);
    expect(wantsSideCover({ ...covered, insets: 0 })).toBe(false);
  });
});

import { expect, it } from "vitest";

import { DOC_SKY_PAINT, isMorningTime, skyBackground } from "./docCards";

// The covers' backgrounds as DocCard wrote them before the paints became
// data, so moving them into docCards.ts changed no pixel.
it("draws each cover's sky as before", () => {
  expect(skyBackground(DOC_SKY_PAINT.day)).toBe(
    "radial-gradient(62% 58% at 92% 100%, #f5c78dcc, transparent 70%), linear-gradient(180deg, #126bb0 0%, #4f8ab3 62%, #6a9aba 100%)",
  );
  expect(skyBackground(DOC_SKY_PAINT.dawn)).toBe(
    [
      "radial-gradient(70% 62% at 78% 104%, #ffd08ae6, #ff9f6a80 42%, transparent 74%)",
      "radial-gradient(circle at 18% 22%, #ffffff8c 0 1px, transparent 1.7px)",
      "radial-gradient(circle at 41% 12%, #ffffffa6 0 1px, transparent 1.7px)",
      "radial-gradient(circle at 9% 44%, #ffffff66 0 1px, transparent 1.7px)",
      "radial-gradient(62% 58% at 92% 100%, #ffcf8ae6, transparent 70%)",
      "linear-gradient(180deg, #243761 0%, #7c6f96 62%, #d8a27a 100%)",
    ].join(", "),
  );
  const night = skyBackground(DOC_SKY_PAINT.night);
  expect(night.startsWith(
    "radial-gradient(circle at 12% 24%, #ffffffd9 0 1px, transparent 1.7px), radial-gradient(circle at 21% 62%, #ffffff8c 0 1px, transparent 1.7px)",
  )).toBe(true);
  expect(night.endsWith(
    "radial-gradient(circle at 7% 58%, #ffffff80 0 1px, transparent 1.7px), radial-gradient(62% 58% at 92% 100%, #e07c3e73, transparent 70%), linear-gradient(180deg, #1c284d 0%, #2e3e67 62%, #2b3050 100%)",
  )).toBe(true);
  expect(DOC_SKY_PAINT.night.lights).toBe(1);
  expect(DOC_SKY_PAINT.dawn.lights).toBe(0.55);
});

it("reads a beat's half of the day from its time", () => {
  expect(isMorningTime("3:45am")).toBe(true);
  expect(isMorningTime("9:15PM")).toBe(false);
});

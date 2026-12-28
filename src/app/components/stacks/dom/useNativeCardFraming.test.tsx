// @vitest-environment jsdom
import { getPanelFraming, publishPanelFraming } from "../store";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { nativeCardCoverage } from "./nativeCard";
import { useNativeCardFraming } from "./useNativeCardFraming";

const early = { peek: 168, vh: 520, away: false };
const settled = { peek: 235, vh: 783, away: false };

afterEach(() => {
  cleanup();
  publishPanelFraming(null);
});

it("frames the app's last card position again once the page has its full size", () => {
  const { result, rerender } = renderHook(useNativeCardFraming, {
    initialProps: early,
  });
  result.current(235, 0);
  expect(getPanelFraming()?.coverage).toBe(nativeCardCoverage(235, 168, 520));

  rerender(settled);
  expect(getPanelFraming()).toEqual({
    coverage: nativeCardCoverage(235, 235, 783),
    expansion: 0,
  });
});

it("trusts the app's sizes over a page that never hears it grew", () => {
  const { result } = renderHook(useNativeCardFraming, { initialProps: early });
  result.current(235, 0, { vh: 783, peek: 235 });
  expect(getPanelFraming()?.coverage).toBe(nativeCardCoverage(235, 235, 783));
});

it("frames nothing before the app reports, or while the card is away", () => {
  const { result, rerender } = renderHook(useNativeCardFraming, {
    initialProps: early,
  });
  rerender(settled);
  expect(getPanelFraming()).toBeNull();

  rerender({ ...settled, away: true });
  result.current(235, 0);
  expect(getPanelFraming()).toBeNull();
});

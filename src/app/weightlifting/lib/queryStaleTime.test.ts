import { QUERY_STALE_TIME, cachedQueryStaleTime } from "./utils";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
});

it("accepts older cached data on arrival than in a tab left open", () => {
  expect(cachedQueryStaleTime()).toBe(6 * 60 * 60 * 1000);
  vi.useFakeTimers({ now: Date.now() + QUERY_STALE_TIME });
  expect(cachedQueryStaleTime()).toBe(QUERY_STALE_TIME);
});

// @vitest-environment jsdom
import { RenderTimeProvider, useNow, useStableDay, useToday } from "./renderTime";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RENDERED_AT = Date.parse("2026-12-20T09:00:00Z");
const stableDays: Date[] = [];

function Probe() {
  const now = useNow();
  stableDays.push(useStableDay());
  return (
    <p>
      {now.toISOString()} {useToday()}
    </p>
  );
}

const page = (
  <RenderTimeProvider at={RENDERED_AT}>
    <Probe />
  </RenderTimeProvider>
);

async function hydrateAt(visit: string) {
  vi.setSystemTime(RENDERED_AT);
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  const served = container.textContent;
  vi.setSystemTime(new Date(visit));
  stableDays.length = 0;
  const onRecoverableError = vi.fn();
  await act(async () => {
    hydrateRoot(container, page, { onRecoverableError });
  });
  return { served, shown: container.textContent, onRecoverableError };
}

describe("render time", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("hydrates an old page without a mismatch, then shows the visitor's time", async () => {
    const { served, shown, onRecoverableError } = await hydrateAt(
      "2026-12-22T20:00:00Z",
    );
    expect(served).toBe("2026-12-20T09:00:00.000Z 2026-12-20");
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(shown).toContain("2026-12-22T20:00:00.000Z 2026-12-22");
    expect(stableDays.at(-1)).not.toBe(stableDays[0]);
  });

  it("keeps the chart's day identical when the visit is the same day", async () => {
    await hydrateAt("2026-12-20T18:00:00Z");
    expect(stableDays.length).toBeGreaterThan(1);
    expect(new Set(stableDays).size).toBe(1);
  });
});

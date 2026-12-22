import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { expect, it, vi } from "vitest";

import { loadWeightLogRecords } from "./database";

it("sends every read at once inside one read-only snapshot", async () => {
  let waiting = 0;
  let release: (() => void) | undefined;
  const allSent = new Promise<void>((resolve) => (release = resolve));
  const tx = {
    select: () => ({
      // Each read answers only once all seven are waiting, so a loader that
      // awaits them one at a time never finishes.
      from: async () => {
        if (++waiting === 7) release?.();
        await allSent;
        return [];
      },
    }),
  };
  const transaction = vi.fn((read: (tx: unknown) => unknown) => read(tx));
  const records = await loadWeightLogRecords({
    transaction,
  } as unknown as PostgresJsDatabase);
  expect(Object.keys(records)).toHaveLength(7);
  expect(transaction).toHaveBeenCalledTimes(1);
  expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
});

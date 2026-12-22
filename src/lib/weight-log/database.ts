import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import {
  weightLogBodyFatRecollections,
  weightLogPhases,
  weightLogPlannedWeeks,
  weightLogScans,
  weightLogSetPoints,
  weightLogStrengthHistory,
  weightLogWeighIns,
} from "~/server/db/schema";

import type { WeightLogRecords } from "./records";

/**
 * Read every Weight Log table from one consistent snapshot, without writing.
 * The reads are sent together on the transaction's connection, so they cost
 * one round trip instead of seven.
 */
export async function loadWeightLogRecords<
  Schema extends Record<string, unknown>,
>(db: PostgresJsDatabase<Schema>): Promise<WeightLogRecords> {
  return db.transaction(
    async (tx) => {
      const [
        weighIns,
        phases,
        plannedWeeks,
        setPoints,
        scans,
        recollections,
        strength,
      ] = await Promise.all([
        tx.select().from(weightLogWeighIns),
        tx.select().from(weightLogPhases),
        tx.select().from(weightLogPlannedWeeks),
        tx.select().from(weightLogSetPoints),
        tx.select().from(weightLogScans),
        tx.select().from(weightLogBodyFatRecollections),
        tx.select().from(weightLogStrengthHistory),
      ]);
      return {
        weighIns,
        phases,
        plannedWeeks,
        setPoints,
        scans,
        recollections,
        strength,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/**
 * Read only what the owner's weekly table needs: weigh-ins, phases, and
 * planned weeks. The three reads run in parallel on separate connections, so
 * the page waits one round trip instead of three; the owner is the only
 * writer, so they see one state.
 */
export async function loadWeekRecords<Schema extends Record<string, unknown>>(
  db: PostgresJsDatabase<Schema>,
): Promise<WeightLogRecords> {
  const [weighIns, phases, plannedWeeks] = await Promise.all([
    db.select().from(weightLogWeighIns),
    db.select().from(weightLogPhases),
    db.select().from(weightLogPlannedWeeks),
  ]);
  return {
    weighIns,
    phases,
    plannedWeeks,
    setPoints: [],
    scans: [],
    recollections: [],
    strength: [],
  };
}

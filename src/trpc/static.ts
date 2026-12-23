import { createHydrationHelpers } from "@trpc/react-query/rsc";
import { cache } from "react";
import "server-only";

import { type AppRouter, createCaller } from "~/server/api/root";
import { db } from "~/server/db";

import { createQueryClient } from "./query-client";

/**
 * `~/trpc/server` for a page Next can prerender. That one reads the request's
 * headers and session cookie, which makes every page that touches it render on
 * each visit. This one calls procedures as an anonymous visitor, so use it for
 * public procedures only.
 */
const getQueryClient = cache(() => createQueryClient());
const caller = createCaller(() => ({
  db,
  session: null,
  headers: new Headers({ "x-trpc-source": "rsc" }),
}));

export const { trpc: staticApi, HydrateClient: StaticHydrateClient } =
  createHydrationHelpers<AppRouter>(caller, getQueryClient);

/**
 * Call after awaiting the page's prefetches, which swallow their errors. A
 * failed query would otherwise be cached into the page until it next
 * revalidates. Throwing makes Next keep serving the last good copy instead.
 * A build has no last good copy and must not fail over one query, so there the
 * page goes out without the data and the browser fetches it.
 */
export function assertPrefetched() {
  const failed = getQueryClient()
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.status === "error");
  if (failed.length === 0) return;
  const message = `Static prefetch failed: ${failed.map((query) => query.queryHash).join(", ")}`;
  const cause = failed[0]?.state.error;
  if (process.env.NEXT_PHASE === "phase-production-build") {
    console.error(message, cause);
    return;
  }
  throw new Error(message, { cause });
}

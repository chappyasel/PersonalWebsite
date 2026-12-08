import { searchParamsParsers } from "./searchParams";
import {
  type inferParserType,
  createLoader,
  createSerializer,
} from "nuqs/server";

/** Where the shelf lives. A shared shelf link starts here. */
export const SHELF_ORIGIN = "https://books.chappyasel.com";

/**
 * The shelf's query string for a set of values, as nuqs writes it into the
 * address bar: defaults and nulls left out, keys in `searchParamsParsers`
 * order. Empty when every value is a default.
 */
export const serializeShelfParams = createSerializer(searchParamsParsers);

/** Reads every shelf parameter from a query string, defaults filled in. */
export const loadShelfParams = createLoader(searchParamsParsers);

export type ShelfParams = inferParserType<typeof searchParamsParsers>;

/** A link to the shelf as it looks with these values. */
export function shelfHref(values: Partial<ShelfParams>): string {
  return `${SHELF_ORIGIN}/${serializeShelfParams(values)}`;
}

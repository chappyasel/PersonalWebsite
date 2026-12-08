import { wlSearchParams } from "./searchParams";
import { createLoader, createSerializer } from "nuqs/server";

/** Where the dashboard lives. The iOS app opens these links natively. */
export const DASHBOARD_ORIGIN = "https://www.chappyasel.com/weightlifting";

/**
 * The dashboard's query string as nuqs writes it into the address bar:
 * defaults and nulls left out, keys in `wlSearchParams` order.
 */
export const serializeDashboardParams = createSerializer(wlSearchParams);

/** Reads every dashboard parameter from a query string, defaults filled
 * in. `year` defaults to the year the module loaded in. */
export const loadDashboardParams = createLoader(wlSearchParams);

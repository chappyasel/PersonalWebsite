"use client";

import type { PostHog } from "posthog-js";

import { collapsePrivatePath } from "~/lib/error-reporting/sanitize";

export type HomepageDeliveryMode = "world" | "flat";
export type HomepageDeliveryReason =
  | "world"
  | "reduced_motion"
  | "save_data"
  | "webgl_unavailable"
  | "runtime_fallback";
export type HomepageBootOutcome =
  | "ready"
  | "render_error"
  | "context_lost"
  | "timeout";
export type HomepageBootPath = "cold" | "warm";
export type HomepageSection =
  | "about"
  | "books"
  | "training"
  | "systems"
  | "projects"
  | "blog"
  | "talks";
export type HomepagePortalDestination =
  | "books"
  | "weightlifting"
  | "liarsdice"
  | "manual"
  | "systems"
  | "routine"
  | "blog"
  | "weight-log"
  | "external";
export type ContactMethod =
  | "linkedin"
  | "x"
  | "instagram"
  | "github"
  | "medium"
  | "musings";
export type DeepPage =
  | "books"
  | "weightlifting"
  | "manual"
  | "routine"
  | "systems"
  | "liars_dice"
  | "golf";
export type UniversalSearchProvider =
  | "public-content"
  | "server"
  | "books"
  | "weightlifting"
  | "dad";
export type UniversalSearchProviderOutcome = "success" | "error" | "aborted";
export type UniversalSearchGroup =
  | "destinations"
  | "books"
  | "public-writing"
  | "weightlifting"
  | "dad"
  | "actions";
export type UniversalSearchResultKind = "destination" | "content" | "action";
export type UniversalSearchMatchKind =
  | "exact"
  | "prefix"
  | "token-prefix"
  | "substring"
  | "alias"
  | "metadata"
  | "body";

/**
 * Historical PostHog contract. Portal activations keep the original event and
 * property names so existing funnels continue without a dual-write transition
 * that would count one activation twice.
 */
export const HOMEPAGE_PORTAL_ACTIVATED_EVENT =
  "homepage_door_activated" as const;

/** The complete first-party event contract. Add events here before capture. */
export type AnalyticsEventProperties = {
  homepage_delivery: {
    mode: HomepageDeliveryMode;
    reason: HomepageDeliveryReason;
  };
  homepage_world_boot: {
    outcome: HomepageBootOutcome;
    duration_ms: number;
    boot_path: HomepageBootPath;
  };
  homepage_world_runtime_fallback: {
    mode: "flat";
    reason: "runtime_fallback";
    cause: Exclude<HomepageBootOutcome, "ready">;
    duration_ms: number;
  };
  homepage_performance_diagnostic: {
    schema_version: 4;
    diagnostic_run_id: string;
    diagnostic_report_id: string;
    diagnostic_build_id: string;
    report_kind:
      | "diagnostic_start"
      | "boot_checkpoint"
      | "boot_complete"
      | "runtime_checkpoint"
      | "runtime";
    capture_reason:
      | "diagnostic_started"
      | "slow_boot_checkpoint"
      | "boot_terminal"
      | "post_reveal_checkpoint"
      | "post_reveal_window"
      | "boot_failed"
      | "capture_deadline"
      | "pagehide";
    checkpoint_index: number | null;
    instrumented: true;
    elapsed_ms: number;
    boot_status:
      | "unstarted"
      | "ineligible"
      | "booting"
      | "revealing"
      | "illustrated"
      | "flattening"
      | "dissolving"
      | "travelling"
      | "live"
      | "failed"
      | "exited";
    boot_path: HomepageBootPath;
    blocking_gate:
      | "starting"
      | "assets"
      | "firstFrame"
      | "meadow"
      | "opening"
      | null;
    post_reveal_observed_ms: number | null;
    pagehide_persisted: boolean | null;
    diagnostic_hint:
      | "boot_start"
      | "boot_assets"
      | "boot_first_frame"
      | "boot_meadow"
      | "boot_opening"
      | "boot_complete"
      | "runtime_healthy"
      | "runtime_cpu"
      | "runtime_gpu"
      | "runtime_mixed"
      | "runtime_unknown"
      | "insufficient_data";
    test_profile: string | null;
    dominant_constraint: "cpu" | "gpu" | "headroom" | "unknown" | null;
    effective_fps: number | null;
    frame_p95_ms: number | null;
    dropped_frame_ratio: number | null;
    survival_active: boolean | null;
    first_frame_ms: number | null;
    meadow_ready_ms: number | null;
    revealed_ms: number | null;
    live_ms: number | null;
    report_truncated_for_transport: boolean;
    report_bytes: number;
    report: Record<string, unknown>;
  };
  homepage_section_arrived: {
    section: HomepageSection;
    delivery_mode: HomepageDeliveryMode;
  };
  homepage_vision_ride_entered: Record<string, never>;
  homepage_vision_ride_exited: {
    dwell_ms: number;
    exit_method: "button" | "escape" | "disabled" | "error";
  };
  homepage_vision_ride_load_failed: {
    stage: "chunk" | "model" | "shader" | "audio-controller";
  };
  [HOMEPAGE_PORTAL_ACTIVATED_EVENT]: {
    door_id: string;
    section: HomepageSection;
    destination: HomepagePortalDestination;
  };
  homepage_contact_selected: {
    method: ContactMethod;
  };
  deep_page_entered: {
    page: DeepPage;
  };
  book_viewed: {
    book_id: string;
    book_title: string;
    author: string;
    rating: number | null;
    tags: string[];
  };
  book_notion_opened: {
    book_id: string;
    book_title: string;
  };
  book_audible_opened: {
    book_id: string;
    book_title: string;
  };
  book_link_copied: {
    book_id: string;
    book_title: string;
  };
  book_tag_opened: {
    book_id: string;
    book_title: string;
    tag: string;
  };
  universal_search_opened: {
    source: "keyboard";
  };
  universal_search_provider_settled: {
    provider: UniversalSearchProvider;
    duration_ms: number;
    result_count: number;
    outcome: UniversalSearchProviderOutcome;
  };
  universal_search_zero_results: {
    eligible_provider_count: number;
  };
  universal_search_result_selected: {
    group: UniversalSearchGroup;
    kind: UniversalSearchResultKind;
    rank: number;
    match_kind: UniversalSearchMatchKind;
  };
  universal_search_group_expanded: {
    group: UniversalSearchGroup;
    hidden_count: number;
  };
};

export function universalSearchOpenedProperties(): AnalyticsEventProperties["universal_search_opened"] {
  return { source: "keyboard" };
}

export function universalSearchProviderSettledProperties(input: {
  provider: UniversalSearchProvider;
  durationMs: number;
  resultCount: number;
  outcome: UniversalSearchProviderOutcome;
}): AnalyticsEventProperties["universal_search_provider_settled"] {
  return {
    provider: input.provider,
    duration_ms: Math.max(0, Math.round(input.durationMs)),
    result_count: Math.max(0, Math.floor(input.resultCount)),
    outcome: input.outcome,
  };
}

export function universalSearchZeroResultsProperties(
  eligibleProviderCount: number,
): AnalyticsEventProperties["universal_search_zero_results"] {
  return {
    eligible_provider_count: Math.max(0, Math.floor(eligibleProviderCount)),
  };
}

export function universalSearchResultSelectedProperties(input: {
  group: UniversalSearchGroup;
  kind: UniversalSearchResultKind;
  rank: number;
  matchKind: UniversalSearchMatchKind;
}): AnalyticsEventProperties["universal_search_result_selected"] {
  return {
    group: input.group,
    kind: input.kind,
    rank: Math.max(0, Math.floor(input.rank)),
    match_kind: input.matchKind,
  };
}

export function universalSearchGroupExpandedProperties(input: {
  group: UniversalSearchGroup;
  hiddenCount: number;
}): AnalyticsEventProperties["universal_search_group_expanded"] {
  return {
    group: input.group,
    hidden_count: Math.max(0, Math.floor(input.hiddenCount)),
  };
}

export type AnalyticsEvent = keyof AnalyticsEventProperties;
export type AnalyticsCapture = <Event extends AnalyticsEvent>(
  event: Event,
  properties: AnalyticsEventProperties[Event],
) => void;
export type AnalyticsCaptureOnce = <Event extends AnalyticsEvent>(
  dedupeKey: string,
  event: Event,
  properties: AnalyticsEventProperties[Event],
) => void;

type AnalyticsDelivery = <Event extends AnalyticsEvent>(
  event: Event,
  properties: AnalyticsEventProperties[Event],
) => void;

type AnalyticsTransportLoader = () => Promise<AnalyticsDelivery | null>;
type AnalyticsRetryScheduler = (
  retry: () => void,
  failedAttempt: number,
) => boolean;

type QueuedAnalyticsEvent = {
  dedupeKey?: string;
  deliver: (transport: AnalyticsDelivery) => void;
};

export const ANALYTICS_QUEUE_LIMIT = 100;

/**
 * Creates one document-lifecycle interface. The production singleton lives for
 * the life of the loaded JavaScript document; tests can make isolated clients.
 */
export function createAnalyticsInterface({
  loadTransport,
  maxQueueSize = ANALYTICS_QUEUE_LIMIT,
  scheduleRetry,
}: {
  loadTransport: AnalyticsTransportLoader;
  maxQueueSize?: number;
  scheduleRetry?: AnalyticsRetryScheduler;
}): {
  capture: AnalyticsCapture;
  captureOnce: AnalyticsCaptureOnce;
  start: () => Promise<void>;
} {
  const queue: QueuedAnalyticsEvent[] = [];
  const queuedKeys = new Set<string>();
  const deliveredKeys = new Set<string>();
  const queueLimit = Math.max(0, Math.floor(maxQueueSize));
  let transport: AnalyticsDelivery | null = null;
  let loading: Promise<void> | null = null;
  let started = false;
  let disabled = false;
  let retryScheduled = false;
  let failedAttempts = 0;

  const requestRetry = (start: () => Promise<void>) => {
    failedAttempts += 1;
    if (!scheduleRetry || retryScheduled) return;
    try {
      retryScheduled = scheduleRetry(() => {
        retryScheduled = false;
        void start();
      }, failedAttempts);
    } catch {
      retryScheduled = false;
    }
  };

  const flush = (start: () => Promise<void>) => {
    if (!transport) return;

    while (queue.length > 0) {
      const queued = queue[0]!;
      try {
        queued.deliver(transport);
      } catch {
        // Retain the failed event at the head so a later attempt preserves FIFO.
        requestRetry(start);
        return;
      }

      queue.shift();
      failedAttempts = 0;
      if (queued.dedupeKey) {
        queuedKeys.delete(queued.dedupeKey);
        deliveredKeys.add(queued.dedupeKey);
      }
    }
  };

  const start = (): Promise<void> => {
    started = true;
    if (disabled) return Promise.resolve();
    if (transport) {
      flush(start);
      return Promise.resolve();
    }
    if (loading) return loading;

    const attempt = Promise.resolve()
      .then(loadTransport)
      .then((loadedTransport) => {
        if (!loadedTransport) {
          disabled = true;
          queue.length = 0;
          queuedKeys.clear();
          return;
        }
        transport = loadedTransport;
        failedAttempts = 0;
        flush(start);
      })
      .catch(() => {
        // Import/init failures are recoverable. Keep the queue for a retry.
        requestRetry(start);
      })
      .finally(() => {
        if (loading === attempt) loading = null;
      });
    loading = attempt;
    return attempt;
  };

  const enqueue = <Event extends AnalyticsEvent>(
    event: Event,
    properties: AnalyticsEventProperties[Event],
    dedupeKey?: string,
  ) => {
    // Preserve the earliest funnel chronology when the bounded queue is full.
    if (disabled || queue.length >= queueLimit) return;
    if (dedupeKey) queuedKeys.add(dedupeKey);
    queue.push({
      dedupeKey,
      deliver: (loadedTransport) => loadedTransport(event, properties),
    });

    if (!started) return;
    if (transport) flush(start);
    else if (!loading && !retryScheduled) void start();
  };

  const safeCapture: AnalyticsCapture = (event, properties) => {
    try {
      enqueue(event, properties);
    } catch {
      // Measurement must never block the action being measured.
    }
  };

  const safeCaptureOnce: AnalyticsCaptureOnce = (
    dedupeKey,
    event,
    properties,
  ) => {
    if (queuedKeys.has(dedupeKey) || deliveredKeys.has(dedupeKey)) return;
    try {
      enqueue(event, properties, dedupeKey);
    } catch {
      // Measurement must never block the action being measured.
    }
  };

  return { capture: safeCapture, captureOnce: safeCaptureOnce, start };
}

const URL_PROPERTIES = new Set([
  "$current_url",
  "$referrer",
  "$initial_current_url",
  "$initial_referrer",
]);
const PATH_PROPERTIES = new Set(["$pathname", "$initial_pathname"]);

function querylessUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  try {
    const base =
      typeof window === "undefined" ? "https://invalid.local" : window.origin;
    const url = new URL(value, base);
    return `${url.origin}${collapsePrivatePath(url.pathname)}`;
  } catch {
    return undefined;
  }
}

/**
 * Strip queries and fragments from URL properties added by the SDK itself,
 * and cut paths inside the private areas back to the area root: a Dad
 * journal path names the entry.
 */
export function sanitizeAnalyticsProperties(
  properties: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (URL_PROPERTIES.has(key)) {
      const url = querylessUrl(value);
      if (url) sanitized[key] = url;
      continue;
    }
    if (PATH_PROPERTIES.has(key) && typeof value === "string") {
      sanitized[key] = collapsePrivatePath(value);
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      sanitized[key] = sanitizeAnalyticsProperties(
        value as Record<string, unknown>,
      );
      continue;
    }
    sanitized[key] = value;
  }
  return sanitized;
}

/** Set by the iPhone app's Share Analytics switch when it's off. */
export const ANALYTICS_OPT_OUT_COOKIE = "chappy_no_analytics";

/** Whether this browser asked for no analytics. Read on every send, so
 * turning the app's switch off stops a page that already loaded PostHog. */
export function analyticsOptedOut(cookie: string): boolean {
  return cookie
    .split(";")
    .some((part) => part.trim() === `${ANALYTICS_OPT_OUT_COOKIE}=1`);
}

/** The iPhone app also marks each page from its saved choice before the
 * site's scripts run, in case its cookie isn't back yet. */
declare global {
  interface Window {
    __chappyNoAnalytics?: boolean;
  }
}

function optedOut(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.__chappyNoAnalytics === true || analyticsOptedOut(document.cookie)
  );
}

let initialization: Promise<PostHog | null> | null = null;

function initializeAnalytics(): Promise<PostHog | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (optedOut()) return Promise.resolve(null);
  if (initialization) return initialization;

  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return Promise.resolve(null);

  initialization = import("posthog-js")
    .then(({ default: posthog }) => {
      if (!posthog.__loaded) {
        posthog.init(key, {
          api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
          person_profiles: "identified_only",
          autocapture: false,
          capture_pageview: false,
          capture_pageleave: false,
          capture_dead_clicks: false,
          capture_heatmaps: false,
          capture_performance: false,
          disable_session_recording: true,
          rageclick: false,
          sanitize_properties: sanitizeAnalyticsProperties,
        });
      }
      return posthog;
    })
    .catch((error: unknown) => {
      initialization = null;
      if (process.env.NODE_ENV === "development") {
        console.error(
          "[analytics] initialization failed; queued events will retry:",
          error,
        );
      }
      throw error;
    });

  return initialization;
}

/**
 * Sends one `$exception` through the analytics client, so error reports get
 * the same URL sanitizing and never create a person profile. It loads
 * PostHog at once instead of at idle, since a page that just failed may
 * never reach idle. Callers pass an error that is already sanitized; see
 * `~/lib/error-reporting/client`.
 */
export function captureException(
  error: Error,
  properties: Record<string, unknown>,
): void {
  void initializeAnalytics()
    .then((posthog) => {
      if (!optedOut()) posthog?.captureException(error, properties);
    })
    .catch(() => undefined);
}

const ANALYTICS_RETRY_DELAYS_MS = [1000, 5000, 30000] as const;
export const PERFORMANCE_DIAGNOSTIC_BEACON_MAX_BYTES = 48_000;

export function analyticsCaptureOptions<Event extends AnalyticsEvent>(
  event: Event,
  properties: AnalyticsEventProperties[Event],
) {
  if (event !== "homepage_performance_diagnostic") return undefined;
  const reportBytes = Number(
    (properties as AnalyticsEventProperties["homepage_performance_diagnostic"])
      .report_bytes,
  );
  return {
    send_instantly: true,
    transport:
      Number.isFinite(reportBytes) &&
      reportBytes <= PERFORMANCE_DIAGNOSTIC_BEACON_MAX_BYTES
        ? ("sendBeacon" as const)
        : ("fetch" as const),
  };
}

const analytics = createAnalyticsInterface({
  loadTransport: async () => {
    const posthog = await initializeAnalytics();
    if (!posthog) return null;
    return (event, properties) => {
      if (optedOut()) return;
      const queued = posthog.capture(
        event,
        properties,
        analyticsCaptureOptions(event, properties),
      );
      if (!queued) return;
      try {
        window.dispatchEvent(
          new CustomEvent("chappy:analytics-captured", {
            detail: { event, properties },
          }),
        );
      } catch {
        // Test hooks and other local listeners are optional.
      }
    };
  },
  scheduleRetry: (retry, failedAttempt) => {
    const delay = ANALYTICS_RETRY_DELAYS_MS[failedAttempt - 1];
    if (delay === undefined) return false;
    globalThis.setTimeout(retry, delay);
    return true;
  },
});

export const capture = analytics.capture;
export const captureOnce = analytics.captureOnce;

/** Diagnostic visits may opt in to early transport setup so a pagehide report
 * can use the already-loaded beacon path. Ordinary visits remain idle-loaded. */
export function startAnalyticsDelivery(): Promise<void> {
  return analytics.start();
}

export function scheduleAnalyticsInitialization(): void {
  if (typeof window === "undefined") return;

  const schedule = () => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => void analytics.start(), {
        timeout: 3000,
      });
    } else {
      globalThis.setTimeout(() => void analytics.start(), 1);
    }
  };

  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });
}

scheduleAnalyticsInitialization();

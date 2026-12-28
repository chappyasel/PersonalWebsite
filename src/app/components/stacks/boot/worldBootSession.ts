// The browser adapter for the boot machine: one live instance, every side
// effect the machine deliberately does not have, and nothing else.
//
// One instance, module-scoped, because the signals arrive from two different
// bundles. The boot vignette ships in the initial entry; the renderer, the
// loading manager, and the meadow ship in the lazy WebGL chunk. A React
// context could not span that, and threading a handle through would mean the
// scene knowing about the homepage.
//
// Deliberately dependency-free apart from the machine, the policy, and the
// progress observable, for the same reason loading.ts is: the boot vignette
// imports it, the vignette ships in the initial entry, and anything reachable
// from here ships there too.
import { getLoadProgress, setLoadProgress } from "../loading";

import {
  isNativeShell,
  reportNativeShellLoading,
  tellNativeShell,
} from "./nativeShell";
import {
  type WorldBootEvent,
  type WorldBootState,
  type WorldBootView,
  type WorldPhase,
  initialWorldBootState,
  reduceWorldBoot,
  warmEvidenceFor,
  worldBootView,
} from "./worldBootMachine";
import { WORLD_BOOT_POLICY } from "./worldBootPolicy";

type Distribute<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

/** Signals with no owning generation: time, tab visibility, and the boot
 * vignette, which belongs to the page rather than to any one world. */
export type WorldBootSignal = Distribute<
  Extract<
    WorldBootEvent,
    {
      type:
        | "tick"
        | "visibility"
        | "bootVignetteStarted"
        | "bootVignetteCompleted"
        | "resume3D"
        | "retain3DChanged"
        | "request2D"
        | "illustrationInteracted"
        | "illustrationChanged"
        | "illustrationMotionChanged";
    }
  >,
  "at"
>;

/** Signals produced by one mounted world. A scope stamps the generation, so
 * the type system will not let a producer publish one unscoped. */
export type WorldBootScopedSignal = Distribute<
  Extract<WorldBootEvent, { epoch: number }>,
  "at" | "epoch"
>;

/** A sender bound to the boot generation that was live when it was taken.
 * Every producer inside a mounted world holds one for its lifetime, so a
 * queued frame or a dying canvas cannot speak for the next boot. */
export type WorldBootScope = {
  readonly epoch: number;
  send(signal: WorldBootScopedSignal, at?: number): WorldBootView;
};

/** The pre-paint script parks its backstop timer and outcome on these. */
type BootWindow = Record<string, unknown>;

/** What the pre-paint backstop leaves behind when it fires. */
type PrepaintOutcome = { token: number; timedOut: boolean };

function readWorldPhaseAttribute(): WorldPhase | null {
  if (typeof document === "undefined") return null;
  const value = document.documentElement.getAttribute(
    WORLD_BOOT_POLICY.worldAttribute,
  );
  return value === "pending" || value === "warm" || value === "ready"
    ? value
    : null;
}

/** The document handshake, read back. Used by anything that ships in the
 * initial entry and may be running before this session has started — the boot
 * vignette above all. */
export function documentWorldPhase(): WorldPhase | null {
  return readWorldPhaseAttribute();
}

/** Has the boot-to-world handoff finished? Adaptive quality uses this to
 * refuse to grade a device by the seconds when it was still parsing models
 * and compiling shaders. */
export function isWorldRevealed(): boolean {
  return readWorldPhaseAttribute() === "ready";
}

function probeWebGLSupport(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Cached per tab: the answer to "can this browser run it" cannot change
 * mid-session, and creating a throwaway context costs about a millisecond. */
function webglAvailable(recheck = false): boolean {
  try {
    const cached = window.sessionStorage.getItem(
      WORLD_BOOT_POLICY.webglCapabilityKey,
    );
    if (!recheck && cached !== null) return cached === "1";
    const available = probeWebGLSupport();
    window.sessionStorage.setItem(
      WORLD_BOOT_POLICY.webglCapabilityKey,
      available ? "1" : "0",
    );
    return available;
  } catch {
    // Storage blocked. Probe directly rather than demoting a capable browser.
    return probeWebGLSupport();
  }
}

/** How long ago the world last reached the screen on this profile, or null if
 * it never has (or the record is unreadable). Only consulted for a second
 * start in the same document; the pre-paint script reads it for the first. */
function warmRecordAgeMs(): number | null {
  try {
    const raw = localStorage.getItem(WORLD_BOOT_POLICY.warmKey);
    if (!raw) return null;
    const record: unknown = JSON.parse(raw);
    const at =
      typeof record === "object" && record !== null && "t" in record
        ? (record as { t: unknown }).t
        : null;
    return typeof at === "number" && Number.isFinite(at)
      ? Date.now() - at
      : null;
  } catch {
    // Private mode, quota, storage disabled, or a record from an older shape.
    return null;
  }
}

/** Records that the world reached the screen here, so the next load can pick
 * the shorter cached-world transition. */
function rememberWarmBoot(): void {
  try {
    localStorage.setItem(
      WORLD_BOOT_POLICY.warmKey,
      JSON.stringify({ t: Date.now() }),
    );
  } catch {
    // Private mode, quota, storage disabled. Every load is cold; that's fine.
  }
}

/** React owns failure recovery from the moment it exists, so the parse-time
 * timer must not survive this boot and later clear a newer visit's
 * attribute. */
export function retirePrepaintBackstop(): void {
  const win = window as unknown as BootWindow;
  const timer = win[WORLD_BOOT_POLICY.prepaintTimerGlobal];
  if (typeof timer === "number" && timer) {
    window.clearTimeout(timer);
    win[WORLD_BOOT_POLICY.prepaintTimerGlobal] = 0;
  }
  const token = win[WORLD_BOOT_POLICY.prepaintTokenGlobal];
  win[WORLD_BOOT_POLICY.prepaintTokenGlobal] =
    (typeof token === "number" ? token : 0) + 1;
}

/** Did the pre-paint backstop already fail this load open?
 *
 * Read once and cleared, and only believed while its token still matches the
 * live one. A deliberate SPA re-entry bumps that token on its way out, so the
 * next visit to the homepage is free to boot normally — this only speaks for
 * the document load it fired on. */
function consumePrepaintTimeout(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as unknown as BootWindow;
  const outcome = win[WORLD_BOOT_POLICY.prepaintOutcomeGlobal] as
    | PrepaintOutcome
    | undefined;
  if (!outcome) return false;
  delete win[WORLD_BOOT_POLICY.prepaintOutcomeGlobal];
  return (
    outcome.timedOut === true &&
    outcome.token === win[WORLD_BOOT_POLICY.prepaintTokenGlobal]
  );
}

/** Consume the parse-time analytics clock exactly once. SPA re-entry in the
 * same document must start a fresh duration at hydration time. */
function consumePrepaintStartedAt(at: number): number | undefined {
  if (typeof window === "undefined") return undefined;
  const win = window as unknown as BootWindow;
  const value = win[WORLD_BOOT_POLICY.prepaintStartedAtGlobal];
  delete win[WORLD_BOOT_POLICY.prepaintStartedAtGlobal];
  return typeof value === "number" && Number.isFinite(value) && value <= at
    ? Math.max(0, value)
    : undefined;
}

let documentActive = true;

function applyDocument(view: WorldBootView): void {
  if (typeof document === "undefined" || !view.ownsDocument) return;
  const root = document.documentElement;
  if (!documentActive || view.documentPhase === null) {
    root.removeAttribute(WORLD_BOOT_POLICY.worldAttribute);
  } else if (
    root.getAttribute(WORLD_BOOT_POLICY.worldAttribute) !== view.documentPhase
  ) {
    // Hidden illustration readiness changes while traveling through the live
    // room. Rewriting an unchanged root attribute still invalidates CSS.
    root.setAttribute(WORLD_BOOT_POLICY.worldAttribute, view.documentPhase);
  }
  if (
    documentActive &&
    !view.ogCapture &&
    root.getAttribute(WORLD_BOOT_POLICY.illustrationAttribute) === "enabled"
  ) {
    if (
      root.getAttribute(WORLD_BOOT_POLICY.presentationAttribute) !==
      view.presentation
    ) {
      root.setAttribute(
        WORLD_BOOT_POLICY.presentationAttribute,
        view.presentation,
      );
    }
  } else {
    root.removeAttribute(WORLD_BOOT_POLICY.presentationAttribute);
  }
  root.toggleAttribute(
    WORLD_BOOT_POLICY.ogCaptureAttribute,
    documentActive && view.ogCapture,
  );
}

const UNSTARTED_STATE = initialWorldBootState();

/** The view a server render projects: the flat document, with nobody yet
 * owning the handshake. One shared object, so the first client render hands
 * useSyncExternalStore the identical snapshot it hydrated against. */
export const SERVER_WORLD_BOOT_VIEW: WorldBootView =
  worldBootView(UNSTARTED_STATE);

/** The boot has nothing left to show the app's cover: the room is on screen,
 * or the visitor has a readable page without it. */
function nativeShellSettled(state: WorldBootState): boolean {
  return (
    worldBootView(state).revealed ||
    state.status === "ineligible" ||
    state.status === "illustrated" ||
    state.status === "failed"
  );
}

export class WorldBootSession {
  private state = UNSTARTED_STATE;
  private snapshot = SERVER_WORLD_BOOT_VIEW;
  private listeners = new Set<() => void>();

  /** Parking changes presentation ownership, never the room readiness facts. */
  setDocumentActive(active: boolean): void {
    documentActive = active;
    applyDocument(this.snapshot);
  }

  /** Publish a signal that belongs to no particular world. */
  send(signal: WorldBootSignal, at = nowMs()): WorldBootView {
    return this.dispatch({ ...signal, at } as WorldBootEvent);
  }

  /** Take a sender bound to a boot generation — by default the live one.
   * Producers call this once at mount and keep the result. */
  scope(epoch = this.state.epoch): WorldBootScope {
    return {
      epoch,
      send: (signal, at = nowMs()) =>
        this.dispatch({ ...signal, epoch, at } as WorldBootEvent),
    };
  }

  private dispatch(event: WorldBootEvent): WorldBootView {
    const next = reduceWorldBoot(this.state, event);
    if (next === this.state) return this.snapshot;
    const wasRevealed = this.snapshot.revealed;
    const wasSettled = nativeShellSettled(this.state);
    this.state = next;
    this.snapshot = worldBootView(next);
    applyDocument(this.snapshot);
    if (!wasRevealed && this.snapshot.revealed) {
      rememberWarmBoot();
      // The published number is presentation state only from here on;
      // readiness came from the live loading manager.
      setLoadProgress(1);
    }
    if (next.nativeShell && !wasSettled && nativeShellSettled(next)) {
      if (this.snapshot.revealed) tellNativeShell("live", next.epoch);
      else tellNativeShell("fallback", next.epoch, next.failure);
    }
    for (const listener of this.listeners) listener();
    return this.snapshot;
  }

  /** Probe the live browser and begin a boot. Every signal the decision rests
   * on is read here and passed to the machine as data. Returns the scope for
   * the generation it opened, which is what the caller must stamp its own
   * later signals — its exit above all — with. */
  start(
    origin: "prepaint" | "hydrate",
    options: { explicitRequest?: boolean; dimensionRequest?: boolean } = {},
  ): WorldBootScope {
    const at = nowMs();
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    const params = new URLSearchParams(window.location.search);
    const ogCapture = params.has(WORLD_BOOT_POLICY.ogCaptureParam);
    this.dispatch({
      type: "start",
      at,
      origin,
      prepaintTimedOut: consumePrepaintTimeout(),
      journeyStartedAt: consumePrepaintStartedAt(at),
      webglAvailable: webglAvailable(options.explicitRequest),
      prefersReducedMotion: window.matchMedia(
        WORLD_BOOT_POLICY.reducedMotionQuery,
      ).matches,
      saveData: Boolean(connection?.saveData),
      ogCapture,
      illustratedMode:
        !ogCapture &&
        document.documentElement.getAttribute(
          WORLD_BOOT_POLICY.illustrationAttribute,
        ) === "enabled",
      explicitRequest: options.explicitRequest,
      dimensionRequest: options.dimensionRequest,
      holdBoot: params.has(WORLD_BOOT_POLICY.holdBootParam),
      nativeShell: isNativeShell(navigator.userAgent),
      // The attribute for a document's first start, the stored record for an
      // SPA re-entry, which cleared that attribute itself on the way out.
      warm: warmEvidenceFor({
        firstStartOfDocument: this.state.epoch === 0,
        phase: readWorldPhaseAttribute(),
        warmRecordAgeMs: warmRecordAgeMs(),
      }),
    });
    const { epoch, nativeShell } = this.state;
    if (nativeShell)
      reportNativeShellLoading(() =>
        this.state.epoch !== epoch || nativeShellSettled(this.state)
          ? null
          : { loading: this.state.waitStage, loaded: getLoadProgress() },
      );
    return this.scope();
  }

  /** A deliberate retry refreshes browser evidence. Preferences still win. */
  request3D(dimensionRequest = false): WorldBootScope {
    if (
      !documentActive ||
      this.snapshot.worldMounted ||
      (this.state.failure === "contextLost" &&
        this.state.contextLossRecoveries >=
          WORLD_BOOT_POLICY.contextLossRecoveries)
    )
      return this.scope();
    this.send({ type: "tick" });
    if (this.snapshot.rendererRetained) {
      this.send({
        type: "resume3D",
        reducedMotion: window.matchMedia(WORLD_BOOT_POLICY.reducedMotionQuery)
          .matches,
      });
      return this.scope();
    }
    return this.start("hydrate", { explicitRequest: true, dimensionRequest });
  }

  set3DRetentionEnabled(enabled: boolean): void {
    this.send({ type: "retain3DChanged", enabled });
  }

  request2D(): void {
    if (!documentActive) return;
    this.send({
      type: "request2D",
      animate: !window.matchMedia(WORLD_BOOT_POLICY.reducedMotionQuery).matches,
    });
  }

  /** Diagnostics changes presentation only and resets with this JS session. */
  setIllustrationMotionEnabled(enabled: boolean): void {
    this.send({ type: "illustrationMotionChanged", enabled });
  }

  getView(): WorldBootView {
    return this.snapshot;
  }

  getState(): WorldBootState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

function nowMs(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

export const worldBoot = new WorldBootSession();

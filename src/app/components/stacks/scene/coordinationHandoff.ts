// CR uses a 536-unit square. The two 74-unit strokes have 37 units of
// clearance, measured from the *curved* end of each arc to its neighbour.
export const GLASS_DIAMETER = 0.197;
export const SEA_CROSSING_MS = 8400;
export const SEA_FADE_MS = 700;
// Play the water and every impact at half speed, in the same time units
// as the original shader. The last second lets the mark settle over CR.
export const TIDE_MS_PER_SECOND = 2000;

const globeHandoff = 2.95;
// Shader seconds from first contact through the buoyant return. CR
// starts lifting its sphere at 22%, with both poles still under water.
const diveDuration = 0.98;
export const DIP_END = 0.22;
export const DIP_SECONDS = diveDuration * DIP_END;

// The CR renderer can supply the final ocean frame before navigation.
// Older renderers ignore the request. Never wait for a network round trip.
export function requestSeaFrame(
  sea: Window,
  origin: string,
  arrive: (frame?: string) => void,
) {
  const cancel = () => {
    window.removeEventListener("message", receive);
    window.clearTimeout(deadline);
  };
  const finish = (frame?: string) => {
    cancel();
    arrive(frame);
  };
  const receive = (
    event: MessageEvent<{ type?: unknown; frame?: unknown } | null>,
  ) => {
    if (event.source !== sea || event.origin !== origin) return;
    const data = event.data;
    if (
      data?.type === "cr:still" &&
      typeof data.frame === "string" &&
      data.frame.length <= 160000 &&
      // Optional glass light: two coordinates, two radii, strength
      // and five RGB colors. Keep accepting older sea-only frames.
      /^#room~\d{1,8}~\/9j\/[A-Za-z0-9+/]+={0,2}(?:~(?:-?\d{1,6}\.){2}(?:\d{1,6}\.){2}\d{1,3}\.[0-9a-f]{30})?$/.test(
        data.frame,
      )
    )
      finish(data.frame);
  };
  const deadline = window.setTimeout(finish, 220);
  window.addEventListener("message", receive);
  sea.postMessage({ type: "cr:still" }, origin);
  return cancel;
}

export class SeaPlayback {
  elapsedMs = 0;
  lastFrameAt: number | null = null;
  fallback = false;
  globe: string | undefined;
  private readyAt: number | null = null;
  private seenAt = 0;
  private diveReadyAt: number | null = null;
  private landed = false;
  diveAt: number | null = null;
  private previousGap = 0;

  // Between draws the logo can move up to the next expected water frame.
  // One long gap is a stall. Two in a row are the device's cadence.
  timeAt(now: number) {
    if (this.lastFrameAt === null) return 0;
    const gap = Math.max(0, now - this.lastFrameAt);
    const delta = Math.min(gap, Math.max(50, this.previousGap), 500);
    return Math.min(SEA_CROSSING_MS, this.elapsedMs + delta);
  }

  // Start at frame zero and never buy back a stall by skipping the splash.
  step(now: number) {
    this.elapsedMs = this.timeAt(now);
    if (this.lastFrameAt !== null)
      this.previousGap = Math.max(0, now - this.lastFrameAt);
    this.lastFrameAt = now;
    return this.elapsedMs / TIDE_MS_PER_SECOND;
  }

  seaReady(dive = false, now = performance.now()) {
    if (this.readyAt === null) this.seenAt = now;
    this.readyAt ??= this.elapsedMs;
    if (dive) this.diveReadyAt ??= this.elapsedMs;
  }

  /** How far CR's sea has faded in under the room (GlassCrossing.tsx). That
   * fade is the browser's, so a stall here doesn't hold it up. */
  get live() {
    if (this.readyAt === null || this.lastFrameAt === null) return 0;
    const shown = (this.lastFrameAt - this.seenAt) / SEA_FADE_MS;
    return Math.min(1, Math.max(0, shown));
  }

  // A late frame must never restart the impact. In that case keep the
  // local bounce and the original late dissolve.
  contact(t: number) {
    if (this.landed) return;
    this.landed = true;
    if (
      this.diveReadyAt !== null &&
      this.diveReadyAt <= t * TIDE_MS_PER_SECOND &&
      t < globeHandoff
    )
      this.diveAt ??= t;
  }

  get surfacing() {
    if (this.diveAt === null) return this.afloat;
    return Math.min(
      1,
      Math.max(
        0,
        (this.elapsedMs / TIDE_MS_PER_SECOND - this.diveAt) / diveDuration,
      ),
    );
  }

  // Only the dissolve waits for CR. The waves, impacts and the logo keep
  // running. A late first frame gets the remaining time for the fade.
  get afloat() {
    if (this.readyAt === null) return 0;
    const start = Math.max(globeHandoff * TIDE_MS_PER_SECOND, this.readyAt);
    const duration = Math.min(
      0.65 * TIDE_MS_PER_SECOND,
      SEA_CROSSING_MS - start,
    );
    if (duration <= 0) return 1;
    const t = Math.min(1, Math.max(0, (this.elapsedMs - start) / duration));
    return t * t * (3 - 2 * t);
  }
}

export const seaImage = (hour: number) =>
  "/images/stacks/coordination/" +
  (hour >= 6 && hour < 18 ? "sun" : "moon") +
  ".webp";

export type GlassFrame = {
  x: number;
  y: number;
  diameter: number;
  image: string;
};
type Origin = Omit<GlassFrame, "image">;
export const glassProjection: { current: (() => Origin | null) | null } = {
  current: null,
};

export function glassStart(
  pointer: { x: number; y: number },
  hour = new Date().getHours(),
): GlassFrame {
  const origin = glassProjection.current?.() ?? { ...pointer, diameter: 82 };
  return { ...origin, image: seaImage(hour) };
}

// Both seas count waves and clouds from this UTC hour, even across midnight.
export const tideHour = (startedAt: number) =>
  new Date(performance.timeOrigin + startedAt).getUTCHours();

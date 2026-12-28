import type { WorldBootWaitStage } from "../boot/worldBootMachine";

/** Each gate's share of the climb from 2.00 to 3.00, and how fast the number
 * creeps while that gate stays shut. It nears the end of a share without
 * reaching it, so only a gate that opened moves it past the next mark. */
const SHARES: Readonly<
  Record<WorldBootWaitStage, readonly [from: number, to: number, ms: number]>
> = {
  starting: [0, 0.14, 1600],
  assets: [0.14, 0.66, 4000],
  firstFrame: [0.66, 0.88, 2600],
  meadow: [0.88, 0.96, 1400],
  opening: [1, 1, 1],
};

/** Where the number should be heading, 0 to 1. One only once every gate has
 * opened: "3.00" on screen means the room is ready. */
export function loadingTarget(
  stage: WorldBootWaitStage,
  stageMs: number,
  assetProgress: number,
) {
  const [from, to, ms] = SHARES[stage];
  const crept = 1 - Math.exp(-Math.max(0, stageMs) / ms);
  const loaded = stage === "assets" ? Math.min(0.96, assetProgress) : 0;
  return from + (to - from) * Math.max(crept, loaded);
}

export type Climb = { value: number; speed: number };

/** One frame of a critically damped spring. Assets land in lumps and the main
 * thread stalls while shaders compile, so a long frame counts as a short one:
 * the number eases on instead of leaping. */
export function climb(
  { value, speed }: Climb,
  target: number,
  frameMs: number,
  stiffness: number,
): Climb {
  const dt = Math.min(frameMs, 1000 / 30) / 1000;
  const next =
    speed +
    (stiffness * stiffness * (target - value) - 2 * stiffness * speed) * dt;
  // A new batch of assets lowers the target. The number waits for it instead
  // of counting back down.
  const moved = Math.max(value, Math.min(target, value + next * dt));
  return { value: moved, speed: Math.max(0, next) };
}

export const loadingLabel = (value: number) =>
  (2 + Math.min(1, Math.round(value * 100) / 100)).toFixed(2);

/** Blades standing in front of the digits, as a mask over a second copy of the
 * meadow. Only the number behind them can show that they are there. The digits
 * are clipped at 35 of the 46 units, so the blades close up there and fade only
 * below it, or the clip shows as a line. */
export function bladeMask() {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = (value: number) => value.toFixed(1);
  let path = "";
  for (let x = 4; x < 316; x += 2.9) {
    const edge = 1 - Math.pow(Math.abs(x - 160) / 160, 6);
    const height = (7 + random() * 21) * edge;
    const lean = (random() - 0.5) * 14;
    const half = 1.7 + random() * 1.9;
    path +=
      `M${n(x - half)} 46V35Q${n(x - half * 0.4)} ${n(28 - height * 0.3)} ${n(x + lean)} ${n(28 - height)}` +
      `Q${n(x + half * 0.9)} ${n(28 - height * 0.3)} ${n(x + half)} 35V46Z`;
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 46" preserveAspectRatio="none">` +
    `<linearGradient id="g" x2="0" y2="1"><stop offset=".78"/><stop offset="1" stop-opacity="0"/></linearGradient>` +
    `<path fill="url(#g)" d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

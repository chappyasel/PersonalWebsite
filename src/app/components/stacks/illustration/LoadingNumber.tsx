"use client";

import { worldBoot } from "../boot/worldBootSession";
import { GOLF_STOP_POSITION } from "../data";
import { getLoadProgress } from "../loading";
import { useStacks } from "../store";
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { frameVariables } from "./IllustrationFrame";
import { RoomScenery } from "./RoomScenery";
import type { RoomArtworkTheme } from "./artwork/types";
import "./loadingNumber.css";
import {
  type Climb,
  bladeMask,
  climb,
  loadingLabel,
  loadingTarget,
} from "./numberClimb";

/** Copies of the digits, stacked front to back, that give them their depth. */
const LAYERS = 16;
/** The shell is still fading over this copy, which reads 2.00 until then. */
const SHELL_FADE_MS = 340;
/** How long 3.00 waits for the room before it leaves on its own, which happens
 * when a visitor is reading an open card and holds the 2D view. */
const HOLD_MS = 1600;
const LEAVE_MS = 900;

/** Golf has no drawing of its own to measure, so it borrows its neighbor's. */
const frameUnit = (position: number) =>
  position === GOLF_STOP_POSITION ? 1 : position;

/** A visitor who arrives at Golf sees Golf's own drawing until they move on
 * (`IllustratedRoom`), though the shelf that is active there is Training. */
const enteredAtGolf = () =>
  Number(document.documentElement.dataset.roomFirstUnit) === GOLF_STOP_POSITION;

/** The number is decoration to a screen reader. This says what it means, once:
 * announcing every hundredth would talk over the page. */
export function RoomLoadingStatus({ className }: { className?: string }) {
  return (
    <div className={className}>
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-label="Room view"
      >
        Loading the 3D room
      </p>
    </div>
  );
}

/** The first paint's number: flat in the grass at 2.00, before any script. */
export function LoadingNumberStill({ position }: { position: number }) {
  return (
    <div
      className="room-loading-number"
      style={frameVariables(frameUnit(position)) as CSSProperties}
      aria-hidden
    >
      <div className="room-loading-number-place">
        <div className="room-loading-number-view">
          <div className="room-loading-number-tilt">
            <span className="room-loading-number-digits" data-front="">
              2.00
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

type Phase = "off" | "climbing" | "leaving" | "dropped";

/** The number in the meadow that climbs from 2.00 to 3.00 while the 3D room
 * loads. It lies flat at 2.00 and stands up and thickens on the way. The boot
 * machine's gates move it, so 3.00 means the room is ready. */
export function LoadingNumber({
  position: unit,
  theme,
  loading,
  entered,
}: {
  position: number;
  theme: RoomArtworkTheme;
  /** The room is on its way. */
  loading: boolean;
  /** The drawing has started to give way to the live room. */
  entered: boolean;
}) {
  const golfStop = useStacks((state) => state.golfStop);
  const position = golfStop && enteredAtGolf() ? GOLF_STOP_POSITION : unit;
  const [phase, setPhase] = useState<Phase>(loading ? "climbing" : "off");
  const root = useRef<HTMLDivElement>(null);
  const [mask] = useState(bladeMask);

  useLayoutEffect(() => {
    if (loading) setPhase("climbing");
    else
      setPhase((current) =>
        current !== "climbing" ? current : entered ? "leaving" : "dropped",
      );
  }, [loading, entered]);

  useEffect(() => {
    if (phase !== "leaving" && phase !== "dropped") return;
    const timer = window.setTimeout(() => setPhase("off"), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const climbing = phase === "climbing" || phase === "leaving";
  useEffect(() => {
    const element = root.current;
    if (!climbing || !element) return;
    const digits = element.querySelectorAll(".room-loading-number-digits");
    let state: Climb = { value: 0, speed: 0 };
    let stage = worldBoot.getView().waitStage;
    let shown = "";
    let last = performance.now();
    let stageSince = last;
    let landedAt = 0;
    const startAt = last + SHELL_FADE_MS;
    let frame = requestAnimationFrame(function step(now) {
      frame = requestAnimationFrame(step);
      const current = worldBoot.getView().waitStage;
      if (current !== stage) {
        stage = current;
        stageSince = now;
      }
      const ready = stage === "opening";
      if (now >= startAt)
        state = climb(
          state,
          loadingTarget(stage, now - stageSince, getLoadProgress()),
          now - last,
          ready ? 16 : 7,
        );
      last = now;
      const label = loadingLabel(state.value);
      if (label !== shown) {
        shown = label;
        for (const layer of digits) layer.textContent = label;
        const up = state.value * state.value * (3 - 2 * state.value);
        element.style.setProperty("--up", up.toFixed(3));
      }
      if (label !== "3.00") return;
      landedAt ||= now;
      if (now - landedAt > HOLD_MS)
        setPhase((phase) => (phase === "climbing" ? "leaving" : phase));
    });
    return () => cancelAnimationFrame(frame);
  }, [climbing]);

  if (phase === "off") return null;
  return (
    <div
      ref={root}
      className="room-loading-number"
      data-phase={phase}
      style={frameVariables(frameUnit(position)) as CSSProperties}
      aria-hidden
    >
      <div className="room-loading-number-place">
        <div className="room-loading-number-view">
          <div className="room-loading-number-sink">
            <div className="room-loading-number-sway">
              <div className="room-loading-number-tilt">
                {Array.from({ length: LAYERS }, (_, layer) => (
                  <span
                    key={layer}
                    className="room-loading-number-digits"
                    data-front={layer === 0 ? "" : undefined}
                    style={{ "--depth": layer / (LAYERS - 1) } as CSSProperties}
                  >
                    2.00
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div
          className="room-loading-number-grass"
          style={{ maskImage: mask, WebkitMaskImage: mask }}
        >
          <div className="room-loading-number-meadow">
            <RoomScenery position={position} theme={theme} />
          </div>
        </div>
      </div>
    </div>
  );
}

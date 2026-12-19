"use client";

import {
  COORDINATION_ARRIVAL_HREF,
  CROSSING_BLOCK_ID,
  CROSSING_MARK_SCALE,
  CROSSING_TOKENS,
  type CrossingRun,
  CROSSING_TIMELINE as T,
  coordinationCrossing,
} from "../scene/coordinationCrossing";
import { SEA_CROSSING_MS, tideHour } from "../scene/coordinationHandoff";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { CoordinationBlinkerPlate } from "./CoordinationBlinkerPlate";
import { GlassCrossing } from "./GlassCrossing";

const rgb = (color: readonly number[]) => color.join(" ");

/** Use the CSS flight itself as the clock. A timer still gets the visitor
 * through if the browser never dispatches animationend. */
function ActiveOverlay({ run }: { run: CrossingRun }) {
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = stage.current;
    let rest = 0;
    let finished = false;
    const arrive = () => {
      if (finished || coordinationCrossing.getSnapshot().run !== run) return;
      finished = true;
      window.clearTimeout(hold);
      if (coordinationCrossing.getSnapshot().leaveRoom) {
        const destination = new URL(COORDINATION_ARRIVAL_HREF);
        if (run.glass)
          destination.searchParams.set("tide", String(tideHour(run.startedAt)));
        window.location.assign(destination.href);
        return;
      }
      rest = window.setTimeout(coordinationCrossing.finish, T.previewRest);
    };
    const onEnd = (event: AnimationEvent) => {
      if (event.animationName === "cr-lift") arrive();
    };
    if (run.glass) {
      node?.addEventListener("animationend", onEnd);
      // Switching on reduced motion cancels the running CSS flight.
      node?.addEventListener("animationcancel", onEnd);
    }
    const hold = window.setTimeout(
      arrive,
      run.glass
        ? SEA_CROSSING_MS + 850
        : Math.max(0, run.startedAt + T.hold - performance.now()),
    );
    const motion = run.glass
      ? window.matchMedia?.("(prefers-reduced-motion: reduce)")
      : undefined;
    const checkMotion = () => {
      if (motion?.matches) arrive();
    };
    motion?.addEventListener?.("change", checkMotion);
    checkMotion();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) coordinationCrossing.finish();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.clearTimeout(hold);
      window.clearTimeout(rest);
      motion?.removeEventListener?.("change", checkMotion);
      node?.removeEventListener("animationend", onEnd);
      node?.removeEventListener("animationcancel", onEnd);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [run]);

  const tokens = CROSSING_TOKENS[run.theme];
  const accent = rgb(tokens.accent);
  return createPortal(
    <div
      ref={stage}
      aria-hidden
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        pointerEvents: "auto",
      }}
    >
      <style>{`
        .stacks-og-ui > * {
          opacity: 0 !important;
          pointer-events: none !important;
          transition: opacity ${T.chromeFade}ms ease;
        }
        @keyframes coordination-crossing-appear {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .coordination-crossing-stage {
          position: absolute;
          inset: 0;
          background: rgb(${rgb(tokens.ground)});
          opacity: 0;
          animation: coordination-crossing-appear ${T.handoff}ms linear ${T.hold - T.handoff}ms forwards;
        }
        .coordination-crossing-mark {
          position: absolute;
          left: 50%;
          top: 50%;
          width: calc(12ch + 0.12em + 0.75em);
          transform: translate(-50%, -50%);
          scale: ${CROSSING_MARK_SCALE};
          white-space: nowrap;
          font: 600 clamp(32px, 8vw, 72px) / 1.5 ui-monospace, "SF Mono", Menlo, monospace;
          letter-spacing: 0.01em;
        }
        .coordination-crossing-block {
          position: relative;
          display: inline-block;
          width: 0.6em;
          height: 1.15em;
          margin-left: 0.15em;
          vertical-align: -0.2em;
          background: rgb(${accent});
        }
        .coordination-crossing-block::after {
          content: "";
          position: absolute;
          inset: 0;
          opacity: 0.74;
          box-shadow:
            0 0 0.16em rgb(${accent} / 0.8),
            0 0 0.56em rgb(${accent} / 0.46),
            0 0 1.5em rgb(${accent} / 0.22);
        }
      `}</style>
      {run.glass ? (
        <GlassCrossing frame={run.glass} hour={tideHour(run.startedAt)} />
      ) : (
        <>
          <div className="coordination-crossing-stage">
            <div className="coordination-crossing-mark">
              <span
                id={CROSSING_BLOCK_ID}
                className="coordination-crossing-block"
              />
            </div>
          </div>
          {/* Over the stage, which covers the room's plate as it fades in. */}
          <CoordinationBlinkerPlate theme={run.theme} />
        </>
      )}
    </div>,
    document.body,
  );
}

export function CoordinationCrossingOverlay() {
  const run = useSyncExternalStore(
    coordinationCrossing.subscribe,
    () => coordinationCrossing.getSnapshot().run,
    () => null,
  );
  return run ? <ActiveOverlay key={run.id} run={run} /> : null;
}

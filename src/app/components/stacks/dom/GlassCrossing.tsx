import { COORDINATION_HREF } from "../scene/coordinationCrossing";
import { type GlassFrame, SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { type CSSProperties, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { seaPreview } from "./coordinationSeaPreview";

// CR draws its own sea underneath the transparent room canvas. Keep local
// artwork underneath the frame for a cold load, a blocked frame or no WebGL.
export function GlassCrossing({
  frame,
  hour,
}: {
  frame: GlassFrame;
  hour: number;
}) {
  const sea = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    // An iframe load event can also mean the browser drew an error page.
    const reveal = (event: MessageEvent) => {
      const frame = sea.current;
      if (!frame?.contentWindow) return;
      if (
        event.source === frame.contentWindow &&
        event.origin === new URL(COORDINATION_HREF).origin &&
        event.data === "cr:sea-ready"
      )
        frame.dataset.ready = "true";
    };
    window.addEventListener("message", reveal);
    return () => window.removeEventListener("message", reveal);
  }, []);
  const host = document.getElementById("cr-underlay");
  const preview = frame.image.endsWith("/sun.webp")
    ? seaPreview.sun
    : seaPreview.moon;
  const style = {
    "--start-x": frame.x + "px",
    "--start-y": frame.y + "px",
    "--start-size": frame.diameter + "px",
    "--flight": SEA_CROSSING_MS + "ms",
    "--preview": 'url("' + preview + '")',
    "--sea": 'url("' + frame.image + '")',
  } as CSSProperties;
  return (
    <div aria-hidden className="cr-crossing" style={style}>
      <style>{`
      .cr-crossing{position:absolute;inset:0;overflow:hidden;--size:clamp(108px,9.6vw,156px)}
      .cr-water,.cr-water iframe{
        position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border:0;
      }
      .cr-water iframe { opacity:0 }
      .cr-water iframe[data-ready] { opacity:1 }
      .cr-water {
        background:var(--sea) center / cover no-repeat,var(--preview) center / cover no-repeat,#152747;
      }
      .cr-backup{z-index:1;animation:cr-fallback var(--flight) ease both}
      /* Once the room has shown the sea, never restart the opening fade
         if its canvas stalls. Only the stacking order changes. */
      #cr-underlay[data-captured] .cr-backup{animation:none}
      #cr-underlay[data-drawing] .cr-backup{z-index:auto}
      .cr-sign{
        position:absolute;z-index:2;width:var(--size);aspect-ratio:1;top:calc(11svh + var(--size) / 2);left:50%;
        transform:translate(-50%,-50%);
        background:url("/images/stacks/coordination/mark.svg") center / contain no-repeat;
        animation:cr-lift var(--flight) cubic-bezier(.4,0,.22,1) both;
      }
      .cr-sign,.cr-backup{animation-play-state:paused;animation-delay:var(--cr-at,0ms)}
      @keyframes cr-fallback{from,7%{opacity:0}45%,to{opacity:1}}
      @keyframes cr-lift{
        from{top:var(--start-y);left:var(--start-x);width:var(--start-size)}
        15%{top:calc(var(--start-y) - 1.8vh);left:var(--start-x);width:calc(1.06 * var(--start-size))}
        50%{top:55%;left:39%;width:var(--size);filter:drop-shadow(0 0 15px rgb(217 238 255 / .68));transform:translate(-50%,-50%) rotate(-6deg)}
        66%{top:50%;left:41%;transform:translate(-50%,-50%) rotate(3deg)}
        95%,to{top:calc(11svh + var(--size) / 2);left:50%;filter:none}
      }
      @media(prefers-reduced-motion:reduce){.cr-sign,.cr-backup{animation:none}}
    `}</style>
      {/* Raise the same sea above a stalled canvas. A separate poster
          would cover the globe and moving the iframe would reload it. */}
      {host ? (
        createPortal(
          <div className="cr-water cr-backup" style={style}>
            <iframe
              ref={sea}
              aria-label="Coordination Research sea"
              tabIndex={-1}
              src={
                COORDINATION_HREF +
                "home/room/tide.html?tide=" +
                hour +
                "&sync=1"
              }
              referrerPolicy="no-referrer"
            />
          </div>,
          host,
        )
      ) : (
        <div className="cr-water cr-backup" />
      )}
      <div className="cr-sign" />
    </div>
  );
}

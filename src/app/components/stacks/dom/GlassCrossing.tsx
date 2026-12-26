import { COORDINATION_HREF } from "../scene/coordinationCrossing";
import {
  type GlassFrame,
  SEA_CROSSING_MS,
  SEA_FADE_MS,
} from "../scene/coordinationHandoff";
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
  const sign = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Start at the projected glass diameter. Scale the drawing inside its
    // final CR box so neither its width nor its anchor needs layout in flight.
    const mark = sign.current!;
    const size = mark.getBoundingClientRect().width;
    if (size)
      mark.style.setProperty("--start-scale", String(frame.diameter / size));
  }, [frame.diameter]);
  useLayoutEffect(() => {
    // Keep both pieces as CSS images. No SVG markup from another
    // document goes into the room DOM.
    const picture = (svg: unknown) =>
      typeof svg === "string" && svg.length <= 32768 && svg.startsWith("<svg ")
        ? 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")'
        : null;
    // An iframe load event can also mean the browser drew an error page.
    const reveal = (
      event: MessageEvent<
        string | { type?: string; face?: unknown; glow?: unknown } | null
      >,
    ) => {
      const frame = sea.current;
      if (!frame?.contentWindow) return;
      if (
        event.source === frame.contentWindow &&
        event.origin === new URL(COORDINATION_HREF).origin
      ) {
        const mark = sign.current;
        const data = event.data;
        if (mark && typeof data === "object" && data?.type === "cr:glass") {
          const face = picture(data.face);
          const glow = picture(data.glow);
          if (face && glow) {
            mark.style.setProperty("--glass-face", face);
            mark.style.setProperty("--glass-glow", glow);
            mark.dataset.lit = "true";
          }
        }
        if (mark && data === "cr:seated") mark.dataset.seated = "true";
        if (event.data === "cr:dive-ready") frame.dataset.dive = "true";
        if (event.data === "cr:sea-ready") frame.dataset.ready = "true";
      }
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
    "--flight": SEA_CROSSING_MS + "ms",
    "--preview": 'url("' + preview + '")',
    "--sea": 'url("' + frame.image + '")',
  } as CSSProperties;
  return (
    <div aria-hidden className="cr-crossing" style={style}>
      <style>{`
      .cr-crossing{position:absolute;inset:0;overflow:hidden;container-type:inline-size;--size:clamp(108px,9.6vw,156px)}
      .cr-water,.cr-water iframe{
        position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border:0;
      }
      .cr-water iframe { opacity:0 }
      /* Only behind the room. On its own this sea hands over the mark too,
         and a slow fade would leave a moment with neither. */
      #cr-underlay[data-drawing] iframe{transition:opacity ${SEA_FADE_MS}ms linear}
      .cr-water iframe[data-ready] { opacity:1 }
      .cr-water {
        background:var(--sea) center / cover no-repeat,var(--preview) center / cover no-repeat,#152747;
      }
      .cr-backup{z-index:1;animation:cr-fallback var(--flight) ease both}
      /* Once the room has shown the sea, never restart the opening fade
         if its canvas stalls. Only the stacking order changes. */
      #cr-underlay[data-captured] .cr-backup{animation:none}
      #cr-underlay[data-drawing] .cr-backup{z-index:auto}
      /* Bend around the falling portrait. The rise has one unbroken
         easing curve, even as the dots turn and settle inside the mark. */
      .cr-sign{
        --center:50vw;
        --offset:calc(var(--start-x) - var(--center));
        --edge:calc(var(--center) - var(--size) / 2);
        position:absolute;z-index:2;width:var(--size);aspect-ratio:1;top:11svh;left:calc(50% - var(--size) / 2);
        animation:cr-lift var(--flight) cubic-bezier(.51,0,.47,1) both;
      }
      .cr-sign[data-seated]{opacity:0;transition:opacity 180ms ease-in-out}
      .cr-sign::before,.cr-sign::after{
        content:"";position:absolute;inset:0;visibility:hidden;
        background:url("/images/stacks/coordination/mark.svg") center / contain no-repeat;
        animation:cr-turn var(--flight) cubic-bezier(.5,0,.38,1) both;
      }
      .cr-sign[data-lit]::before{animation-name:cr-turn,cr-clear}
      .cr-sign::after{
        inset:-50%;background-image:var(--glass-glow,none),var(--glass-face,none);
        background-blend-mode:screen,normal;animation-name:cr-turn,cr-light;
      }
      .cr-sign[data-flat]::before,[data-poster] .cr-sign::before,
      .cr-sign[data-flat][data-lit]::after,[data-poster] .cr-sign[data-lit]::after{visibility:visible}
      @keyframes cr-clear{from,49%{opacity:1}66%,to{opacity:0}}
      @keyframes cr-light{from,49%{opacity:0}66%,to{opacity:1}}
      @supports(width:1cqw){.cr-sign{--center:50cqw}}
      .cr-sign,.cr-sign::before,.cr-sign::after,.cr-backup{animation-play-state:paused;animation-delay:var(--cr-at,0ms)}
      @keyframes cr-fallback{from,7%{opacity:0}45%,to{opacity:1}}
      @keyframes cr-lift{
        from{transform:translateY(calc(var(--start-y) - 11svh - 50%))}
        from,22%{translate:var(--offset) 0}
        42%{translate:clamp(calc(-1 * var(--edge)),var(--offset) - min(3.5vw,37px),var(--edge)) 0}
        93%,to{translate:0 0}
        96%,to{transform:translateY(0)}
      }
      @keyframes cr-turn{
        from{transform:rotate(0deg);scale:var(--start-scale,1);filter:none}
        19%{transform:rotate(-16deg)}
        42%{scale:calc(.9 * var(--start-scale,1))}
        49%{filter:none}
        61%{filter:drop-shadow(0 1px 2px rgb(14 48 98 / .35)) drop-shadow(0 0 15px rgb(217 238 255 / .68))}
        67%{scale:1.06}
        84%{transform:rotate(371deg)}
        96%,to{transform:rotate(360deg);scale:1;filter:none}
      }
      @media(prefers-reduced-motion:reduce){.cr-sign,.cr-sign::before,.cr-sign::after,.cr-backup{animation:none}}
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
              src={COORDINATION_HREF + "home/room/sea?tide=" + hour + "&sync=1"}
              referrerPolicy="no-referrer"
            />
          </div>,
          host,
        )
      ) : (
        <div className="cr-water cr-backup" />
      )}
      <div ref={sign} className="cr-sign" />
    </div>
  );
}

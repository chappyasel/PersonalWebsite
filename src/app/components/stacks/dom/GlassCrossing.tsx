import { type GlassFrame, SEA_CROSSING_MS } from "../scene/coordinationHandoff";
import { type CSSProperties } from "react";

import { seaPreview } from "./coordinationSeaPreview";

// Match the CSS box of .hero .mark on coordination.inc. The sea behind it
// grows from the same window that opened inside the glass on hover.
export function GlassCrossing({ frame }: { frame: GlassFrame }) {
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
      .cr-crossing .cr-sea{
        position:absolute; inset:0;
        animation:cr-reveal var(--flight) cubic-bezier(.45,0,.24,1) both;
      }
      .cr-crossing .cr-water{
        position:absolute; inset:0;
        background:var(--sea) center / cover no-repeat, var(--preview) center / cover no-repeat, #152747;
        animation:cr-expand var(--flight) cubic-bezier(.35,0,.25,1) both;
      }
      .cr-crossing .cr-sign{
        position:absolute; width:var(--size); aspect-ratio:1;
        top:calc(11svh + var(--size) / 2);left:50%;
        transform:translate(-50%,-50%);
        background:url("/images/stacks/coordination/mark.svg") center / contain no-repeat;
        animation:cr-lift var(--flight) cubic-bezier(.4,0,.22,1) both;
      }
      @keyframes cr-reveal{
        from{clip-path:circle(calc(var(--start-size) * .54) at var(--start-x) var(--start-y))}
        to{clip-path:circle(74vmax at 50% 50%)}
      }
      @keyframes cr-expand{
        from{transform:translate(calc(var(--start-x) - 50%),calc(var(--start-y) - 50%)) scale(.32)}
        46%,to{transform:none}
      }
      @keyframes cr-lift{
        from{top:var(--start-y);left:var(--start-x);width:var(--start-size)}
        38%{width:max(var(--size),calc(1.12 * var(--start-size)))}
      }
      @media(prefers-reduced-motion:reduce){.cr-crossing .cr-sign, .cr-crossing .cr-sea, .cr-crossing .cr-water{animation:none}}
    `}</style>
      <div className="cr-sea">
        <div className="cr-water" />
      </div>
      <div className="cr-sign" />
    </div>
  );
}

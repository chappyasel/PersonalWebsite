import { GLASS_DIAMETER } from "../scene/coordinationHandoff";
import {
  SEA_GLOBE_BASE_BOTTOM_RADIUS,
  SEA_GLOBE_BASE_HEIGHT,
  SEA_GLOBE_BASE_TOP_RADIUS,
  SEA_GLOBE_CENTER_Y,
  SEA_GLOBE_RADIUS,
  SEA_LEVEL,
  SEA_MARK_SCALE,
  SEA_MARK_Y,
  SEA_RADIUS,
} from "../scene/coordinationSeaGeometry";

// Everything but the mark is drawn in globe radii, y down from the middle.
const INSIDE = SEA_RADIUS / SEA_GLOBE_RADIUS;
const WATERLINE = -SEA_LEVEL / SEA_GLOBE_RADIUS;
const shore = (y: number) => Math.sqrt(INSIDE ** 2 - y ** 2).toFixed(3);

/** A swell from glass to glass. Heights are above the resting waterline. */
function swell(left: number, middle: number, right: number) {
  const [from, mid, to] = [left, middle, right].map((up) => WATERLINE - up) as [
    number,
    number,
    number,
  ];
  return `M-${shore(from)} ${from.toFixed(3)}C-.62 ${(from + 0.07).toFixed(3)} -.42 ${(mid - 0.09).toFixed(3)} -.08 ${mid.toFixed(3)}S.6 ${(to - 0.08).toFixed(3)} ${shore(to)} ${to.toFixed(3)}`;
}
const FAR = swell(0.1, 0.17, 0.13);
const NEAR = swell(-0.07, -0.12, -0.03);
/** Closes a swell along the bottom of the glass. */
const body = (crest: string) => {
  const [x, y] = crest.slice(1, crest.indexOf("C")).split(" ");
  return `${crest}A${INSIDE} ${INSIDE} 0 0 1 ${x} ${y}Z`;
};
const NEAR_BODY = body(NEAR);
const FAR_BODY = body(FAR);

const BASE_TOP = SEA_GLOBE_BASE_TOP_RADIUS / SEA_GLOBE_RADIUS;
const BASE_BOTTOM = SEA_GLOBE_BASE_BOTTOM_RADIUS / SEA_GLOBE_RADIUS;
const BASE_FOOT = SEA_GLOBE_CENTER_Y / SEA_GLOBE_RADIUS;
const BASE_LIP = BASE_FOOT - SEA_GLOBE_BASE_HEIGHT / SEA_GLOBE_RADIUS;
const STAND = `M-${BASE_TOP} ${BASE_LIP}A${BASE_TOP} .07 0 0 1 ${BASE_TOP} ${BASE_LIP}L${BASE_BOTTOM} ${BASE_FOOT - 0.05}Q0 ${BASE_FOOT + 0.05} -${BASE_BOTTOM} ${BASE_FOOT - 0.05}Z`;
/** The near edge of the stand's top, in front of the glass that sits in it. */
const COLLAR = `M-${BASE_TOP} ${BASE_LIP}A${BASE_TOP} .1 0 0 0 ${BASE_TOP} ${BASE_LIP}`;
const STAND_FRONT = `${COLLAR}L${BASE_BOTTOM} ${BASE_FOOT - 0.05}Q0 ${BASE_FOOT + 0.05} -${BASE_BOTTOM} ${BASE_FOOT - 0.05}Z`;

/** The 2D shelf's glass globe: CoordinationSeaGlobe at rest, drawn flat. */
export function CoordinationSeaGlyph({ pixels }: { pixels: number }) {
  const mark = (GLASS_DIAMETER * SEA_MARK_SCALE) / SEA_GLOBE_RADIUS;
  return (
    <g
      className="stacks-boot-sea-globe"
      data-boot-coordination-glass=""
      transform={`translate(0 ${-SEA_GLOBE_CENTER_Y * pixels}) scale(${SEA_GLOBE_RADIUS * pixels})`}
    >
      <defs>
        <radialGradient id="stacks-boot-sea-glow">
          {/* Clear up to the glass, so the night shows through it. */}
          <stop offset=".78" stopColor="#8fc0ff" stopOpacity="0" />
          <stop offset=".8" stopColor="#8fc0ff" stopOpacity=".75" />
          <stop offset="1" stopColor="#5b9dff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="stacks-boot-sea-water" x2="0" y2="1">
          <stop className="stacks-boot-sea-shallow" />
          <stop className="stacks-boot-sea-deep" offset=".85" />
        </linearGradient>
        <linearGradient id="stacks-boot-sea-stand" y2=".35">
          <stop stopColor="#4a2614" />
          <stop offset=".3" stopColor="#84492a" />
          <stop offset="1" stopColor="#361b0e" />
        </linearGradient>
        <linearGradient id="stacks-boot-sea-collar">
          <stop stopColor="#ffb866" stopOpacity="0" />
          <stop offset=".35" stopColor="#ffcf8a" />
          <stop offset="1" stopColor="#ffb866" stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id="stacks-boot-sea-glint"
          gradientUnits="userSpaceOnUse"
          x1=".28"
          y1="-.92"
          x2=".88"
          y2="-.36"
        >
          <stop stopColor="#ffd0b0" stopOpacity="0" />
          <stop offset=".4" stopColor="#ff9e47" stopOpacity=".95" />
          <stop offset=".7" stopColor="#ff7f6a" stopOpacity=".7" />
          <stop offset="1" stopColor="#c79bff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle
        className="stacks-boot-sea-glow"
        r="1.24"
        fill="url(#stacks-boot-sea-glow)"
      />
      <path d={STAND} fill="url(#stacks-boot-sea-stand)" />
      <circle className="stacks-boot-sea-air" r="1" />
      <path
        className="stacks-boot-sea-cloud"
        d="M-.66-.3a.1.1 0 0 1 .06-.19a.17.17 0 0 1 .31-.07a.13.13 0 0 1 .2.09a.09.09 0 0 1 .02.17ZM.2-.08a.08.08 0 0 1 .05-.15a.13.13 0 0 1 .24-.04a.1.1 0 0 1 .15.08a.06.06 0 0 1 .01.11Z"
      />
      <path className="stacks-boot-sea-far" d={FAR_BODY} />
      <path className="stacks-boot-sea-crest" d={FAR} opacity=".5" />
      {/* The mark's arcs are 55% white. Drawn twice they read as solid as the
          3D mark does, against the water and the night. */}
      {[0, 1].map((coat) => (
        <image
          key={coat}
          href="/images/stacks/coordination/mark.svg"
          x={-mark / 2}
          y={-SEA_MARK_Y / SEA_GLOBE_RADIUS - mark / 2}
          width={mark}
          height={mark}
        />
      ))}
      <path
        data-boot-coordination-sea=""
        d={NEAR_BODY}
        fill="url(#stacks-boot-sea-water)"
        opacity=".9"
      />
      <path className="stacks-boot-sea-crest" d={NEAR} />
      <circle className="stacks-boot-sea-rim" r=".975" />
      {/* The glass bends the amber ring into its edge. */}
      <path
        className="stacks-boot-sea-glint"
        d="M.28-.9A.94.94 0 0 1 .87-.36"
        stroke="url(#stacks-boot-sea-glint)"
      />
      <path d={STAND_FRONT} fill="url(#stacks-boot-sea-stand)" />
      <path
        d={COLLAR}
        fill="none"
        stroke="url(#stacks-boot-sea-collar)"
        strokeWidth=".045"
      />
    </g>
  );
}

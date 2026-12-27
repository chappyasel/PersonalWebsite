import type { CSSProperties, ReactNode } from "react";

import { ABOUT_BOOT_MODEL_SILHOUETTES } from "../scene/aboutBootSilhouettes";

export type ReliefId = keyof typeof ABOUT_BOOT_MODEL_SILHOUETTES;

const LIT = "url(#stacks-boot-relief-lit)";
const ROUND = "url(#stacks-boot-relief-round)";
const BALL = "url(#stacks-boot-relief-ball)";

/** A fill with its own day and night color. */
const tone = (light: string, dark: string) => ({
  className: "stacks-boot-tone",
  style: { "--tone-light": light, "--tone-dark": dark } as CSSProperties,
});

/** One light for every 2D prop: above and to the left, as on the sea globe. */
export function PropReliefDefs() {
  return (
    <defs>
      <linearGradient id="stacks-boot-relief-lit" x2=".75" y2="1">
        <stop stopColor="#fff" stopOpacity=".38" />
        <stop offset=".42" stopColor="#fff" stopOpacity="0" />
        <stop offset=".5" stopColor="#120a1c" stopOpacity="0" />
        <stop offset="1" stopColor="#120a1c" stopOpacity=".36" />
      </linearGradient>
      <linearGradient id="stacks-boot-relief-round">
        <stop stopColor="#120a1c" stopOpacity=".16" />
        <stop offset=".24" stopColor="#fff" stopOpacity=".34" />
        <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#120a1c" stopOpacity=".42" />
      </linearGradient>
      <radialGradient id="stacks-boot-relief-ball" cx=".34" cy=".28" r=".78">
        <stop stopColor="#fff" stopOpacity=".5" />
        <stop offset=".36" stopColor="#fff" stopOpacity=".06" />
        <stop offset=".6" stopColor="#120a1c" stopOpacity=".06" />
        <stop offset="1" stopColor="#120a1c" stopOpacity=".5" />
      </radialGradient>
      <radialGradient id="stacks-boot-relief-contact">
        <stop stopColor="#1c0f08" stopOpacity=".5" />
        <stop offset=".55" stopColor="#1c0f08" stopOpacity=".24" />
        <stop offset="1" stopColor="#1c0f08" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="stacks-boot-relief-glow">
        <stop stopColor="#ffd58a" stopOpacity=".55" />
        <stop offset="1" stopColor="#ffb65c" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="stacks-boot-relief-bulb">
        <stop stopColor="#fffbe8" />
        <stop offset=".6" stopColor="#ffe9ad" />
        <stop offset="1" stopColor="#ffc766" />
      </radialGradient>
    </defs>
  );
}

/** Where a prop meets the wood or the grass. */
export function PropContact({ width, y = 0 }: { width: number; y?: number }) {
  return (
    <ellipse
      cx={width * 0.05}
      cy={y}
      rx={width * 0.62}
      ry={Math.min(3.2, 1 + width * 0.05)}
      fill="url(#stacks-boot-relief-contact)"
    />
  );
}

const both = (shape: (paint: object) => ReactNode, base: object, over = LIT) => (
  <>
    {shape(base)}
    {shape({ fill: over })}
  </>
);

const BOWL = tone("#ece6da", "#a89f92");
const TERRACOTTA = tone("#b9512f", "#8a3f28");
const IRON = tone("#2f323b", "#23252d");
const STEEL = tone("#b8bcc4", "#7f838c");
const BRONZE = tone("#6d4a2c", "#5b3b22");
const GREENS = [
  tone("#3f7a45", "#2f5c3a"),
  tone("#558f4b", "#3d6d41"),
  tone("#2f6640", "#244c34"),
] as const;

// Drawn in each silhouette's own pixels (its viewBox) and clipped to it, so
// nothing here can change a prop's traced outline.
const DETAIL: Partial<Record<ReliefId, ReactNode>> = {
  succulent: (
    <>
      <rect width="222" height="44" {...GREENS[0]} />
      {[34, 60, 84, 112, 140, 166].map((x, i) => (
        <path
          key={x}
          d={`M${x} 44C${x - 6} 26 ${x + 4} 12 ${x + 12} 4C${x + 24} 14 ${x + 28} 28 ${x + 22} 44Z`}
          {...(i % 3 === 1 ? tone("#c4573f", "#8f4333") : GREENS[(i % 2) + 1])}
        />
      ))}
      <rect width="222" height="44" fill={LIT} />
      {both((p) => <path d="M0 40H222V102H0Z" {...p} />, BOWL, ROUND)}
      <path d="M2 43Q111 50 220 43" className="stacks-boot-relief-edge" />
    </>
  ),
  cactus: (
    <>
      {both((p) => <path d="M46 96V62Q52 42 76 43Q100 46 104 60V96Z" {...p} />, GREENS[1], BALL)}
      {both((p) => <path d="M134 96V34Q138 22 150 24Q162 28 162 44V96Z" {...p} />, GREENS[2], ROUND)}
      {both((p) => <path d="M158 96V24Q170 0 182 -2Q196 14 192 96Z" {...p} />, GREENS[0], ROUND)}
      {both((p) => <path d="M100 96V36Q104 18 118 20Q132 22 130 40L142 54V96Z" {...p} />, GREENS[0], ROUND)}
      <path
        d="M62 50Q56 70 60 94M76 45V94M90 48Q96 70 92 94M112 26V94M121 26V94M148 32V94M174 12V94M184 12V94"
        className="stacks-boot-relief-spines"
      />
      {both((p) => <path d="M0 93H222V157H0Z" {...p} />, BOWL, ROUND)}
      <path d="M2 97Q111 104 220 97" className="stacks-boot-relief-edge" />
    </>
  ),
  "large-plant": (
    <>
      <rect width="215" height="120" {...GREENS[1]} />
      <path d="M0 88L60 66L108 100L108 120L60 96ZM215 88L156 66L112 100V120L160 96ZM60 14L104 40V60Z" {...GREENS[2]} />
      <rect width="215" height="120" fill={LIT} />
      {both((p) => <path d="M56 128H160L148 222H66Z" {...p} />, TERRACOTTA, ROUND)}
      <path d="M56 128H160V137H56Z" className="stacks-boot-relief-shade" />
      {both((p) => <path d="M54 117H162V130H54ZM60 212H154V222H60Z" {...p} />, TERRACOTTA, ROUND)}
    </>
  ),
  "desk-lamp": (
    <>
      {both((p) => <path d="M0 40H80V222H0Z" {...p} />, BRONZE)}
      {both((p) => <path d="M26 -1L0 20L4 30L18 47L36 74L80 32V26Z" {...p} />, tone("#e3cfa6", "#d2b57f"))}
      <ellipse
        cx="57"
        cy="50"
        rx="29"
        ry="8.5"
        transform="rotate(-45 57 50)"
        fill="url(#stacks-boot-relief-bulb)"
      />
    </>
  ),
  dumbbell: (
    <>
      {both((p) => <path d="M0 0H222V99H0Z" {...p} />, STEEL)}
      <path d="M72 47L150 52V59L72 55Z" className="stacks-boot-relief-shade" />
      {both((p) => <path d="M12 0H70L77 40L71 88H12ZM146 8H204L212 44L204 99H146Z" {...p} />, IRON)}
      {/* The near face of each head, a step lighter than its bevels. */}
      <path d="M22 13L62 15L66 40L61 72L23 70L18 40ZM156 22L196 24L200 48L195 84L157 82L152 48Z" {...tone("#454955", "#343843")} />
      <path d="M18 40L22 13L62 15M152 48L156 22L196 24" className="stacks-boot-relief-edge" />
    </>
  ),
  "tj-medallion": (
    <>
      {both((p) => <path d="M0 0H187V200H0Z" {...p} />, tone("#8d775c", "#5f4f3d"))}
      {both((p) => <path d="M0 176H187V222H0Z" {...p} />, BRONZE, ROUND)}
      <path d="M32 199.500H155" className="stacks-boot-relief-edge" />
    </>
  ),
};

const BAND_RIBS = Array.from(
  { length: 15 },
  (_, i) => `M${64 + i * 10} 0Q${56 + i * 10} 30 ${66 + i * 10} 70`,
).join("");

/** The headset's knit band, drawn before the frame that covers its front. */
export function VisionBandRelief({ transform }: { transform: string }) {
  const { band } = ABOUT_BOOT_MODEL_SILHOUETTES["vision-pro"].parts;
  return (
    <g transform={transform}>
      <clipPath id="stacks-boot-relief-band">
        <path d={band} clipRule="evenodd" />
      </clipPath>
      <path d={band} fill={LIT} fillRule="evenodd" />
      <path
        d={BAND_RIBS}
        className="stacks-boot-relief-ribs"
        clipPath="url(#stacks-boot-relief-band)"
      />
    </g>
  );
}

/** Night only: the lamp's light in the air and on the shelf below it. */
export function LampGlow() {
  return (
    <g className="stacks-boot-relief-lamplight">
      <ellipse cx="12" cy="0" rx="26" ry="4.5" fill="url(#stacks-boot-relief-glow)" />
      <circle cx="6" cy="-41" r="17" fill="url(#stacks-boot-relief-glow)" />
    </g>
  );
}

/** The light, parts and edges laid over one traced prop. */
export function PropRelief({
  id,
  transform,
}: {
  id: ReliefId;
  transform: string;
}) {
  const silhouette = ABOUT_BOOT_MODEL_SILHOUETTES[id];
  const clip = `stacks-boot-relief-${id}`;
  if (id === "globe") {
    const { ball, stand } = ABOUT_BOOT_MODEL_SILHOUETTES.globe.parts;
    return (
      <g data-boot-relief={id} transform={transform}>
        <path d={stand} fill={LIT} fillRule="evenodd" />
        <path d={ball} fill={BALL} fillRule="evenodd" />
      </g>
    );
  }
  if (id === "vision-pro") {
    const { enclosure, glass } =
      ABOUT_BOOT_MODEL_SILHOUETTES["vision-pro"].parts;
    return (
      <g data-boot-relief={id} transform={transform}>
        <clipPath id={`${clip}-glass`}>
          <path d={glass} clipRule="evenodd" />
        </clipPath>
        <path d={enclosure} fill={LIT} fillRule="evenodd" />
        <g clipPath={`url(#${clip}-glass)`}>
          <path d="M4 60Q14 44 40 42Q84 40 128 48L122 58Q70 50 34 56Q14 60 8 82Z" fill="#cfe4ff" opacity=".34" />
          <path d="M20 118Q70 104 130 122L128 132H20Z" fill="#ffb877" opacity=".2" />
        </g>
      </g>
    );
  }
  const detail = DETAIL[id];
  if (!detail) return null;
  return (
    <g data-boot-relief={id} transform={transform}>
      <clipPath id={clip}>
        <path d={silhouette.path} clipRule="evenodd" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>{detail}</g>
    </g>
  );
}

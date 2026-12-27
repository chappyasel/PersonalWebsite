import { GRASS_FALL, GRASS_RISE, grassTuft } from "./artwork/groundGrass.mjs";

/** The meadow in front of one thing standing on the ground in the inline About
 * drawing. The other shelves carry the same tufts inside their SVG files. */
export function GroundGrass({
  id,
  left,
  right,
  ground,
  scale = 0.4,
}: {
  id: string;
  left: number;
  right: number;
  ground: number;
  scale?: number;
}) {
  const tuft = grassTuft({ left, right, ground, scale });
  return (["shaded", "lit"] as const).map((layer) => {
    const gradient = `stacks-boot-grass-${id}-${layer}`;
    return (
      <g key={layer} data-boot-ground-grass={id}>
        <linearGradient
          id={gradient}
          gradientUnits="userSpaceOnUse"
          x1={0}
          x2={0}
          y1={Number((ground - GRASS_RISE * scale).toFixed(2))}
          y2={Number((ground + GRASS_FALL * scale).toFixed(2))}
        >
          <stop
            className={`stacks-boot-grass-${layer === "lit" ? "tip" : "root"}`}
          />
          <stop className="stacks-boot-grass-root" offset=".6" />
          <stop className="stacks-boot-grass-root" offset="1" stopOpacity={0} />
        </linearGradient>
        <path d={tuft[layer]} fill={`url(#${gradient})`} />
      </g>
    );
  });
}

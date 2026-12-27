/**
 * The blades of meadow in front of a 2D shelf's feet and anything else that
 * stands on the ground. Colors are the dark and light grass each shelf's own
 * scenery still shows around the feet: `[root, tip]`. About is drawn inline, so
 * its two are `--stacks-boot-grass-*` in globals.css.
 * @type {Record<string, Record<"light" | "dark", readonly [string, string]>>}
 */
export const GROUND_GRASS = {
  books: { light: ["#0c3006", "#225618"], dark: ["#0a1d14", "#183225"] },
  weightlifting: { light: ["#0b2b03", "#153f0c"], dark: ["#04130c", "#0e2219"] },
  systems: { light: ["#173608", "#2a571a"], dark: ["#0e2116", "#22352b"] },
  projects: { light: ["#345f1f", "#4b872f"], dark: ["#162f22", "#2d4636"] },
  musings: { light: ["#1b460e", "#447d2c"], dark: ["#0f271a", "#1a3a2b"] },
  talks: { light: ["#1f4510", "#3f7228"], dark: ["#1c3828", "#30523d"] },
};

/** How far the tallest blade stands above the ground line, and how far the
 * tuft fades out below it, before scaling. */
export const GRASS_RISE = 24;
export const GRASS_FALL = 12;

/**
 * One tuft as two paths, the shaded blades and the lit ones in front of them.
 * The same place always grows the same blades.
 * @param {{left: number, right: number, ground: number, scale: number}} foot
 */
export function grassTuft({ left, right, ground, scale }) {
  let seed = (Math.abs(Math.round((left + ground) * 97)) % 2147483646) + 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** @param {number} value */
  const fixed = (value) => Number(value.toFixed(2));
  const base = fixed(ground + GRASS_FALL * scale);
  const spread = 16 * scale;
  /** @param {number} step */
  const blades = (step) => {
    let path = "";
    for (
      let x = left - spread;
      x < right + spread;
      x += step * scale * (0.6 + random() * 0.8)
    ) {
      // Shorter toward the ends, so the tuft has no edge of its own.
      const outside = Math.max(0, left - x, x - right) / spread;
      const height =
        (0.25 + random() * 0.75) * (1 - outside * 0.75) * GRASS_RISE * scale;
      const lean = (random() - 0.5) * 0.9 * height;
      const half = (1.5 + random() * 1.5) * scale;
      const bend = fixed(ground - height * 0.45);
      path +=
        `M${fixed(x - half)} ${base}Q${fixed(x - half + lean * 0.1)} ${bend} ${fixed(x + lean)} ${fixed(ground - height)}` +
        `Q${fixed(x + half + lean * 0.35)} ${bend} ${fixed(x + half)} ${base}Z`;
    }
    return path;
  };
  return { shaded: blades(2.6), lit: blades(5) };
}

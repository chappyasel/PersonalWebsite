import {
  GRASS_FALL,
  GRASS_RISE,
  GROUND_GRASS,
  grassTuft,
} from "../../src/app/components/stacks/illustration/artwork/groundGrass.mjs";
import sharp from "sharp";

/** @typedef {{left:number, top:number, right:number, bottom:number, footLeft:number, footRight:number}} Bounds */

/** Measure drawings at twice their size, so an edge is within half a unit. */
const SCALE = 2;

// One light for every 2D prop, above and to the left. The colors match the
// About shelf's `PropReliefDefs` (illustration/PropRelief.tsx).
const DEFS =
  "<defs>" +
  '<linearGradient id="relief-lit" x2=".75" y2="1"><stop stop-color="#fff" stop-opacity=".38"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#120a1c" stop-opacity="0"/><stop offset="1" stop-color="#120a1c" stop-opacity=".36"/></linearGradient>' +
  '<linearGradient id="relief-flat" x2=".75" y2="1"><stop stop-color="#fff" stop-opacity=".07"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#120a1c" stop-opacity="0"/><stop offset="1" stop-color="#120a1c" stop-opacity=".1"/></linearGradient>' +
  '<linearGradient id="relief-round"><stop stop-color="#120a1c" stop-opacity=".16"/><stop offset=".24" stop-color="#fff" stop-opacity=".34"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#120a1c" stop-opacity=".42"/></linearGradient>' +
  '<radialGradient id="relief-ball" cx=".34" cy=".28" r=".78"><stop stop-color="#fff" stop-opacity=".5"/><stop offset=".36" stop-color="#fff" stop-opacity=".06"/><stop offset=".6" stop-color="#120a1c" stop-opacity=".06"/><stop offset="1" stop-color="#120a1c" stop-opacity=".5"/></radialGradient>' +
  '<radialGradient id="relief-contact"><stop stop-color="#1c0f08" stop-opacity=".5"/><stop offset=".55" stop-color="#1c0f08" stop-opacity=".24"/><stop offset="1" stop-color="#1c0f08" stop-opacity="0"/></radialGradient>' +
  '<radialGradient id="relief-glow"><stop stop-color="#ffdc9a" stop-opacity=".5"/><stop offset=".25" stop-color="#ffcf80" stop-opacity=".26"/><stop offset=".5" stop-color="#ffc06a" stop-opacity=".1"/><stop offset=".75" stop-color="#ffb65c" stop-opacity=".03"/><stop offset="1" stop-color="#ffb65c" stop-opacity="0"/></radialGradient>' +
  // The same glow with its bright end at the lamp's mouth instead of its middle.
  '<radialGradient id="relief-beam" href="#relief-glow" fx=".3"/>' +
  "</defs>";

/**
 * How a prop takes the light. Photos, paper and app icons get the faint version,
 * so their pictures keep their colors.
 * @param {string} id
 * @returns {"flat" | "ball" | "round" | "lit"}
 */
export function reliefKind(id) {
  if (
    /photo|sticker|paper|essay|cover|board|card|action-|support|plant/.test(id)
  )
    return "flat";
  if (/ball/.test(id)) return "ball";
  if (
    /shaker|protein|gorilla|pre-x|can-|bottle|mio|mug|kettle|egg|microphone|tee-|apple|trophy/.test(
      id,
    )
  )
    return "round";
  return "lit";
}

/** Props on a wall, a hook or a stand never touch the plank. */
const OFF_THE_PLANK =
  /pinboard|routineboard|hanging|monitor|photo-talk|lift-table/;
/** The desk lamps that are on at night in the 3D room. */
const NIGHT_LAMP = /^(?:musings-)?lamp$/;

/** The captured drawings painted the posts paler than About's. These are the
 * room palette's `strap` colors (theme.ts), which About uses. */
const POSTS = {
  light: { from: /#9b886b/g, to: "#836441" },
  dark: { from: /#82755e/g, to: "#3b2e1f" },
};

/**
 * Paint a drawing's shelf posts in the About shelf's color.
 * @param {string} svg
 * @param {{dark: boolean}} options
 */
export function paintPosts(svg, { dark }) {
  const { from, to } = dark ? POSTS.dark : POSTS.light;
  return svg.replace(from, to);
}

/** @param {number} value */
const round = (value) => Number(value.toFixed(1));

/**
 * @param {string} tag
 * @param {string} name
 */
function attribute(tag, name) {
  const value = tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  if (value === undefined) throw new Error(`Relief needs ${name} on ${tag}`);
  return value;
}

/**
 * Measure the painted pixels of a prop, in the drawing's own units.
 * @param {string} head The root `<svg …>` tag.
 * @param {number[]} viewBox
 * @param {string} body
 * @returns {Promise<Bounds | null>}
 */
async function measure(head, viewBox, body) {
  const [originX = 0, originY = 0, width = 0, height = 0] = viewBox;
  const columns = Math.round(width * SCALE);
  const rows = Math.round(height * SCALE);
  const alpha = new Uint8Array(columns * rows);
  /**
   * @param {import("sharp").Sharp} picture
   * @param {number} left
   * @param {number} top
   * @param {number} w
   * @param {number} h
   */
  const stamp = async (picture, left, top, w, h) => {
    const { data, info } = await picture
      .resize(w, h, { fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let y = Math.max(0, -top); y < h && y + top < rows; y++)
      for (let x = Math.max(0, -left); x < w && x + left < columns; x++) {
        const value = data[(y * w + x) * info.channels + 3] ?? 0;
        const at = (y + top) * columns + x + left;
        if (value > (alpha[at] ?? 0)) alpha[at] = value;
      }
  };
  // The SVG renderer cannot read an embedded WebP, so each picture is decoded
  // on its own.
  const images = [...body.matchAll(/<image\s[^>]*\/>/g)].map(([tag]) => tag);
  const drawn = body.replace(/<image\s[^>]*\/>/g, "");
  if (/<(?:path|polygon)\b/.test(drawn))
    await stamp(
      sharp(Buffer.from(`${head}${drawn}</svg>`)),
      0,
      0,
      columns,
      rows,
    );
  for (const tag of images)
    await stamp(
      sharp(
        Buffer.from(
          attribute(tag, "href").split("base64,")[1] ?? "",
          "base64",
        ),
      ),
      Math.round((Number(attribute(tag, "x")) - originX) * SCALE),
      Math.round((Number(attribute(tag, "y")) - originY) * SCALE),
      Math.round(Number(attribute(tag, "width")) * SCALE),
      Math.round(Number(attribute(tag, "height")) * SCALE),
    );

  let left = columns;
  let right = -1;
  let top = rows;
  let bottom = -1;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      if ((alpha[y * columns + x] ?? 0) < 128) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  if (right < 0) return null;
  // The foot is what stands on the plank: the lowest twelfth of the prop.
  let footLeft = right;
  let footRight = left;
  for (let y = Math.floor(bottom - (bottom - top) / 12); y <= bottom; y++)
    for (let x = left; x <= right; x++)
      if ((alpha[y * columns + x] ?? 0) >= 128) {
        footLeft = Math.min(footLeft, x);
        footRight = Math.max(footRight, x);
      }
  return {
    left: left / SCALE + originX,
    right: (right + 1) / SCALE + originX,
    top: top / SCALE + originY,
    bottom: (bottom + 1) / SCALE + originY,
    footLeft: footLeft / SCALE + originX,
    footRight: (footRight + 1) / SCALE + originX,
  };
}

/**
 * The shading, cut to the prop's own outline.
 * @param {string} source id of the element that gives the outline
 * @param {Bounds} bounds
 * @param {string} kind
 */
function shade(source, bounds, kind) {
  return (
    `<mask id="${source}-mask" style="mask-type:alpha"><use href="#${source}"/></mask>` +
    `<rect x="${round(bounds.left - 0.5)}" y="${round(bounds.top - 0.5)}" width="${round(bounds.right - bounds.left + 1)}" height="${round(bounds.bottom - bounds.top + 1)}" fill="url(#relief-${kind})" mask="url(#${source}-mask)"/>`
  );
}

/**
 * The parts of a plant drawing that are its pot: clay or stone, never leaf.
 * @param {string} body
 */
function potPaths(body) {
  return [...body.matchAll(/<path\s[^>]*\/>/g)]
    .map(([tag]) => tag)
    .filter((tag) => {
      const fill = tag.match(/\sfill="#([\da-f]{6})"/i)?.[1];
      if (!fill) return false;
      const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) =>
        parseInt(fill.slice(at, at + 2), 16),
      );
      return r > g + 8 && g > b + 4;
    })
    .join("");
}

/**
 * The shade opens down and to the right, so the light leaves that way: a long
 * soft glow from its mouth, and a pool on the plank past the lamp's feet.
 * @param {Bounds} bounds
 */
function lampLight({ left, right, top, bottom }) {
  const width = right - left;
  const x = left + width * 0.84;
  const y = top + (bottom - top) * 0.24;
  const beamX = x + width * 0.5;
  const beamY = y + width * 0.32;
  return (
    `<ellipse cx="${round(x)}" cy="${round(y)}" rx="${round(width * 0.3)}" ry="${round(width * 0.07)}" transform="rotate(-60 ${round(x)} ${round(y)})" fill="#ffe9ad"/>` +
    `<ellipse cx="${round(beamX)}" cy="${round(beamY)}" rx="${round(width * 1.5)}" ry="${round(width * 1.05)}" transform="rotate(32 ${round(beamX)} ${round(beamY)})" fill="url(#relief-beam)"/>` +
    `<ellipse cx="${round(x + width * 1.1)}" cy="${round(bottom)}" rx="${round(width * 2.2)}" ry="12" fill="url(#relief-glow)" mask="url(#relief-wood)"/>`
  );
}

/**
 * Grow the scenery's grass over the bottom of a shelf's two feet.
 * @param {string} body The shelf part, posts already painted.
 * @param {string} unit
 * @param {boolean} dark
 */
export function footGrass(body, unit, dark) {
  const colors = GROUND_GRASS[unit]?.[dark ? "dark" : "light"];
  if (!colors) throw new Error(`No grass colors for ${unit}`);
  const paint = (dark ? POSTS.dark : POSTS.light).to;
  const points = [...body.matchAll(/<polygon\s[^>]*>/g)]
    .filter(([tag]) => attribute(tag, "fill") === paint)
    .flatMap(([tag]) =>
      attribute(tag, "points")
        .trim()
        .split(/\s+/)
        .map((point) => point.split(",").map(Number)),
    )
    .map(([x = 0, y = 0]) => ({ x, y }));
  const middle =
    (Math.min(...points.map(({ x }) => x)) +
      Math.max(...points.map(({ x }) => x))) /
    2;
  const tufts = [
    points.filter(({ x }) => x < middle),
    points.filter(({ x }) => x >= middle),
  ].map((post, index) => {
    if (!post.length) throw new Error(`${unit} is missing a foot`);
    const ground = Math.max(...post.map(({ y }) => y));
    const foot = post.filter(({ y }) => y > ground - 8).map(({ x }) => x);
    const { shaded, lit } = grassTuft({
      left: Math.min(...foot),
      right: Math.max(...foot),
      ground,
      scale: 1,
    });
    return [shaded, lit]
      .map((path, layer) => {
        const id = `ground-grass-${index}-${layer}`;
        return (
          `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${round(ground - GRASS_RISE)}" y2="${round(ground + GRASS_FALL)}"><stop stop-color="${colors[layer]}"/><stop offset=".6" stop-color="${colors[0]}"/><stop offset="1" stop-color="${colors[0]}" stop-opacity="0"/></linearGradient>` +
          `<path d="${path}" fill="url(#${id})"/>`
        );
      })
      .join("");
  });
  return `<g data-foot-grass="">${tufts.join("")}</g>`;
}

/**
 * Give a finished shelf drawing the About shelf's 2.5D look: light on each
 * prop, a contact shadow under it, and lamplight at night. Every added shape is
 * cut to an outline that is already there, so no prop or plank changes shape.
 * @param {string} svg Self-contained approved drawing, pictures inlined.
 * @param {{dark: boolean, unit?: string}} options A unit also gets its grass.
 */
export async function addRelief(svg, { dark, unit }) {
  const head = svg.match(/^<svg[^>]*>/)?.[0];
  if (!head) throw new Error("Relief requires an SVG root");
  const viewBox = attribute(head, "viewBox").split(/\s+/).map(Number);
  const parts = [
    ...svg.matchAll(/(<g data-part="([^"]+)"[^>]*>)([\s\S]*?)<\/g>/g),
  ].map(([markup, open = "", id = "", body = ""]) => ({
    markup,
    open,
    id,
    body,
  }));
  const shelf = parts.find((part) => part.id === "shelf");
  if (!shelf) throw new Error("Relief requires a shelf");
  /** @type {string[]} */
  const contacts = [];
  /** @type {Map<string, string>} */
  const lit = new Map();
  for (const [index, { markup, open, id, body }] of parts.entries()) {
    if (id === "shelf") continue;
    const bounds = await measure(head, viewBox, body);
    if (!bounds) throw new Error(`Relief found nothing painted in ${id}`);
    const kind = reliefKind(id);
    const name = `relief-${index}`;
    if (!OFF_THE_PLANK.test(id)) {
      const foot = Math.max(
        bounds.footRight - bounds.footLeft,
        // A ball touches at a point, but its shadow is wider than that.
        kind === "ball" ? (bounds.right - bounds.left) * 0.6 : 0,
      );
      contacts.push(
        `<ellipse data-contact="${id}" cx="${round((bounds.footLeft + bounds.footRight) / 2 + foot * 0.08)}" cy="${round(bounds.bottom - 0.6)}" rx="${round(foot * 0.6 + 2)}" ry="${round(Math.min(6, 1.6 + foot * 0.05))}" fill="url(#relief-contact)"/>`,
      );
    }
    let light = shade(name, bounds, kind);
    const pot = /plant/.test(id) ? potPaths(body) : "";
    const potBounds = pot ? await measure(head, viewBox, pot) : null;
    if (potBounds)
      light +=
        `<defs><g id="${name}-pot">${pot}</g></defs>` +
        shade(`${name}-pot`, potBounds, "round");
    if (dark && NIGHT_LAMP.test(id)) light += lampLight(bounds);
    lit.set(markup, `${open}<g id="${name}">${body}</g>${light}</g>`);
  }
  let output = svg;
  for (const [before, after] of lit) output = output.replace(before, () => after);
  // The planks are repeated inside the mask because the shelf part itself has to
  // stay exactly as approved: the empty-shelf drawing is cut from it.
  return output.replace(
    shelf.markup,
    () =>
      `${DEFS}<mask id="relief-wood" style="mask-type:alpha">${shelf.body}</mask>` +
      `${shelf.markup}<g mask="url(#relief-wood)">${contacts.join("")}</g>` +
      (unit ? footGrass(shelf.body, unit, dark) : ""),
  );
}

import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import catalog from "../../src/app/components/stacks/illustration/artwork/catalog.json";
import { PALETTES } from "../../src/app/components/stacks/theme";
import {
  addRelief,
  footGrass,
  paintPosts,
  reliefKind,
} from "./room-artwork-relief.mjs";

const root = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 100 80">';
const shelf =
  '<g data-part="shelf" style="--order:0"><polygon points="10,80 110,80 110,90 10,90" fill="#b18e65"/></g>';
const prop = (id: string) =>
  `<g data-part="${id}" style="--order:1"><path d="M30 40H50V80H30Z" fill="#336699"/></g>`;
const drawing = (...ids: string[]) =>
  `${root}${shelf}${ids.map(prop).join("")}</svg>`;

describe("addRelief", () => {
  it("lights a prop inside its own outline and keeps its drawing", async () => {
    const svg = await addRelief(drawing("mac"), { dark: false });
    expect(svg).toContain(
      '<path d="M30 40H50V80H30Z" fill="#336699"/></g><mask id="relief-1-mask"',
    );
    expect(svg).toContain(
      '<rect x="29.5" y="39.5" width="21" height="41" fill="url(#relief-lit)" mask="url(#relief-1-mask)"/>',
    );
    expect(svg).toContain(shelf);
  });

  it("puts a contact shadow under standing props only", async () => {
    const contacts = async (id: string) =>
      (await addRelief(drawing(id), { dark: false })).match(
        /fill="url\(#relief-contact\)"/g,
      )?.length ?? 0;
    expect(await contacts("grab-mug")).toBe(1);
    expect(await contacts("pinboard")).toBe(0);
    expect(await contacts("talks-hanging-support")).toBe(0);
  });

  it("turns the desk lamps on at night", async () => {
    const glows = async (id: string, dark: boolean) =>
      (await addRelief(drawing(id), { dark })).includes(
        'fill="url(#relief-glow)"',
      );
    expect(await glows("lamp", true)).toBe(true);
    expect(await glows("musings-lamp", true)).toBe(true);
    expect(await glows("lamp", false)).toBe(false);
    expect(await glows("systems-sun-lamp", true)).toBe(false);
  });

  it("refuses a prop with nothing painted", async () => {
    await expect(
      addRelief(`${root}${shelf}<g data-part="mac"></g></svg>`, {
        dark: false,
      }),
    ).rejects.toThrow("nothing painted in mac");
  });
});

describe("paintPosts", () => {
  it.each([
    ["#9b886b", false, PALETTES.light.strap],
    ["#82755e", true, PALETTES.dark.strap],
  ])("paints the captured %s posts in About's color", (from, dark, to) => {
    expect(paintPosts(shelf.replace("#b18e65", from), { dark })).toBe(
      shelf.replace("#b18e65", to),
    );
  });
});

describe("reliefKind", () => {
  it.each([
    ["grab-photo-training-pickleball-group-v8", "flat"],
    ["pinboard", "flat"],
    ["action-projects-weightlifting", "flat"],
    ["grab-plant-musings", "flat"],
    ["grab-basketball", "ball"],
    ["golf-ball-shelf-a", "ball"],
    ["grab-can-sunkist-zero", "round"],
    ["books-packed-top", "lit"],
  ])("lights %s as %s", (id, kind) => {
    expect(reliefKind(id)).toBe(kind);
  });
});

it("lights every prop in all 24 shipped drawings", async () => {
  for (const asset of Object.values(catalog)) {
    const svg = await readFile(`public${asset.src}`, "utf8");
    const props = [...svg.matchAll(/data-part="([^"]+)"/g)].length - 1;
    const lit = svg.match(/<mask id="relief-\d+-mask"/g)?.length;
    expect(lit, asset.src).toBe(props);
  }
});

it("names the prop each shipped contact shadow belongs to", async () => {
  for (const asset of Object.values(catalog)) {
    const svg = await readFile(`public${asset.src}`, "utf8");
    const all = (pattern: RegExp) =>
      [...svg.matchAll(pattern)].map((match) => match[1]);
    const parts = all(/<g data-part="([^"]+)"/g);
    const owners = all(/<ellipse data-contact="([^"]+)"/g);
    expect(owners.length, asset.src).toBeGreaterThan(0);
    expect(new Set(parts).size, asset.src).toBe(parts.length);
    expect(parts, asset.src).toEqual(expect.arrayContaining(owners));
    expect(all(/(fill="url\(#relief-contact\)")/g), asset.src).toHaveLength(
      owners.length,
    );
  }
});

describe("footGrass", () => {
  const post = (x: number) =>
    `<polygon points="${x},50 ${x + 10},50 ${x + 10},90 ${x},90" fill="${PALETTES.light.strap}"/>`;

  it("grows a tuft over both feet, up from the ground", () => {
    const grass = footGrass(post(20) + post(120), "books", false);
    expect(grass.match(/<path /g)).toHaveLength(4);
    expect(grass).toContain('y1="66" y2="102"');
    expect(footGrass(post(20) + post(120), "books", false)).toBe(grass);
  });

  it("refuses a shelf without its own grass colors", () => {
    expect(() => footGrass(post(20), "about", false)).toThrow(
      "No grass colors for about",
    );
  });
});

import type { TOCItem } from "~/components/daylight/DaylightTOC";
import type { NotionBlock } from "~/components/notion/types";

import type { SystemsData } from "../types";

/** Sections that start folded (owner's call, 2026-09-09: Considerations
 * pushed Further Reading a screen further down). A deep link, a rail click,
 * or a search result still opens them. */
export const SECTIONS_FOLDED_BY_DEFAULT: ReadonlySet<string> = new Set([
  "further-reading",
]);

/** Layers that stay folded at every width until opened (owner's call: the
 * Domain Systems layer is 19 dropdowns long). A deep link still opens them. */
export const LAYERS_FOLDED_BY_DEFAULT: ReadonlySet<string> = new Set([
  "domain-systems",
]);

/** The rail's short labels for layers whose title runs past it. */
export const TOC_SHORT_LABELS: Readonly<Record<string, string>> = {
  "planning-review-cycles": "P & R Cycles",
};

/**
 * The rail: every section, with the seven layers nested under theirs so a
 * reader can land on one layer without opening the fold.
 */
export function systemsToc(data: SystemsData): TOCItem[] {
  return data.sections.flatMap((section) => [
    { id: section.id, label: section.title, emoji: section.icon },
    ...(section.layers ?? []).map((layer) => ({
      id: layer.id,
      label: TOC_SHORT_LABELS[layer.id] ?? layer.title,
      emoji: layer.icon,
      depth: 1 as const,
    })),
  ]);
}

/** The folds inside `blocks` that hold `id`, outermost first, ending with
 * `id` itself when it is a dropdown; null when `id` is not there. */
function foldsTo(blocks: NotionBlock[], id: string): string[] | null {
  for (const block of blocks) {
    if (block.type === "heading" && block.id === id) return [];
    if (block.type === "toggle") {
      if (block.id === id) return [id];
      const inner = foldsTo(block.children, id);
      if (inner) return block.id ? [block.id, ...inner] : inner;
    }
    if (block.type === "callout") {
      const inner = foldsTo(block.content, id);
      if (inner) return inner;
    }
    if (block.type === "bulleted_list" || block.type === "numbered_list") {
      for (const item of block.items) {
        const inner = foldsTo(item, id);
        if (inner) return inner;
      }
    }
  }
  return null;
}

/**
 * Every fold a link to `#id` opens, outermost first: the section, the layer,
 * then each dropdown around the target and the target itself when it is a
 * dropdown. The site gets the same answer from the DOM (DaylightSection's
 * hash target, LayerSections' and NotionToggle's hash handlers); the app
 * uses this. Empty when the page has no such anchor.
 */
export function revealPath(data: SystemsData, id: string): string[] {
  for (const section of data.sections) {
    if (section.id === id) return [id];
    if (section.layers) {
      for (const layer of section.layers) {
        if (layer.id === id) return [section.id, id];
        const inner = foldsTo(layer.blocks, id);
        if (inner) return [section.id, layer.id, ...inner];
      }
    } else {
      const inner = foldsTo(section.blocks, id);
      if (inner) return [section.id, ...inner];
    }
  }
  return [];
}

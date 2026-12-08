import { bookSlugFromUrl } from "~/lib/books/inlineFacts";
import { localMusingHref } from "~/lib/musings/links";
import {
  SITE_PAGES,
  type SitePageKey,
  isBareUrl,
  sitePageForHref,
} from "~/lib/site/pages";

import type { RichText } from "./types";

/**
 * What RichTextRenderer draws for one run of Notion rich text, decided
 * without React so the iOS app's native document (`ios/Chappy/Systems`) can
 * be tested against the same answers (`src/lib/systems/parity`).
 */
export type RunView =
  /** A workspace emoji (":sunsama:"), drawn as its downloaded image. */
  | { kind: "emoji"; src: string; name: string }
  /** A run with an MBTI type in it ("ENTJ-A"): coloured letters (manual). */
  | { kind: "mbti"; text: string }
  /** A link to a library book: cover, italic title. `label` is the owner's
   * words, or null when the run is a bare URL and the library's title shows. */
  | { kind: "book"; slug: string; href: string; label: string | null }
  | {
      kind: "text";
      text: string;
      bold: boolean;
      italic: boolean;
      code: boolean;
      /** Drawn in secondary ink (75% foreground). */
      soft: boolean;
      /** A Notion colour ("yellow_background"), or null. */
      color: string | null;
      link: RunLink | null;
    };

export type RunLink =
  /** A same-page section with its own glyph: the glyph replaces the run's
   * leading emoji. `readMore` runs ("Read more →") draw only the glyph and a
   * bent arrow. */
  | { kind: "section"; id: string; readMore: boolean }
  /** One of the site's own pages, with its glyph in front. */
  | { kind: "site"; page: SitePageKey; href: string }
  /** Any other link; `external` ones open in a new tab on the site. */
  | { kind: "link"; href: string; external: boolean };

const MBTI = /([EINSFTJP]{4})-([AT])/;

// The TL;DR hooks end in a "Read more →" link; the words give way to the
// section's glyph and a bent arrow.
export const READ_MORE = /^\s*read more\s*(?:→|->)?\s*$/i;

const LEADING_EMOJI = /^\p{Extended_Pictographic}️?\s*/u;

/**
 * Classifies a run. `hasSectionGlyph` says whether a same-page anchor has a
 * glyph of its own (`sectionIcon(id)` on the site); an anchor without one is
 * an ordinary link. `secondary` is the renderer's softened-description mode.
 */
export function classifyRun(
  run: RichText,
  hasSectionGlyph: (id: string) => boolean,
  secondary = false,
): RunView {
  if (run.customEmoji?.src) {
    return {
      kind: "emoji",
      src: run.customEmoji.src,
      name: run.customEmoji.name,
    };
  }

  if (MBTI.test(run.text)) return { kind: "mbti", text: run.text };

  // Any run that points at a library book becomes the shared book link. A
  // bare URL shows the library's title; words the owner wrote stay as
  // written. Annotations on the run are ignored.
  const slug =
    bookSlugFromUrl(run.text) ?? (run.link ? bookSlugFromUrl(run.link) : null);
  if (slug) {
    return {
      kind: "book",
      slug,
      href: run.link ?? run.text,
      label: isBareUrl(run.text) ? null : run.text,
    };
  }

  const sectionId =
    run.link?.startsWith("#") && hasSectionGlyph(run.link.slice(1))
      ? run.link.slice(1)
      : null;
  const page = !sectionId && run.link ? sitePageForHref(run.link) : null;

  let text = run.text;
  if (sectionId) {
    text = run.text.replace(LEADING_EMOJI, "");
  } else if (page && isBareUrl(run.text)) {
    // The title, not the short label, with the possessive typeset the way
    // Notion's own page titles are.
    text = SITE_PAGES[page].title.replace(/'/g, "’");
  }

  let link: RunLink | null = null;
  if (sectionId) {
    link = { kind: "section", id: sectionId, readMore: READ_MORE.test(run.text) };
  } else if (page && run.link) {
    link = { kind: "site", page, href: run.link };
  } else if (run.link) {
    const href = localMusingHref(run.link);
    link = {
      kind: "link",
      href,
      external: href.startsWith("http") || href.startsWith("//"),
    };
  }

  const color = run.color ?? null;
  return {
    kind: "text",
    text,
    bold: run.bold ?? false,
    italic: run.italic ?? false,
    code: run.code ?? false,
    soft: secondary && !run.bold && (!color || color === "default"),
    color,
    link,
  };
}

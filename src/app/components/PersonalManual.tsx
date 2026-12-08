"use client";

import { BookOpenTextIcon } from "@phosphor-icons/react";

import { SectionIcon } from "~/components/daylight/sectionIcons";

import DocCard, { DocSectionLabel } from "./DocCard";
import { DOC_CARDS, MANUAL_CARD_LABELS } from "./docCards";

export type ManualSectionRow = { id: string; title: string; icon: string };

/**
 * The manual's card: its five sections as a table of contents, each behind
 * the glyph the page gives it. Read from the synced snapshot by
 * PersonalSystems, with a shorter personality label for the card.
 */
export default function PersonalManual({
  updated,
  sections,
}: {
  updated: string;
  sections: ManualSectionRow[];
}) {
  return (
    <DocCard
      href={DOC_CARDS.manual.href}
      title={DOC_CARDS.manual.title}
      glyph={BookOpenTextIcon}
      sky={DOC_CARDS.manual.sky}
      updated={updated}
      description={DOC_CARDS.manual.description}
    >
      <ol
        data-manual-section-index=""
        className="grid grid-cols-2 gap-x-4 gap-y-2"
      >
        {sections.map((section) => (
          <li
            key={section.id}
            className="homepage-card-section-label flex min-w-0 items-center gap-2"
          >
            <SectionIcon
              id={section.id}
              emoji={section.icon}
              size={15}
              className="shrink-0"
            />
            <DocSectionLabel>
              {MANUAL_CARD_LABELS[section.id] ?? section.title}
            </DocSectionLabel>
          </li>
        ))}
      </ol>
    </DocCard>
  );
}

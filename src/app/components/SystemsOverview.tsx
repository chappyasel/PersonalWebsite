"use client";

import { GearIcon } from "@phosphor-icons/react";

import { SectionIcon } from "~/components/daylight/sectionIcons";

import DocCard, { DocSectionLabel } from "./DocCard";
import { DOC_CARDS } from "./docCards";

export type SystemsLayerRow = {
  id: string;
  number: number | null;
  title: string;
  icon: string;
};

/**
 * The seven layer titles come from the synced document snapshot.
 */
export default function SystemsOverview({
  updated,
  layers,
}: {
  updated: string;
  layers: SystemsLayerRow[];
}) {
  return (
    <DocCard
      href={DOC_CARDS.systems.href}
      title={DOC_CARDS.systems.title}
      glyph={GearIcon}
      sky={DOC_CARDS.systems.sky}
      updated={updated}
      description={DOC_CARDS.systems.description}
    >
      <ol
        data-systems-layer-index=""
        className="grid grid-cols-2 gap-x-4 gap-y-2"
      >
        {layers.map((layer) => (
          <li
            key={layer.id}
            className="homepage-card-section-label flex min-w-0 items-center gap-2"
          >
            <SectionIcon
              id={layer.id}
              emoji={layer.icon}
              size={15}
              className="shrink-0"
            />
            <DocSectionLabel>
              {layer.title}
            </DocSectionLabel>
          </li>
        ))}
      </ol>
    </DocCard>
  );
}

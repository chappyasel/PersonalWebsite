import type { BookLookup, NotionBlock } from "../types";
import { SunHorizonIcon } from "@phosphor-icons/react/dist/ssr";

import DaylightHeroMeta from "~/components/daylight/HeroMeta";
import SkyHero from "~/components/daylight/SkyHero";
import { NotionBlockRenderer } from "~/components/notion";
import { SITE_PAGES } from "~/lib/site/pages";

import { ROUTINE_PHONE_TITLE } from "../outline";

export default function RoutineHero({
  intro,
  lastUpdated,
  bookLookup,
}: {
  intro: NotionBlock[];
  lastUpdated: string;
  bookLookup?: BookLookup;
}) {
  return (
    <SkyHero>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <SunHorizonIcon
            size={28}
            weight="duotone"
            className="shrink-0 text-[hsl(var(--dl-sky-ink))]"
          />
          <h1 className="dl-hero-title">
            <span className="sm:hidden">{ROUTINE_PHONE_TITLE}</span>
            <span className="hidden sm:inline">{SITE_PAGES.routine.title}</span>
          </h1>
        </div>

        {/* Notion's own opening paragraphs, links intact */}
        <div className="dl-prose">
          {intro.map((block, i) => (
            <NotionBlockRenderer
              key={i}
              block={block}
              bookLookup={bookLookup}
            />
          ))}
        </div>

        <DaylightHeroMeta lastUpdated={lastUpdated} />
      </div>
    </SkyHero>
  );
}

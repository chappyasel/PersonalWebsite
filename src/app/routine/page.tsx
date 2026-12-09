import rawData from "../../../public/data/routine.json";
import type { ResolvingMetadata } from "next";

import { lookupInlineBooks } from "~/lib/books/inlineLookup";
import { loadSitePageCards } from "~/lib/site/pageCards";
import {
  type SectionSearchParams,
  sectionMetadata,
} from "~/lib/site/sectionMetadata";

import RoutineHero from "./components/RoutineHero";
import RoutineSection from "./components/RoutineSection";
import RoutineTimeline from "./components/RoutineTimeline";
import SupplementCardsSection from "./components/SupplementCards";
import { DaylightTOCSidebar } from "~/components/daylight/DaylightTOC";
import SkyFooter from "~/components/daylight/SkyFooter";
import { HashScrollSpacer } from "~/components/daylight/hashTarget";
import { DocumentGallery } from "~/components/images/DocumentGallery";
import { SitePageCardsProvider } from "~/components/site/SitePageCards";

import { WHY_EARLY, RANTS_START_FOLDED, SUPP_STACKS, otherRants, routineToc } from "./outline";
import type { RoutineData } from "./types";

const data = rawData as unknown as RoutineData;

export function generateMetadata(
  { searchParams }: { searchParams: SectionSearchParams },
  parent: ResolvingMetadata,
) {
  return sectionMetadata("routine", searchParams, parent);
}

export default async function RoutinePage() {
  // The page is static JSON. The library only decorates its book links, and
  // the placard loaders only feed the hover cards on links to the site's
  // other pages.
  const [bookLookup, cards] = await Promise.all([
    lookupInlineBooks("routine:books", data),
    loadSitePageCards("routine"),
  ]);

  // The supp-stacks essay's prose goes to the supplement section; the rest
  // follow the timeline (outline.ts).
  const suppStacksRant = data.rants.find((r) => r.id === SUPP_STACKS.id);
  const rants = otherRants(data);
  const tocItems = routineToc(data);

  return (
    <SitePageCardsProvider cards={cards}>
      <DocumentGallery>
        <div className="daylight-root dl-ground-arc min-h-screen bg-background text-foreground">
          <main className="relative">
            <RoutineHero
              intro={data.intro}
              lastUpdated={data.lastUpdated}
              bookLookup={bookLookup}
            />

            {/* Content with TOC */}
            <div className="dl-columns mt-11 px-4 pb-12">
              <DaylightTOCSidebar items={tocItems} />
              <div className="dl-column space-y-14" data-routine-content>
                {/* Why So Early - collapsible preface */}
                {data.whyEarly.length > 0 && (
                  <RoutineSection
                    section={{ ...WHY_EARLY, blocks: data.whyEarly }}
                    bookLookup={bookLookup}
                  />
                )}

                {/* The Timeline */}
                <RoutineTimeline
                  am={data.timeline.am}
                  pm={data.timeline.pm}
                  bookLookup={bookLookup}
                />

                {/* Supp Stacks (merged rant + cards) */}
                {(data.supplements.am.length > 0 ||
                  data.supplements.pm.length > 0) && (
                  <SupplementCardsSection
                    am={data.supplements.am}
                    pm={data.supplements.pm}
                    contextBlocks={suppStacksRant?.blocks}
                    bookLookup={bookLookup}
                  />
                )}

                {/* Related Rants (excluding supp-stacks): long essays, so they
                  start folded (owner's call); a deep link or a rail click
                  opens one. */}
                {rants.map((section) => (
                  <RoutineSection
                    key={section.id}
                    section={section}
                    bookLookup={bookLookup}
                    defaultOpen={!RANTS_START_FOLDED}
                  />
                ))}

                <HashScrollSpacer />
              </div>
            </div>
            <SkyFooter />
          </main>
        </div>
      </DocumentGallery>
    </SitePageCardsProvider>
  );
}

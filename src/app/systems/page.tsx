import rawData from "../../../public/data/systems.json";
import React from "react";

import { systemsToc } from "./lib/outline";
import { lookupInlineBooks } from "~/lib/books/inlineLookup";
import { loadSitePageCards } from "~/lib/site/pageCards";

import SystemsHero from "./components/SystemsHero";
import SystemsSection from "./components/SystemsSection";
import { DaylightTOCSidebar } from "~/components/daylight/DaylightTOC";
import SkyFooter from "~/components/daylight/SkyFooter";
import { DocumentGallery } from "~/components/images/DocumentGallery";
import { SitePageCardsProvider } from "~/components/site/SitePageCards";

import type { SystemsData } from "./types";

const data = rawData as unknown as SystemsData;

// Static, refreshed daily like the homepage. A shared section link
// (/systems?section=<id>) is rewritten to share/[section] in next.config.js,
// so its preview card never makes this page read searchParams, which
// would render it on every request.
export const revalidate = 86400;

export default async function SystemsPage() {
  // The page is static JSON. The library only decorates its book links (the
  // twenty in Further Reading and the one in the intro), and the placard
  // loaders only feed the hover cards on links to the site's other pages.
  const [bookLookup, cards] = await Promise.all([
    lookupInlineBooks("systems:books", data),
    loadSitePageCards("systems"),
  ]);

  const tocItems = systemsToc(data);

  return (
    <SitePageCardsProvider cards={cards}>
      <DocumentGallery>
        <div className="daylight-root dl-ground-wash min-h-screen bg-background text-foreground">
          <main className="relative">
            <SystemsHero
              intro={data.intro}
              lastUpdated={data.lastUpdated}
              bookLookup={bookLookup}
            />

            {/* Content with TOC */}
            <div className="dl-columns mt-11 px-4 pb-12">
              <DaylightTOCSidebar items={tocItems} />
              <div className="dl-column space-y-14" data-systems-content>
                {data.sections.map((section) => (
                  <SystemsSection
                    key={section.id}
                    section={section}
                    bookLookup={bookLookup}
                  />
                ))}
              </div>
            </div>
            <SkyFooter />
          </main>
        </div>
      </DocumentGallery>
    </SitePageCardsProvider>
  );
}

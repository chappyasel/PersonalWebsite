import SystemsPage from "../../page";
import type { ResolvingMetadata } from "next";

import { sectionMetadata } from "~/lib/site/sectionMetadata";
import { requireSharedSection } from "~/lib/site/sectionShareRoute";

// A shared section link, /systems?section=<id>, lands here through the rewrite
// in next.config.js. The page is the whole document; only the preview card
// names the section. Each id renders on its first visit and is then served
// from cache, so /systems itself stays static. An unknown id redirects to
// /systems, which carries the document's own card.
export const revalidate = 86400;

export function generateStaticParams() {
  return [];
}

export function generateMetadata(
  { params }: { params: Promise<{ section: string }> },
  parent: ResolvingMetadata,
) {
  return sectionMetadata("systems", params, parent);
}

export default async function SystemsSectionShare({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  await requireSharedSection("systems", params);
  return <SystemsPage />;
}

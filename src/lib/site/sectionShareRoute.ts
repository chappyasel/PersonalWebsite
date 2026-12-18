import { redirect } from "next/navigation";
import "server-only";

import { getSectionPreview } from "./sectionPreviews.server";
import type { SectionSharePage } from "./sectionShare";

/**
 * The share route renders the whole document only for a section the page
 * has. Any other id redirects to the plain page, so a stream of made-up ids
 * caches small redirects rather than a full copy of the page each. The
 * browser keeps the link's #fragment across the redirect.
 */
export async function requireSharedSection(
  page: SectionSharePage,
  params: Promise<{ section: string }>,
) {
  if (!getSectionPreview(page, (await params).section)) redirect(`/${page}`);
}

import { homepageSlots } from "../../homepageSlots";
import { type Metadata } from "next";

import { buildHomepageBookPlacard } from "~/lib/books/homepagePlacard";
import { getDefaultBooks } from "~/server/queries/books";
import { orEmpty } from "~/server/queries/degrade";
import { getGitHubActivity } from "~/server/queries/github";
import {
  EMPTY_WEIGHTLIFTING_PLACARD,
  emptyActivityMosaic,
  getCachedActivityMosaic,
  getCachedWeightliftingPlacard,
} from "~/server/queries/weightlifting";

import AppCard from "./AppCard";

// The same day-long cache as the homepage, whose sections this shows.
export const revalidate = 86400;
export const metadata: Metadata = {
  title: "Room card",
  robots: { index: false, follow: false },
};

/** The room's section cards for the iOS app's native card over Home, which
 * draws its own glass and loads this page into a clear web view inside it.
 * Nothing on the site links here. */
export default async function AppCardPage({
  searchParams,
}: {
  searchParams: Promise<{ unit?: string }>;
}) {
  const { unit } = await searchParams;
  const allBooks = (await orEmpty("card:books", getDefaultBooks, [])).filter(
    (book) => !book.abandoned,
  );
  const [activity, liftingPlacard, github] = await Promise.all([
    orEmpty(
      "card:activity",
      () => getCachedActivityMosaic(12),
      emptyActivityMosaic(12),
    ),
    orEmpty(
      "card:lifting",
      getCachedWeightliftingPlacard,
      EMPTY_WEIGHTLIFTING_PLACARD,
    ),
    orEmpty("card:github", getGitHubActivity, null),
  ]);
  const bookPlacard = buildHomepageBookPlacard(allBooks);
  const slots = homepageSlots({
    bookCovers: allBooks.slice(0, 60).map((book) => ({
      id: book.id,
      title: book.title,
      author: book.author,
      coverUrl: book.coverUrl,
    })),
    bookStats: bookPlacard.stats,
    activity,
    liftingPlacard,
    github,
  });
  return <AppCard bookPlacard={bookPlacard} slots={slots} initialUnit={unit} />;
}

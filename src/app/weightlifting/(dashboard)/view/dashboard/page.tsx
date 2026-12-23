import { WeightliftingDashboard } from "../../../components/WeightliftingDashboard";
import { RenderTimeProvider } from "../../../lib/renderTime";
import { wlSearchParamsCache } from "../../../lib/searchParams";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { type SearchParams } from "nuqs/server";

import { HydrateClient, api } from "~/trpc/server";

/**
 * The dashboard for a URL that carries its state, such as ?year=2020. The proxy
 * rewrites those here, and this renders on each request. Every other visit gets
 * the cached page at /weightlifting. Two segments deep, so the homepage's
 * `(.)weightlifting/[slug]` sheet can't claim it.
 */
export default async function WeightliftingViewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { exercises, year } = await wlSearchParamsCache.parse(searchParams);

  // Fire-and-forget: pending queries stream into the client-side cache via
  // HydrateClient, so the dashboard's first render needs no client fetches
  void api.weightlifting.getStats.prefetch();
  void api.weightlifting.getTrainingAnalytics.prefetch();
  void api.weightlifting.getCategoryVolume.prefetch();
  void api.weightlifting.getTrainingSplits.prefetch();
  void api.weightlifting.getTopExercises.prefetch({ minSets: 10 });
  void api.weightlifting.getPersonalRecords.prefetch();
  void api.weightlifting.getSyncStatus.prefetch();
  void api.weightlifting.getCalendarData.prefetch({ year });
  // Guard hand-crafted URLs — tRPC input requires 1–20 exercises
  if (exercises.length > 0 && exercises.length <= 20) {
    void api.weightlifting.getStrengthProgression.prefetch({ exercises });
  }

  // Render the directory controls and first rows in the initial page.
  await api.weightlifting.getExerciseDirectory.prefetch();

  return (
    <HydrateClient>
      <NuqsAdapter>
        <RenderTimeProvider at={Date.now()}>
          <WeightliftingDashboard />
        </RenderTimeProvider>
      </NuqsAdapter>
    </HydrateClient>
  );
}

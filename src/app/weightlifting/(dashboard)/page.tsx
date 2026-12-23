import { WeightliftingDashboard } from "../components/WeightliftingDashboard";
import { RenderTimeProvider } from "../lib/renderTime";
import { DEFAULT_EXERCISES } from "../lib/searchParams";
// The React adapter, because the Next one reads useSearchParams, which leaves
// the dashboard out of a prerendered page's HTML.
import { NuqsAdapter } from "nuqs/adapters/react";

import {
  StaticHydrateClient,
  assertPrefetched,
  staticApi,
} from "~/trpc/static";

// WEIGHTLIFTING_REVALIDATE. Next needs a literal here. A sync revalidates the
// page sooner, through the tag on the cached queries below.
export const revalidate = 21600;

/**
 * The dashboard as cached HTML. Reading `searchParams` here would render it on
 * every request again, so the proxy sends URLs that carry dashboard state to
 * `view/dashboard` instead.
 */
export default async function WeightliftingPage() {
  const { weightlifting } = staticApi;
  await Promise.all([
    weightlifting.getStats.prefetch(),
    weightlifting.getTrainingAnalytics.prefetch(),
    weightlifting.getCategoryVolume.prefetch(),
    weightlifting.getTrainingSplits.prefetch(),
    weightlifting.getTopExercises.prefetch({ minSets: 10 }),
    weightlifting.getPersonalRecords.prefetch(),
    weightlifting.getSyncStatus.prefetch(),
    weightlifting.getCalendarData.prefetch({ year: new Date().getFullYear() }),
    weightlifting.getStrengthProgression.prefetch({
      exercises: DEFAULT_EXERCISES,
    }),
    weightlifting.getExerciseDirectory.prefetch(),
  ]);
  assertPrefetched();

  return (
    <StaticHydrateClient>
      <NuqsAdapter>
        <RenderTimeProvider at={Date.now()}>
          <WeightliftingDashboard />
        </RenderTimeProvider>
      </NuqsAdapter>
    </StaticHydrateClient>
  );
}

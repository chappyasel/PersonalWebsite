"use client";

import {
  DASHBOARD_SECTIONS,
  DASHBOARD_STORY,
  DASHBOARD_TITLE,
} from "../lib/dashboard";
import { wlSearchParams } from "../lib/searchParams";
import {
  BarbellIcon,
  CalendarDotsIcon,
  ChartBarIcon,
  ChartLineUpIcon,
  TrophyIcon,
} from "@phosphor-icons/react/dist/ssr";
import Image from "next/image";
import { useQueryState } from "nuqs";
import { memo } from "react";

import { HomeTitleLink } from "~/components/home-title-link";
import { CollapsibleSection } from "~/components/ui/collapsible-section";

import { AllExercises } from "./AllExercises";
import { PersonalRecords } from "./PersonalRecords";
import { StrengthProgressionChart } from "./StrengthProgressionChart";
import { SyncStatusIndicator } from "./SyncStatusIndicator";
import { TrainingOverYears } from "./TrainingOverYears";
import { YearCalendar } from "./YearCalendar";

// Adding or removing a lift renders the dashboard. These three don't show the
// selection, and the calendar alone is a cell and a tooltip for every day.
const TrainingHistory = memo(TrainingOverYears);
const WorkoutCalendar = memo(YearCalendar);
const ExerciseDirectory = memo(AllExercises);

export function WeightliftingDashboard() {
  const [selectedExercises, setSelectedExercises] = useQueryState(
    "exercises",
    wlSearchParams.exercises,
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6 font-sans sm:space-y-10">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex min-w-0 max-w-full flex-col gap-1">
          <HomeTitleLink
            className="min-w-0 max-w-full text-2xl md:text-4xl"
            iconClassName="h-7 w-7 md:h-9 md:w-9"
            icon={
              <Image
                src="/images/notion-emoji/weightlifting-app.png"
                alt="Weightlifting App"
                width={36}
                height={36}
                className="h-7 w-7 rounded-lg md:h-9 md:w-9"
              />
            }
          >
            <span className="truncate font-rounded">{DASHBOARD_TITLE}</span>
          </HomeTitleLink>
          {/* Align with the title text (icon width + gap) */}
          <div className="pl-9 md:pl-11">
            <SyncStatusIndicator />
          </div>
        </div>
      </div>

      {/* Story */}
      <p className="-mt-4 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
        {DASHBOARD_STORY.before}
        <a
          href={DASHBOARD_STORY.href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-neutral-300 underline-offset-2 transition-colors hover:text-neutral-700 dark:decoration-neutral-600 dark:hover:text-neutral-200"
        >
          {DASHBOARD_STORY.link}
        </a>
        {DASHBOARD_STORY.after}
      </p>

      {/* Training history */}
      <CollapsibleSection
        icon={<ChartBarIcon className="h-5 w-5" weight="bold" />}
        title={DASHBOARD_SECTIONS[0].title}
      >
        <TrainingHistory />
      </CollapsibleSection>

      {/* Featured Lifts PRs */}
      <CollapsibleSection
        icon={<TrophyIcon className="h-5 w-5" weight="bold" />}
        title={DASHBOARD_SECTIONS[1].title}
      >
        <PersonalRecords selectedExercises={selectedExercises} />
      </CollapsibleSection>

      {/* Strength Progression */}
      <CollapsibleSection
        icon={<ChartLineUpIcon className="h-5 w-5" weight="bold" />}
        title={DASHBOARD_SECTIONS[2].title}
      >
        <StrengthProgressionChart
          selectedExercises={selectedExercises}
          setSelectedExercises={setSelectedExercises}
        />
      </CollapsibleSection>

      {/* All Workouts Calendar */}
      <CollapsibleSection
        icon={<CalendarDotsIcon className="h-5 w-5" weight="bold" />}
        title={DASHBOARD_SECTIONS[3].title}
      >
        <WorkoutCalendar />
      </CollapsibleSection>

      <CollapsibleSection
        icon={<BarbellIcon aria-hidden className="h-5 w-5" />}
        title={DASHBOARD_SECTIONS[4].title}
      >
        <ExerciseDirectory />
      </CollapsibleSection>
    </div>
  );
}

"use client";

import { useWlPath } from "../lib/paths";
import {
  FEATURED_LABELS,
  SECTION_ERROR_LABELS,
  featuredRecords,
  featuredRowText,
} from "../lib/dashboard";
import { CACHED_QUERY_STALE_TIME, categoryColor } from "../lib/utils";

import { recordModalOrigin } from "~/lib/originFlight";

import SheetLink from "~/components/modal-sheet/SheetLink";
import { api } from "~/trpc/react";

import { Skeleton } from "~/components/ui/skeleton";

import { QueryErrorFallback } from "./QueryErrorFallback";

interface PersonalRecordsProps {
  selectedExercises: string[];
}

export function PersonalRecords({ selectedExercises }: PersonalRecordsProps) {
  const wlPath = useWlPath();
  const {
    data: records,
    isLoading,
    isError,
    refetch,
  } = api.weightlifting.getPersonalRecords.useQuery(undefined, {
    staleTime: CACHED_QUERY_STALE_TIME,
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-10 rounded" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <QueryErrorFallback
        label={SECTION_ERROR_LABELS.featured}
        onRetry={() => void refetch()}
      />
    );
  }

  if (!records || records.length === 0) {
    return <p className="text-sm text-neutral-500">{FEATURED_LABELS.empty}</p>;
  }

  const sorted = featuredRecords(records, selectedExercises);

  return (
    <div className="-mb-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-neutral-200 text-left text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
            <th className="pb-2 pr-4 font-medium">{FEATURED_LABELS.exercise}</th>
            <th className="pb-2 pr-4 text-right font-medium">{FEATURED_LABELS.oneRM}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((record) => (
            <tr
              key={record.exerciseName}
              className="border-b border-neutral-100 last:border-b-0 dark:border-neutral-700/50"
            >
              <td className="py-2 pr-4">
                {record.slug ? (
                  <SheetLink
                    href={wlPath(`/${record.slug}`)}
                    onClick={(event) =>
                      recordModalOrigin(
                        event.currentTarget.getBoundingClientRect(),
                      )
                    }
                    className="group flex items-center gap-2 text-neutral-800 dark:text-neutral-100"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: categoryColor(record.category),
                      }}
                    />
                    <span className="underline decoration-transparent underline-offset-2 transition-colors group-hover:decoration-neutral-300 dark:group-hover:decoration-neutral-500">
                      {record.exerciseName}
                    </span>
                  </SheetLink>
                ) : (
                  <span className="flex items-center gap-2 text-neutral-800 dark:text-neutral-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: categoryColor(record.category),
                      }}
                    />
                    {record.exerciseName}
                  </span>
                )}
                <span className="ml-[18px] text-xs text-neutral-400 dark:text-neutral-500">
                  {featuredRowText(record).instances}
                </span>
              </td>
              <td className="py-2 pr-4 text-right tabular-nums">
                <div className="text-neutral-600 dark:text-neutral-300">
                  {featuredRowText(record).oneRM}
                </div>
                <div className="text-xs text-neutral-400 dark:text-neutral-500">
                  {featuredRowText(record).set}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

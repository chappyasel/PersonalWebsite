"use client";

import {
  EXERCISE_SORTS,
  type ExerciseSort,
  exerciseLastUsed,
  filterExerciseDirectory,
} from "../lib/exerciseDirectory";
import {
  DIRECTORY_DEFAULT_SORT,
  DIRECTORY_LABELS,
  DIRECTORY_PAGE_SIZE,
  EXERCISE_SORT_LABELS,
  SECTION_ERROR_LABELS,
  directoryCategories,
  directoryCountLabel,
  directoryInstancesLabel,
} from "../lib/dashboard";
import { useWlPath } from "../lib/paths";
import { CACHED_QUERY_STALE_TIME, categoryColor } from "../lib/utils";
import { CaretRightIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";

import { api } from "~/trpc/react";

import SheetLink from "~/components/modal-sheet/SheetLink";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Skeleton } from "~/components/ui/skeleton";

import { QueryErrorFallback } from "./QueryErrorFallback";


export function AllExercises() {
  const path = useWlPath();
  const { data, isLoading, isError, refetch } =
    api.weightlifting.getExerciseDirectory.useQuery(undefined, {
      staleTime: CACHED_QUERY_STALE_TIME,
    });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<ExerciseSort>(DIRECTORY_DEFAULT_SORT);
  const [visible, setVisible] = useState(DIRECTORY_PAGE_SIZE);
  const categories = useMemo(
    () => directoryCategories(data ?? []),
    [data],
  );
  const filtered = useMemo(
    () => filterExerciseDirectory(data ?? [], query, category, sort),
    [data, query, category, sort],
  );
  const reset = () => {
    setVisible(DIRECTORY_PAGE_SIZE);
  };

  if (isLoading)
    return (
      <Skeleton
        className="h-64 w-full rounded-lg"
        aria-label="Loading exercises"
      />
    );
  if (isError)
    return (
      <QueryErrorFallback label={SECTION_ERROR_LABELS.exercises} onRetry={() => void refetch()} />
    );
  if (!data?.length)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        {DIRECTORY_LABELS.empty}
      </p>
    );

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlassIcon
            aria-hidden
            className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
          />
          <Input
            aria-label={DIRECTORY_LABELS.search}
            placeholder={DIRECTORY_LABELS.search}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              reset();
            }}
            className="pl-9"
          />
        </div>
        <div className="flex gap-2">
          <Select
            value={category}
            onValueChange={(value) => {
              setCategory(value);
              reset();
            }}
          >
            <SelectTrigger
              aria-label={DIRECTORY_LABELS.category}
              className="w-full sm:w-36"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{DIRECTORY_LABELS.allCategories}</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: categoryColor(c) }}
                    />
                    {c}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={sort}
            onValueChange={(value) => {
              if (EXERCISE_SORTS.includes(value as ExerciseSort))
                setSort(value as ExerciseSort);
              reset();
            }}
          >
            <SelectTrigger
              aria-label={DIRECTORY_LABELS.sort}
              className="w-full sm:w-40"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EXERCISE_SORTS.map((s) => (
                <SelectItem key={s} value={s}>
                  {EXERCISE_SORT_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="mb-1 mt-3 text-xs text-muted-foreground" aria-live="polite">
        {directoryCountLabel(filtered.length)}
      </p>
      {filtered.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {DIRECTORY_LABELS.noMatches}
        </p>
      ) : (
        <div className="divide-y divide-neutral-200 dark:divide-neutral-700">
          {filtered.slice(0, visible).map((exercise) => (
            <SheetLink
              key={exercise.displayName}
              href={path(`/${exercise.slug}`)}
              className="flex items-center gap-3 rounded-md py-3 text-left transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 dark:hover:bg-neutral-800/60"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: categoryColor(exercise.category),
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">
                    {exercise.displayName}
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {exercise.category}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-right text-xs font-normal tabular-nums">
                <span className="block">
                  {directoryInstancesLabel(exercise.instanceCount)}
                </span>
                <span className="mt-0.5 block text-muted-foreground">
                  Last {exerciseLastUsed(exercise.lastPerformed)}
                </span>
              </span>
              <CaretRightIcon
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
            </SheetLink>
          ))}
        </div>
      )}
      {visible < filtered.length && (
        <Button
          variant="outline"
          className="mt-3 w-full"
          onClick={() => setVisible(visible + DIRECTORY_PAGE_SIZE)}
        >
          {DIRECTORY_LABELS.showMore}
        </Button>
      )}
    </div>
  );
}

"use client";

import { syncStatusText } from "../lib/dashboard";
import { useNow } from "../lib/renderTime";
import { QUERY_STALE_TIME } from "../lib/utils";

import { api } from "~/trpc/react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";

export function SyncStatusIndicator() {
  const now = useNow();
  const { data } = api.weightlifting.getSyncStatus.useQuery(undefined, {
    staleTime: QUERY_STALE_TIME,
  });

  const status = data ? syncStatusText(data, now) : null;
  if (!status) return null;
  const [first, ...rest] = status.details;

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex cursor-default items-center gap-1.5 text-xs text-neutral-400 dark:text-neutral-500">
            {status.failed && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            )}
            {status.line}
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start" className="font-sans">
          <div className="space-y-0.5">
            <p>{first}</p>
            {rest.map((line) => (
              <p
                key={line}
                className={
                  status.failed && line === rest[rest.length - 1]
                    ? "text-amber-600 dark:text-amber-500"
                    : "text-muted-foreground"
                }
              >
                {line}
              </p>
            ))}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

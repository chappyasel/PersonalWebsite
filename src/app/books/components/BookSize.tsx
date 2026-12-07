"use client";

import { BOOK_SIZES, DEFAULT_BOOK_SIZE } from "../lib/size";
import { useQueryState } from "nuqs";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";

const sizes = BOOK_SIZES;

export function BookSize() {
  const [sizeParam, setSize] = useQueryState("size");
  const size = sizeParam ?? DEFAULT_BOOK_SIZE;

  const cycleSize = () => {
    const currentIndex = sizes.indexOf(size as (typeof sizes)[number]);
    const nextIndex = (currentIndex + 1) % sizes.length;
    void setSize(sizes[nextIndex] as string);
  };

  return (
    <TooltipProvider>
      <Tooltip delayDuration={200}>
        <TooltipTrigger asChild>
          <button
            onClick={cycleSize}
            aria-label={`Book size: ${size}. Click to cycle size.`}
            className="hidden size-10 items-center justify-center rounded-md bg-transparent text-sm font-medium text-muted-foreground transition-all hover:bg-secondary/80 hover:text-foreground md:flex"
          >
            {size}
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <p>Change book size</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

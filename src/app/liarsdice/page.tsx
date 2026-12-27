"use client";

import { CalculatorIcon, DiceOneIcon } from "@phosphor-icons/react";
import { useQueryStates } from "nuqs";
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { searchParamsParsers } from "./lib/searchParams";
import { type Input, type Output, play } from "~/lib/liarsdice";

import InputForm from "./components/InputForm";
import OutputTable from "./components/OutputTable";
import { HomeTitleLink } from "~/components/home-title-link";
import { Separator } from "~/components/ui/separator";
import { ThemeToggle } from "~/components/ui/theme-toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";

function parseDiceString(str: string): number[] {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const ch of str) {
    const n = parseInt(ch, 10);
    if (n >= 1 && n <= 6) counts[n - 1]!++;
  }
  return counts;
}

function diceToString(dice: number[]): string {
  let s = "";
  for (let i = 0; i < 6; i++) {
    s += String(i + 1).repeat(dice[i] ?? 0);
  }
  return s;
}

export default function LiarsDicePage() {
  return (
    <Suspense>
      <LiarsDiceContent />
    </Suspense>
  );
}

function LiarsDiceContent() {
  const [params, setParams] = useQueryStates(searchParamsParsers, {
    history: "replace",
  });

  const input: Input = useMemo(
    () => ({
      myDice: parseDiceString(params.dice),
      totalDice: params.total,
      countOnes: params.wild,
      currentBid: params.bid ?? undefined,
    }),
    [params],
  );

  const setInput = useCallback(
    (newInput: Input) => {
      void setParams({
        dice: diceToString(newInput.myDice) || null,
        total: newInput.totalDice,
        wild: newInput.countOnes,
        bid: newInput.currentBid ?? null,
      });
    },
    [setParams],
  );

  const [output, setOutput] = useState<Output>();

  useEffect(() => {
    const result = play(input);
    setOutput(result);
  }, [input]);

  return (
    <main className="m-auto flex max-w-xl flex-col items-center gap-4 p-4 font-sans">
      {/* Header */}
      <div className="flex w-full items-center justify-between">
        <HomeTitleLink
          className="text-xl"
          iconClassName="h-5 w-5"
          icon={<CalculatorIcon className="h-5 w-5" weight="bold" />}
        >
          Liar&apos;s Dice Calculator
        </HomeTitleLink>
        <TooltipProvider>
          <div className="flex items-center gap-1">
            <Tooltip delayDuration={200}>
              <TooltipTrigger asChild>
                <button
                  onClick={() =>
                    setInput({ ...input, countOnes: !input.countOnes })
                  }
                  aria-label="Toggle ones are wild"
                  className={`flex size-10 items-center justify-center rounded-md text-sm transition-all hover:bg-secondary/80 hover:text-foreground ${
                    input.countOnes
                      ? "text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  <DiceOneIcon
                    className="h-4 w-4"
                    weight={input.countOnes ? "fill" : "regular"}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>
                  Ones are wild:{" "}
                  <span className="font-semibold">
                    {input.countOnes ? "ON" : "OFF"}
                  </span>
                </p>
              </TooltipContent>
            </Tooltip>
            <ThemeToggle />
          </div>
        </TooltipProvider>
      </div>

      {/* Sticky Input */}
      <div className="sticky top-0 z-10 w-full rounded-lg border bg-background/95 p-4 shadow-sm backdrop-blur-sm">
        <InputForm input={input} onChange={setInput} />
      </div>

      <Separator />

      {output && <OutputTable output={output} currentBid={input.currentBid} />}
    </main>
  );
}

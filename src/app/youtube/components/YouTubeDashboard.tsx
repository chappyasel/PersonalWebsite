"use client";

import {
  CalendarDotsIcon,
  CaretDownIcon,
  ChartBarIcon,
  ChartLineUpIcon,
  ListBulletsIcon,
  YoutubeLogo,
} from "@phosphor-icons/react/dist/ssr";
import { AnimatePresence, motion } from "framer-motion";
import { type ReactNode, useState } from "react";

import { HomeTitleLink } from "~/components/home-title-link";

import { LearningPositivityMatrix } from "./LearningPositivityMatrix";
import { StatsCards } from "./StatsCards";
import { SyncStatusIndicator } from "./SyncStatusIndicator";
import { TopChannels } from "./TopChannels";
import { WatchTimeChart } from "./WatchTimeChart";
import { YearCalendar } from "./YearCalendar";

function CollapsibleSection({
  icon,
  title,
  defaultOpen = true,
  lazy = false,
  children,
}: {
  icon: ReactNode;
  title: string;
  defaultOpen?: boolean;
  lazy?: boolean;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [hasOpened, setHasOpened] = useState(defaultOpen);

  const handleToggle = () => {
    if (!isOpen && !hasOpened) setHasOpened(true);
    setIsOpen(!isOpen);
  };

  return (
    <section>
      <button
        onClick={handleToggle}
        className="mb-4 flex w-full items-center gap-2 font-rounded text-lg font-medium text-neutral-700 transition-opacity hover:opacity-80 dark:text-neutral-200"
      >
        {icon}
        <span>{title}</span>
        <CaretDownIcon
          className={`ml-auto h-4 w-4 text-neutral-400 transition-transform dark:text-neutral-500 ${isOpen ? "rotate-180" : ""}`}
          weight="bold"
        />
      </button>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
            style={{ overflow: "hidden" }}
          >
            <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800">
              {!lazy || hasOpened ? children : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function YouTubeDashboard() {
  return (
    <div className="mx-auto max-w-4xl space-y-10 font-sans">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="min-w-0">
          <HomeTitleLink
            className="min-w-0 max-w-full text-2xl md:text-4xl"
            iconClassName="h-7 w-7 md:h-9 md:w-9"
            icon={
              <YoutubeLogo
                className="h-7 w-7 text-red-600 md:h-9 md:w-9"
                weight="fill"
              />
            }
          >
            <span className="truncate font-rounded">
              Chappy&apos;s YouTube
            </span>
          </HomeTitleLink>
          {/* Align with the title text (icon width + gap) */}
          <div className="pl-9 md:pl-11">
            <SyncStatusIndicator />
          </div>
        </div>
      </div>

      {/* Stats */}
      <section>
        <StatsCards />
      </section>

      {/* Watch Time Over Time */}
      <CollapsibleSection
        icon={<ChartLineUpIcon className="h-5 w-5" weight="bold" />}
        title="Watch Time"
      >
        <WatchTimeChart />
      </CollapsibleSection>

      {/* Top Channels */}
      <CollapsibleSection
        icon={<ListBulletsIcon className="h-5 w-5" weight="bold" />}
        title="Top Channels"
        defaultOpen={false}
      >
        <TopChannels />
      </CollapsibleSection>

      {/* Learning × Positivity */}
      <CollapsibleSection
        icon={<ChartBarIcon className="h-5 w-5" weight="bold" />}
        title="Learning × Positivity"
        defaultOpen={false}
      >
        <LearningPositivityMatrix />
      </CollapsibleSection>

      {/* Calendar Heatmap */}
      <CollapsibleSection
        icon={<CalendarDotsIcon className="h-5 w-5" weight="bold" />}
        title="Daily Activity"
        defaultOpen={false}
        lazy
      >
        <YearCalendar />
      </CollapsibleSection>
    </div>
  );
}

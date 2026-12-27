"use client";

import { HouseLineIcon } from "@phosphor-icons/react/dist/ssr";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { cn, devBaseUrl } from "~/lib/util";

const swap = {
  initial: { opacity: 0, scale: 0.8 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.8 },
  transition: { duration: 0.2 },
};

/**
 * A page title that links home, its icon turning into a house under the
 * pointer. The hover state lives here on purpose: held in the page component,
 * it rendered every chart or book cover on the page at each enter and leave.
 */
export function HomeTitleLink({
  icon,
  iconClassName,
  className,
  children,
}: {
  icon: ReactNode;
  /** Size of the icon's box, shared by the house. */
  iconClassName: string;
  className: string;
  children: ReactNode;
}) {
  const [isHovered, setIsHovered] = useState(false);
  return (
    <Link
      href={
        process.env.NODE_ENV === "production"
          ? "https://www.chappyasel.com"
          : devBaseUrl()
      }
      className={cn(
        "group inline-flex items-center gap-2 font-semibold text-foreground transition-opacity hover:opacity-80",
        className,
      )}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center",
          iconClassName,
        )}
      >
        {/* When an exit ends, AnimatePresence renders the nearest LayoutGroup.
            On Books that is the whole shelf, so the icon gets its own. */}
        <LayoutGroup inherit={false}>
          <AnimatePresence mode="wait" initial={false}>
            {isHovered ? (
              <motion.div key="house-icon" {...swap}>
                <HouseLineIcon className={iconClassName} weight="bold" />
              </motion.div>
            ) : (
              <motion.div key="page-icon" {...swap}>
                {icon}
              </motion.div>
            )}
          </AnimatePresence>
        </LayoutGroup>
      </span>
      {children}
    </Link>
  );
}

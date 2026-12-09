"use client";

import type { Icon } from "@phosphor-icons/react";
import type { CSSProperties, ReactNode } from "react";

import SheetLink from "~/components/modal-sheet/SheetLink";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";

import { DOC_SKY_PAINT, type DocSky, skyBackground } from "./docCards";
import TiltCard from "./TiltCard";

export function DocSectionLabel({ children }: { children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="min-w-0 truncate font-medium text-foreground">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{children}</TooltipContent>
    </Tooltip>
  );
}

export type { DocSky } from "./docCards";

/**
 * A document preview with its title and description over the skyline.
 * The cover grows with its text, and the shared surface clips the artwork
 * to the card's corners. The section index and update date sit below it.
 */
export default function DocCard({
  href,
  title,
  glyph: Glyph,
  sky,
  updated,
  description,
  children,
}: {
  href: string;
  title: string;
  glyph: Icon;
  sky: DocSky;
  /** Already formatted ("September 2026"): the server formats it so the
   * client render cannot disagree across time zones. */
  updated: string;
  description: string;
  children?: ReactNode;
}) {
  const paint = DOC_SKY_PAINT[sky];
  const coverStyle: CSSProperties = {
    color: paint.ink,
    backgroundImage: skyBackground(paint),
  };
  const skylineStyle = {
    color: paint.silhouette,
    "--doc-ggb": paint.ggb,
  } as CSSProperties;

  return (
    <TiltCard
      interactive
      className="w-full intersect:motion-scale-in-90 intersect:motion-blur-in-sm intersect:motion-opacity-in-50 intersect:motion-duration-1000"
    >
      <SheetLink
        href={href}
        data-placard-link=""
        data-doc-card={sky}
        className="group relative block w-full"
      >
        <div
          data-placard-background=""
          data-placard-surface=""
          className="relative w-full overflow-hidden rounded-3xl border border-foreground/[0.06] bg-muted/40 shadow-[0px_4px_15px_1px_rgba(0,0,0,0.07)] backdrop-blur-lg transition-shadow duration-500 ease-out group-hover:shadow-[0px_8px_24px_0px_rgba(0,0,0,0.1)]"
        >
          <div
            data-doc-cover={sky}
            className="relative min-h-40 overflow-hidden sm:min-h-44"
            style={{ color: paint.ink }}
          >
            <div
              aria-hidden
              className="absolute inset-0 transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
              style={coverStyle}
            >
              <svg
                className="absolute bottom-0 left-0 h-[62%] w-full"
                style={skylineStyle}
              >
                <use href="#doc-skyline" width="100%" height="100%" />
                {paint.lights !== undefined && (
                  <use
                    href="#doc-skyline-lights"
                    width="100%"
                    height="100%"
                    opacity={paint.lights}
                  />
                )}
              </svg>
            </div>
            <div
              className="homepage-card-content relative"
              style={{ textShadow: "0 1px 12px rgb(0 0 0 / 0.35)" }}
            >
              <h2 className="flex items-center gap-2 homepage-card-title font-semibold">
                <Glyph
                  aria-hidden
                  weight="duotone"
                  className="size-5 shrink-0"
                />
                {title}
              </h2>
              <p className="mt-2 homepage-card-body opacity-80">{description}</p>
            </div>
          </div>

          <div className="homepage-card-content relative text-foreground">
            <TooltipProvider delayDuration={150}>{children}</TooltipProvider>
            <p className="mt-3 text-right homepage-card-meta text-muted-foreground opacity-60">
              Last updated {updated}
            </p>
          </div>
        </div>
      </SheetLink>
    </TiltCard>
  );
}

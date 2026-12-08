"use client";

import { UNITS, type UnitSlug, unitUrl } from "../data";
import { closeStacksPanel, useStacks } from "../store";
import type { MouseEvent, ReactNode } from "react";

function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * Travels the live room to a shelf the way a section link does: it closes an
 * open panel, records the shelf's URL, and animates the camera there. False
 * when there is no live world to travel (WebGL off, a modal open, a panel
 * mid-close), so a link can fall back to its fragment.
 */
export function travelToSection(unitIndex: number): boolean {
  const { modalOpen, panelState, travelTo } = useStacks.getState();
  if (!travelTo || modalOpen || panelState === "closing") return false;

  useStacks.getState().setFocusedInteraction(null);
  const pushSectionHistory = () => {
    const { pathname, search, hash } = window.location;
    const url = unitUrl(unitIndex, search);
    const here = `${pathname}${search}${hash}`;
    if (url !== here) window.history.pushState(null, "", url);
  };

  if (panelState === "open" || panelState === "opening") {
    closeStacksPanel();
    travelTo(unitIndex);
    const unsubscribe = useStacks.subscribe((state) => {
      if (state.panelState !== "closed") return;
      unsubscribe();
      pushSectionHistory();
    });
    return true;
  }

  pushSectionHistory();
  travelTo(unitIndex);
  return true;
}

export function StacksSectionLink({
  children,
  unit: unitSlug,
}: {
  children: ReactNode;
  unit: UnitSlug;
}) {
  const unitIndex = UNITS.findIndex((unit) => unit.slug === unitSlug);
  const unit = UNITS[unitIndex];
  if (!unit) return children;

  const href = `#${unit.urlSlug ?? unit.slug}`;
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || !isPlainPrimaryClick(event)) return;
    if (travelToSection(unitIndex)) event.preventDefault();
  };

  return (
    <a href={href} onClick={onClick}>
      {children}
    </a>
  );
}

"use client";

import {
  type StacksData,
  type StacksSlots,
  UNITS,
} from "../../components/stacks/data";
import {
  PLACARD_LAYER_CSS,
  placardBodyRepeatsTitle,
  usePlacardBodies,
} from "../../components/stacks/dom/PlacardLayer";
import { postToAppCard } from "../../components/stacks/dom/nativeCard";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** The page stays clear so the app's glass shows through, and the app's web
 * view scrolls it. */
const CARD_PAGE_CSS = `
  html, body { background: transparent !important; }
  body { overflow-x: hidden; }
`;

/**
 * Every unit's placard, one shown at a time. The app picks the unit with
 * `window.chappyCardShow(slug)` and sizes its card to the height this posts.
 * The wrapper carries the room sheet's attributes, so the cards wear the
 * sheet's styles: `data-stacks-glass-mode="native"` for its dark shell in
 * daylight, which the app's dark glass replaces.
 */
export default function AppCard({
  bookPlacard,
  slots,
  initialUnit,
}: {
  bookPlacard: StacksData["bookPlacard"];
  slots: StacksSlots;
  initialUnit?: string;
}) {
  const bodies = usePlacardBodies(bookPlacard, slots);
  const [shown, setShown] = useState(
    UNITS.some((unit) => unit.slug === initialUnit)
      ? initialUnit!
      : UNITS[0]!.slug,
  );
  const shownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const show = (slug: string) => {
      if (!UNITS.some((unit) => unit.slug === slug)) return;
      setShown(slug);
      window.scrollTo(0, 0);
    };
    window.chappyCardShow = show;
    return () => {
      if (window.chappyCardShow === show) delete window.chappyCardShow;
    };
  }, []);

  // Links leave the card: the app opens each one where it belongs. Captured
  // before React's handlers, so a Next link can't route this page instead.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      event.preventDefault();
      event.stopPropagation();
      postToAppCard({ open: anchor.href });
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);

  useLayoutEffect(() => {
    const el = shownRef.current;
    if (!el) return;
    let last = -1;
    const measure = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height === last) return;
      last = height;
      postToAppCard({ unit: shown, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown]);

  return (
    <div
      className="stacks-placard-layer font-serif text-foreground"
      data-stacks-glass-mode="native"
      data-app-card=""
    >
      <style>{PLACARD_LAYER_CSS + CARD_PAGE_CSS}</style>
      {UNITS.map((unit) => {
        const active = unit.slug === shown;
        return (
          <div
            key={unit.slug}
            ref={active ? shownRef : undefined}
            data-stacks-mobile-panel=""
            data-stacks-panel-unit={unit.slug}
            hidden={!active}
          >
            <div className="stacks-scroll placard-scroll px-5 pb-6 pt-1 font-serif text-foreground">
              <div
                data-duplicate-section-title={
                  placardBodyRepeatsTitle(unit.slug) ? "" : undefined
                }
                className="placard-body flex flex-col justify-start"
              >
                {bodies[unit.slug]}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

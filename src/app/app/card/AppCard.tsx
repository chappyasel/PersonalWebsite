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
  /* App builds that bleed the card's web view 24px up into its header, as
     the site's sheet does (MOBILE_CARD_BLEED_PX, HomeCardView.bleed), mark
     the page and get the 24px back as padding. Older builds don't, and keep
     the 4px. */
  html[data-card-bleed] [data-app-card] .placard-scroll { padding-top: 28px; }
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
}: {
  bookPlacard: StacksData["bookPlacard"];
  slots: StacksSlots;
}) {
  const bodies = usePlacardBodies(bookPlacard, slots);
  // Nothing shows until the app names a unit, so a section change during
  // the load can't leave the wrong cards under the app's title.
  const [shown, setShown] = useState<string | null>(null);
  // A unit's cards mount the first time it's shown, not all seven while the
  // room is starting (the room's own `usePreparedUnitSet` does the same).
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  const shownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const show = (slug: string) => {
      if (!UNITS.some((unit) => unit.slug === slug)) return;
      setShown(slug);
      setVisited((previous) =>
        previous.has(slug) ? previous : new Set(previous).add(slug),
      );
      window.scrollTo(0, 0);
    };
    window.chappyCardShow = show;
    postToAppCard({ ready: true });
    return () => {
      if (window.chappyCardShow === show) delete window.chappyCardShow;
    };
  }, []);

  // Taps that leave the card go to the app, which opens each one where it
  // belongs. A link's default is prevented as the click starts, so neither
  // WebKit nor a Next link navigates this page, while the cards' own
  // handlers (analytics, a year bar that keeps its tap) still run. The link
  // goes to the app only if the click bubbles out: a control inside a link
  // that stops it, such as a year bar, keeps the tap. A section link
  // (`#talks`) travels the room. A talk plays full screen from the app
  // rather than in this clipped web view, and the Vision Pro ride starts in
  // the room, where the scene is. Whole-card links (`data-placard-href`)
  // navigate or open a window, which the app's web view hands off itself.
  useEffect(() => {
    let pending: string | null = null;
    const onCapture = (event: MouseEvent) => {
      pending = null;
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const video = event.target.closest<HTMLElement>("[data-video-id]");
      if (video?.dataset.videoId) {
        event.preventDefault();
        event.stopPropagation();
        postToAppCard({
          open: `https://www.youtube.com/watch?v=${encodeURIComponent(video.dataset.videoId)}`,
        });
        return;
      }
      if (event.target.closest("[data-vision-ride-entry]")) {
        event.preventDefault();
        event.stopPropagation();
        postToAppCard({ action: "vision-ride" });
        return;
      }
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      event.preventDefault();
      const raw = anchor.getAttribute("href") ?? "";
      if (raw.startsWith("#")) {
        event.stopPropagation();
        postToAppCard({ section: raw });
        return;
      }
      pending = anchor.href;
    };
    const onBubble = () => {
      if (pending) postToAppCard({ open: pending });
      pending = null;
    };
    window.addEventListener("click", onCapture, true);
    window.addEventListener("click", onBubble);
    return () => {
      window.removeEventListener("click", onCapture, true);
      window.removeEventListener("click", onBubble);
    };
  }, []);

  useLayoutEffect(() => {
    const el = shownRef.current;
    if (!el || !shown) return;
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
                {visited.has(unit.slug) ? bodies[unit.slug] : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

"use client";

import { useMotionValue, useTransform } from "framer-motion";
import { type RefObject, useLayoutEffect } from "react";

// Preserve room for the first card's lift and shadow at rest.
export const MOBILE_CARD_BLEED_PX = 24;
// 72 cut too much of the text above and below (Owner, 2026-12-09). The iOS
// app's native card (`HomeCardView.fadeDepth`) uses the same depth.
export const MOBILE_SCROLL_FADE_PX = 48;

export function useMobileSheetScrollFade(
  ref: RefObject<HTMLDivElement | null>,
  attached: boolean,
  /** Fully clear this many px at the top before the fade starts: the app's
   * small pinned card scrolls under its title, where a 25% ghost of the
   * text read as overlap. */
  clearTopPx = 0,
  /** Fade the bottom too while there is more to read: the panel beside the
   * room ends inside the window, where a line would stop at a straight cut. */
  fadeBottom = false,
) {
  const progress = useMotionValue(0);
  const below = useMotionValue(0);
  const mask = useTransform([progress, below], ([strength = 0, rest = 0]: number[]) => {
    // The clipping edge must always be transparent. Animating its opacity
    // exposes a straight cut whenever content reaches it before the fade is
    // fully engaged. Grow the fade's depth instead: at rest it fits inside
    // the padding, then extends into the content as the reader scrolls.
    const depth =
      MOBILE_CARD_BLEED_PX +
      strength * (MOBILE_SCROLL_FADE_PX - MOBILE_CARD_BLEED_PX);
    // Where each alpha sits, as a share of the fade's depth.
    const stops = [
      [0, 0],
      [1 / 6, 0.05],
      [1 / 3, 0.25],
      [5 / 9, 0.55],
      [7 / 9, 0.85],
      [1, 1],
    ] as const;
    return `linear-gradient(to bottom, ${stops
      .map(
        ([at, alpha]) =>
          `rgb(0 0 0 / ${alpha}) ${at * depth + clearTopPx * strength}px`,
      )
      .join(", ")}${
      rest > 0 ? `, rgb(0 0 0 / 1) calc(100% - ${rest}px), transparent 100%` : ""
    })`;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !attached) {
      progress.set(0);
      below.set(0);
      return;
    }
    const update = () => {
      const room = Math.max(0, el.scrollHeight - el.clientHeight);
      const distance = Math.min(Math.max(0, el.scrollTop), room);
      // `scrollTop` can stop a fraction short of the rounded heights.
      const rest = room - distance;
      below.set(
        fadeBottom && rest > 1 ? Math.min(rest, MOBILE_SCROLL_FADE_PX) : 0,
      );
      const t = Math.min(1, distance / MOBILE_SCROLL_FADE_PX);
      progress.set(t * t * (3 - 2 * t));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    const observeChildren = () => {
      resize.disconnect();
      resize.observe(el);
      for (const child of el.children) resize.observe(child);
      update();
    };
    observeChildren();
    const mutations = new MutationObserver(observeChildren);
    mutations.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener("scroll", update);
      resize.disconnect();
      mutations.disconnect();
    };
  }, [attached, below, fadeBottom, progress, ref]);

  return { progress, mask };
}

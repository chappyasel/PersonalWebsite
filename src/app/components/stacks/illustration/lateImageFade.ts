const FADE_MS = 320;
/** Quicker than this and the picture was in the cache, so it was never missing. */
const LATE_MS = 80;

/** Fade a card's picture in when it comes off a slow network, instead of
 * letting it replace its empty box in one frame. Returns its own cleanup. */
export function fadeLateImages(root: HTMLElement) {
  const onLoad = (event: Event) => {
    const image = event.target;
    if (
      !(image instanceof HTMLImageElement) ||
      typeof image.animate !== "function" ||
      !image.closest("[data-stacks-desktop-panel], [data-stacks-mobile-panel]")
    )
      return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A missing entry means the browser's timing buffer is full. Fading a
    // picture that was on time costs nothing, so treat it as late.
    const timing = performance.getEntriesByName(image.currentSrc).at(-1);
    if (timing && timing.duration < LATE_MS) return;
    image.animate([{ opacity: 0 }, {}], {
      duration: FADE_MS,
      easing: "ease-out",
    });
  };
  // Load events don't bubble, so listen on the way down.
  root.addEventListener("load", onLoad, true);
  return () => root.removeEventListener("load", onLoad, true);
}

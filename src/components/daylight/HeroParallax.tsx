"use client";

import { useEffect, useRef } from "react";

import { deviceTilt, installDeviceTilt } from "~/lib/ios/deviceTilt";

import { isNativeShell } from "~/app/components/stacks/boot/nativeShell";

/** How fast the sky follows the phone's tilt, per second. */
const TILT_LAMBDA = 8;

/**
 * Drives the hero's depth: writes --dl-plxy (the scroll offset in px, clamped
 * to the hero's own height) onto the nearest .dl-hero, and daylight.css
 * translates each sky layer at its own depth from that one number. A rAF loop
 * instead of CSS scroll timelines because iOS drops those silently. Inside
 * the intercepted sheet the page scrolls in a container, not the window, so
 * the driver reads whichever of the two actually moves.
 *
 * In the iOS app it also writes the phone's tilt (src/lib/ios/deviceTilt.ts)
 * as --dl-tiltx and --dl-tilty, from -1 to 1, and the same layers slide by
 * their depth against the skyline, as if the hero were a window.
 */
export default function HeroParallax() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const hero = ref.current?.closest<HTMLElement>(".dl-hero");
    if (!hero) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scroller = hero.closest<HTMLElement>("[data-modal-scroller]");
    let raf = 0;
    const apply = () => {
      raf = 0;
      const y = scroller ? scroller.scrollTop : window.scrollY;
      const clamped = Math.min(Math.max(y, 0), hero.offsetHeight);
      hero.style.setProperty("--dl-plxy", `${clamped}px`);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });

    // The tilt eases toward each reading on its own frame loop, which runs
    // only while the app is sending or the sky is still settling to rest.
    let tiltRaf = 0;
    let tiltAt = 0;
    const tilt = { x: 0, y: 0 };
    const stepTilt = (time: number) => {
      const dt = tiltAt ? Math.min(0.05, (time - tiltAt) / 1000) : 0;
      tiltAt = time;
      const goal = deviceTilt.read();
      const k = 1 - Math.exp(-TILT_LAMBDA * dt);
      tilt.x += (goal.x - tilt.x) * k;
      tilt.y += (goal.y - tilt.y) * k;
      hero.style.setProperty("--dl-tiltx", tilt.x.toFixed(4));
      hero.style.setProperty("--dl-tilty", tilt.y.toFixed(4));
      const settled =
        goal.x === 0 &&
        goal.y === 0 &&
        Math.abs(tilt.x) < 0.001 &&
        Math.abs(tilt.y) < 0.001;
      tiltRaf = settled ? 0 : requestAnimationFrame(stepTilt);
      if (settled) tiltAt = 0;
    };
    const stopTilt = isNativeShell(navigator.userAgent)
      ? (installDeviceTilt(),
        deviceTilt.subscribe(() => {
          if (!tiltRaf) tiltRaf = requestAnimationFrame(stepTilt);
        }))
      : undefined;

    return () => {
      target.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
      stopTilt?.();
      if (tiltRaf) cancelAnimationFrame(tiltRaf);
    };
  }, []);

  return <span ref={ref} hidden />;
}

"use client";

import { useIsPresent } from "framer-motion";
import { useLayoutEffect, useRef } from "react";

import { GLASS_LEAVING_ATTRIBUTE } from "~/lib/ios/nativeGlass";

/** Inside a keyed glass surface that AnimatePresence swaps: marks the
 * surface as leaving once its exit starts, so the iOS app springs its glass
 * to the incoming one at once and fades the old text out itself
 * (src/lib/ios/nativeGlass.ts). Renders an empty hidden span. */
export function GlassLeaving() {
  const present = useIsPresent();
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const surface = marker.current?.parentElement;
    if (!surface) return;
    if (present) surface.removeAttribute(GLASS_LEAVING_ATTRIBUTE);
    else surface.setAttribute(GLASS_LEAVING_ATTRIBUTE, "");
  }, [present]);
  return <span ref={marker} hidden />;
}

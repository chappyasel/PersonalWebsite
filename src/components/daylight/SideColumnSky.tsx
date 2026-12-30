"use client";

import { useEffect, useRef } from "react";

import { installSideCover } from "~/lib/ios/sideColumn";

/** Carries a sky page's sky under an iPhone Duo's side column
 * (src/lib/ios/sideColumn.ts). A page open in a sheet leaves the page behind
 * it alone. */
export default function SideColumnSky() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current?.closest("[data-modal-scroller]")) return;
    return installSideCover();
  }, []);
  return <span ref={ref} hidden />;
}

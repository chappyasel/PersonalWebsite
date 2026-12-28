import { useCallback, useEffect, useRef } from "react";

import { publishPanelFraming } from "../store";
import { nativeCardCoverage } from "./nativeCard";

type Geometry = { peek: number; vh: number; away: boolean };

/** Frames the camera above the iOS app's own card. The app reports the card's
 * top edge only when it moves, and the page can hear that before it has the
 * full screen, so the last report is framed again once the page's size
 * settles. Without that, some launches left the bookcase 30px too high. */
export function useNativeCardFraming({ peek, vh, away }: Geometry) {
  const geometryRef = useRef<Geometry>({ peek, vh, away });
  geometryRef.current = { peek, vh, away };
  const reported = useRef<{ covered: number; expansion: number } | null>(null);

  const publish = useCallback(() => {
    const last = reported.current;
    if (!last) return;
    const { peek, vh, away } = geometryRef.current;
    publishPanelFraming(
      away
        ? null
        : {
            coverage: nativeCardCoverage(last.covered, peek, vh),
            expansion: Math.min(1, Math.max(0, last.expansion)),
          },
    );
  }, []);

  useEffect(publish, [publish, peek, vh]);

  return useCallback(
    (covered: number, expansion: number) => {
      reported.current = { covered, expansion };
      publish();
    },
    [publish],
  );
}

import { publishPanelFraming } from "../store";
import { useCallback, useEffect, useRef } from "react";

import { mobileSheetPeekHeight } from "./mobileSheetGeometry";
import { nativeCardCoverage } from "./nativeCard";

type Geometry = { peek: number; vh: number; away: boolean };

/** Frames the camera above the iOS app's own card. WebKit first gives the page
 * a height without the safe areas (729 of an iPhone 18 Pro's 874 points) and
 * often grows it without a `resize` event, which left the bookcase 30px too
 * high. So the app sends the height itself. For a build that doesn't, the last
 * report is framed again whenever the page does notice a new size. */
export function useNativeCardFraming({ peek, vh, away }: Geometry) {
  const geometryRef = useRef<Geometry>({ peek, vh, away });
  geometryRef.current = { peek, vh, away };
  const reported = useRef<{
    covered: number;
    expansion: number;
    roomHeight?: number;
  } | null>(null);

  const publish = useCallback(() => {
    const last = reported.current;
    if (!last) return;
    const { away, ...measured } = geometryRef.current;
    const vh = last.roomHeight ?? measured.vh;
    const peek = last.roomHeight
      ? mobileSheetPeekHeight(window.innerWidth, last.roomHeight)
      : measured.peek;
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
    (covered: number, expansion: number, roomHeight?: number) => {
      reported.current = { covered, expansion, roomHeight };
      publish();
    },
    [publish],
  );
}

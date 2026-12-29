import { publishPanelFraming } from "../store";
import { useCallback, useEffect, useRef } from "react";

import { nativeCardCoverage } from "./nativeCard";

type Room = { peek: number; vh: number };
type Geometry = Room & { away: boolean };

/** Frames the camera above the iOS app's own card. WebKit first gives the page
 * a height without the safe areas (729 of an iPhone 18 Pro's 874 points) and
 * often grows it without a `resize` event, which left the bookcase 30px too
 * high. So the app sends its own sizes. For a build that doesn't, the last
 * report is framed again whenever the page does notice a new size. */
export function useNativeCardFraming({ peek, vh, away }: Geometry) {
  const geometryRef = useRef<Geometry>({ peek, vh, away });
  geometryRef.current = { peek, vh, away };
  const reported = useRef<{
    covered: number;
    expansion: number;
    room?: Room;
  } | null>(null);

  const publish = useCallback(() => {
    const last = reported.current;
    if (!last) return;
    const { away, ...measured } = geometryRef.current;
    const { peek, vh } = last.room ?? measured;
    publishPanelFraming(
      away
        ? null
        : {
            coverage: nativeCardCoverage(
              last.covered,
              peek,
              vh,
              window.innerWidth,
            ),
            expansion: Math.min(1, Math.max(0, last.expansion)),
          },
    );
  }, []);

  useEffect(publish, [publish, peek, vh]);

  return useCallback(
    (covered: number, expansion: number, room?: Room) => {
      reported.current = { covered, expansion, room };
      publish();
    },
    [publish],
  );
}

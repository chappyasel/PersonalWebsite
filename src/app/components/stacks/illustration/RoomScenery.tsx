"use client";

import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

import type { RoomArtworkTheme } from "./artwork/types";
import "./roomScenery.css";
import { SCENERY_SHAPES, roomSceneryUrl } from "./sceneryStills";

/** One still, chosen in CSS so the first paint picks its theme and shape before
 * any script runs. The browser fetches only the one it shows. */
export function SceneryLayer({
  position,
  arrival,
  onArrived,
}: {
  position: number;
  arrival?: "waiting" | "fading";
  onArrived?: () => void;
}) {
  const style: Record<string, string> = {};
  for (const theme of ["light", "dark"] as const)
    for (const [shape] of SCENERY_SHAPES) {
      const url = roomSceneryUrl(position, theme, shape);
      if (url) style[`--scenery-${theme}-${shape}`] = `url("${url}")`;
    }
  return (
    <div
      className="room-scenery"
      data-scenery={position}
      data-arrival={arrival}
      style={style as CSSProperties}
      onAnimationEnd={onArrived}
      aria-hidden
    />
  );
}

function decodeStill(position: number, theme: RoomArtworkTheme) {
  const shape =
    SCENERY_SHAPES.find(
      ([, query]) => query && window.matchMedia?.(query).matches,
    )?.[0] ?? "desktop";
  const image = new Image();
  image.src = roomSceneryUrl(position, theme, shape) ?? "";
  // A still that fails to load leaves the gradient, never the wrong skyline.
  return image.decode().catch(() => undefined);
}

/** The hydrated room's still. A new stop fades in over the last one once its
 * picture is decoded, so travel never shows a blank view. */
export function RoomScenery({
  position,
  theme,
}: {
  position: number;
  theme: RoomArtworkTheme;
}) {
  const [layers, setLayers] = useState([position]);
  const shown = layers.at(-1)!;
  const [first] = useState({ position, theme });
  const [arrival, setArrival] = useState<"waiting" | "fading" | undefined>(
    "waiting",
  );
  // The shell is still dissolving over this layer. When it already shows the
  // still, start at full strength: fading in twice would dip to the gradient.
  useLayoutEffect(() => {
    if (
      document.documentElement.dataset.sceneryArrived === String(first.position)
    ) {
      setArrival(undefined);
      return;
    }
    let disposed = false;
    void decodeStill(first.position, first.theme).then(() => {
      if (!disposed) setArrival("fading");
    });
    return () => {
      disposed = true;
    };
  }, [first]);
  useEffect(() => {
    if (shown === position) return;
    let disposed = false;
    void decodeStill(position, theme).then(() => {
      if (!disposed) setLayers([shown, position]);
    });
    return () => {
      disposed = true;
    };
  }, [position, shown, theme]);
  return layers.map((layer) => (
    <SceneryLayer
      key={layer}
      position={layer}
      arrival={layer === first.position ? arrival : undefined}
      // Coming back from the 3D room shows this layer again. Left marked, it
      // would replay the fade.
      onArrived={() => setArrival(undefined)}
    />
  ));
}

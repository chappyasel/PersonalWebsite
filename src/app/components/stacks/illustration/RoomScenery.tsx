"use client";

import { type CSSProperties, useEffect, useState } from "react";

import type { RoomArtworkTheme } from "./artwork/types";
import "./roomScenery.css";
import { SCENERY_SHAPES, roomSceneryUrl } from "./sceneryStills";

/** One still, chosen in CSS so the first paint picks its theme and shape before
 * any script runs. The browser fetches only the one it shows. */
export function SceneryLayer({ position }: { position: number }) {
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
      style={style as CSSProperties}
      aria-hidden
    />
  );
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
  useEffect(() => {
    if (shown === position) return;
    let disposed = false;
    const shape =
      SCENERY_SHAPES.find(
        ([, query]) => query && window.matchMedia?.(query).matches,
      )?.[0] ?? "desktop";
    const image = new Image();
    image.src = roomSceneryUrl(position, theme, shape) ?? "";
    // A still that fails to load leaves the gradient, never the wrong skyline.
    void image
      .decode()
      .catch(() => undefined)
      .then(() => {
        if (!disposed) setLayers([shown, position]);
      });
    return () => {
      disposed = true;
    };
  }, [position, shown, theme]);
  return layers.map((layer) => <SceneryLayer key={layer} position={layer} />);
}

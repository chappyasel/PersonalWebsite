"use client";

import catalog from "./artwork/catalog.json";

/** Every empty shelf, as `--room-shelf-<unit>-<theme>-<viewport>`.
 *
 * The server inlines the drawings so the first paint needs no request. A server
 * component would send those 170 KB a second time in the flight data, so this
 * is a client component whose browser build leaves them out. Hydration keeps
 * the server's text. Mounted by a client navigation instead, it points at the
 * same drawings as files, and only the shelf on screen downloads. */
const SHELVES: Record<string, string> =
  typeof window === "undefined"
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- an import would reach the browser bundle
      (require("./artwork/shelves.generated.json") as Record<string, string>)
    : Object.fromEntries(
        Object.entries(catalog).map(([key, asset]) => [key, asset.shelfSrc]),
      );

const css = `:root{${Object.entries(SHELVES)
  .map(
    ([key, image]) => `--room-shelf-${key.replace("/", "-")}:url("${image}")`,
  )
  .join(";")}}`;

export function RoomShelfArt() {
  return (
    <style
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: css }}
    />
  );
}

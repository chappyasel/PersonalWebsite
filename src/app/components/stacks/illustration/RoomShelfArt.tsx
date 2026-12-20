"use client";

import { use, useMemo, useState, useSyncExternalStore } from "react";

import catalog from "./artwork/catalog.json";

type Shelves = Record<string, string>;

/** Read on the server only, so the browser's first load never carries it. */
const inlineShelves: Shelves | null =
  typeof window === "undefined"
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would reach the browser bundle
      (require("./artwork/shelves.generated.json") as Shelves)
    : null;

let loading: Promise<Shelves> | undefined;
/** A failed chunk falls back to the same drawings as files. The promise is kept
 * either way: a new one on each retry would suspend forever. */
function loadShelves() {
  loading ??= import("./artwork/shelves.generated.json").then(
    (module) => module.default as Shelves,
    () =>
      Object.fromEntries(
        Object.entries(catalog).map(([key, asset]) => [key, asset.shelfSrc]),
      ),
  );
  return loading;
}

function shelfCss(shelves: Shelves) {
  return `:root{${Object.entries(shelves)
    .map(
      ([key, image]) => `--room-shelf-${key.replace("/", "-")}:url("${image}")`,
    )
    .join(";")}}`;
}

const subscribe = () => () => undefined;

/** Every empty shelf, as `--room-shelf-<unit>-<theme>-<viewport>`.
 *
 * The server inlines the drawings so the first paint needs no request. A server
 * component would send those 170 KB a second time in the flight data, so this
 * is a client component and hydration keeps the server's text. A client
 * navigation has no server text: it loads the drawings as one cached chunk and
 * suspends until they are in, so the shell never shows without its shelf. */
export function RoomShelfArt() {
  const hydrating = useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  );
  // Sticky: the store reports false again as soon as hydration is done.
  const [fromServer] = useState(hydrating);
  const css = inlineShelves
    ? shelfCss(inlineShelves)
    : fromServer
      ? ""
      : shelfCss(use(loadShelves()));
  // React compares this object by identity: a new one on a later render would
  // replace the server's drawings with the empty string.
  const html = useMemo(() => ({ __html: css }), [css]);
  return <style suppressHydrationWarning dangerouslySetInnerHTML={html} />;
}

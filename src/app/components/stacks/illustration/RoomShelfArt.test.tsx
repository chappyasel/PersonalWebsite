// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { Suspense, startTransition } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { RoomShelfArt } from "./RoomShelfArt";
import catalog from "./artwork/catalog.json";
import shelves from "./artwork/shelves.generated.json";

it("keeps the server's inline drawings when it hydrates and renders again", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const recoverable = vi.fn();
  const host = document.createElement("div");
  host.innerHTML = "<style>:root{--room-shelf-1-light-desktop:inline}</style>";
  const root = await act(async () =>
    hydrateRoot(host, <RoomShelfArt />, { onRecoverableError: recoverable }),
  );
  await act(async () => root.render(<RoomShelfArt />));
  expect(host.textContent).toBe(":root{--room-shelf-1-light-desktop:inline}");
  expect(recoverable).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});

it("holds a client navigation until the drawings are in", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  // Plain React, not act: this is the transition a router navigation uses.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  try {
    root.render(<Suspense>previous page</Suspense>);
    await vi.waitFor(() => expect(host.textContent).toBe("previous page"));
    startTransition(() =>
      root.render(
        <Suspense>
          <RoomShelfArt />
          <p>boot shell</p>
        </Suspense>,
      ),
    );
    const seen: boolean[] = [];
    await vi.waitFor(
      () => {
        const shell = host.querySelector("p") !== null;
        if (shell) seen.push(host.querySelector("style") !== null);
        expect(shell).toBe(true);
      },
      { timeout: 4000 },
    );
    expect(seen).toEqual([true]);
    const css = host.querySelector("style")!.textContent;
    for (const [key, image] of Object.entries(shelves))
      expect(css).toContain(
        `--room-shelf-${key.replace("/", "-")}:url("${image}")`,
      );
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});

it("shows the shell with the drawing files when the chunk fails to load", async () => {
  vi.resetModules();
  vi.doMock("./artwork/shelves.generated.json", () => {
    throw new Error("chunk failed");
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    const failing = await import("./RoomShelfArt");
    root.render(
      <Suspense>
        <failing.RoomShelfArt />
      </Suspense>,
    );
    await vi.waitFor(
      () =>
        expect(host.querySelector("style")?.textContent).toContain(
          `--room-shelf-1-light-desktop:url("${catalog["1/light-desktop"].shelfSrc}")`,
        ),
      { timeout: 4000 },
    );
  } finally {
    root.unmount();
    vi.doUnmock("./artwork/shelves.generated.json");
    vi.unstubAllGlobals();
  }
});

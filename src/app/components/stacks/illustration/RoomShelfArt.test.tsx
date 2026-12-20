// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { RoomShelfArt } from "./RoomShelfArt";
import catalog from "./artwork/catalog.json";

it("keeps the server's inline drawings when it hydrates", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const recoverable = vi.fn();
  const host = document.createElement("div");
  host.innerHTML = "<style>:root{--room-shelf-1-light-desktop:inline}</style>";
  await act(async () => {
    hydrateRoot(host, <RoomShelfArt />, { onRecoverableError: recoverable });
  });
  expect(host.textContent).toBe(
    ":root{--room-shelf-1-light-desktop:inline}",
  );
  expect(recoverable).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});

it("points at the drawing files after a client navigation", async () => {
  const { render, cleanup } = await import("@testing-library/react");
  const css = render(<RoomShelfArt />).container.textContent!;
  for (const [key, asset] of Object.entries(catalog))
    expect(css).toContain(
      `--room-shelf-${key.replace("/", "-")}:url("${asset.shelfSrc}")`,
    );
  expect(css).not.toContain("data:");
  cleanup();
});

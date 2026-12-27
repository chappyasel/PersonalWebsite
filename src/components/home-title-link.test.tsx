// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LayoutGroup, LayoutGroupContext } from "framer-motion";
import { useContext } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { HomeTitleLink } from "./home-title-link";

afterEach(cleanup);

/** Reads the group as a shelf's AnimatePresence does, so it renders with it. */
function Cover({ onRender }: { onRender: () => void }) {
  useContext(LayoutGroupContext);
  onRender();
  return null;
}

it("swaps its icon without rendering the page's layout group", async () => {
  const cover = vi.fn();
  render(
    <LayoutGroup>
      <HomeTitleLink icon={<i />} iconClassName="h-5 w-5" className="text-xl">
        Title
      </HomeTitleLink>
      <Cover onRender={cover} />
    </LayoutGroup>,
  );
  cover.mockClear();

  const title = screen.getByRole("link", { name: "Title" });
  fireEvent.mouseEnter(title);
  await vi.waitFor(() => expect(title.querySelector("i")).toBeNull());
  fireEvent.mouseLeave(title);
  await vi.waitFor(() => expect(title.querySelector("i")).toBeTruthy());
  expect(cover).not.toHaveBeenCalled();
});

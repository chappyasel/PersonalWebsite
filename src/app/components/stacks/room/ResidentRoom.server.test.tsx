// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { ResidentRoom } from "./ResidentRoom";

vi.mock("../boot/worldBootSession", () => ({ worldBoot: {} }));
vi.mock("../store", () => ({ useStacks: {} }));

it("serves the whole document to crawlers and visitors without JavaScript", () => {
  const html = renderToStaticMarkup(
    <ResidentRoom fallback={<main>server document</main>}>room</ResidentRoom>,
  );
  expect(html).toContain("<main>server document</main>");
  expect(html).not.toContain("room</");
});

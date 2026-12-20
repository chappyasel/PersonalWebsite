// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import RoomBootShell from "./RoomBootShell";
import shelves from "./artwork/shelves.generated.json";

it("inlines every shelf drawing in the server HTML", () => {
  const html = renderToStaticMarkup(<RoomBootShell unitIndex={0} illustrated />);
  expect(Object.keys(shelves)).toHaveLength(24);
  for (const [key, image] of Object.entries(shelves))
    expect(html).toContain(
      `--room-shelf-${key.replace("/", "-")}:url("${image}")`,
    );
});

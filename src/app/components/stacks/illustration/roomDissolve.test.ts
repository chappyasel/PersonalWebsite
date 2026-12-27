// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("dissolves the drawing's scenery and leaves the loading number's alone", () => {
  document.body.innerHTML = `
    <div class="stacks-world-shell" data-room-presentation="dissolve">
      <div class="room-illustration"><i class="room-scenery"></i></div>
      <div class="room-loading-number"><i class="room-scenery"></i></div>
    </div>`;
  const css = readFileSync(
    "src/app/components/stacks/illustration/roomBootShell.css",
    "utf8",
  );
  const [, selectors] =
    /camera travels\.[^]*?\*\/([^{]*)\{\s*opacity: 0;/.exec(css) ?? [];
  const [drawing, number] = document.querySelectorAll(".room-scenery");
  expect(drawing!.matches(selectors!)).toBe(true);
  expect(number!.matches(selectors!)).toBe(false);
});

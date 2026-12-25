// @vitest-environment jsdom
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  GLASS_ICON_ATTRIBUTE,
  createGlassReader,
  readGlass,
  startNativeGlass,
} from "./nativeGlass";

const ROOT = join(__dirname, "../../..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")
      ? [path]
      : [];
  });
}

function rect(x: number, y: number, w: number, h: number): DOMRect {
  return {
    x,
    y,
    left: x,
    top: y,
    width: w,
    height: h,
    right: x + w,
    bottom: y + h,
    toJSON: () => ({}),
  } as DOMRect;
}

/** jsdom lays nothing out, and its Range has no rectangle at all. */
function textAt(box: DOMRect) {
  Range.prototype.getBoundingClientRect = () => box;
}

function place(element: Element, box: DOMRect) {
  element.getBoundingClientRect = () => box;
}

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-native-glass");
  vi.restoreAllMocks();
});

describe("native glass", () => {
  it("has an app icon for every icon a glass surface names", () => {
    const pattern = new RegExp(`${GLASS_ICON_ATTRIBUTE}="([A-Za-z]+)"`, "g");
    const names = new Set(
      sourceFiles(join(ROOT, "src")).flatMap((file) =>
        Array.from(readFileSync(file, "utf8").matchAll(pattern), (m) => m[1]!),
      ),
    );
    expect(names.size).toBeGreaterThan(0);
    const missing = [...names].filter(
      (name) =>
        !existsSync(
          join(
            ROOT,
            `ios/Chappy/Assets.xcassets/Phosphor/ph.${name}.bold.imageset`,
          ),
        ),
    );
    expect(missing).toEqual([]);
  });

  it("lays glass text out in the Georgia the app draws it in", () => {
    // Georgia Pro is narrower, so a title measured in it wraps in the app's
    // label and loses its last word.
    const css = readFileSync(join(ROOT, "src/styles/globals.css"), "utf8");
    const rule =
      /html\[data-native-glass\] \[data-glass-surface\] \{([^}]*)\}/.exec(
        css,
      )?.[1];
    expect(rule).toContain("--font-selected: Georgia;");
    expect(rule).toContain("font-family: Georgia, serif;");
  });

  it("reads a surface's place, text, icon and tap target", () => {
    document.body.innerHTML = `
      <a data-glass-surface href="https://example.com" style="border-top-left-radius: 999px; color: rgb(255, 255, 255)">
        Open Instagram
        <svg data-glass-icon="ArrowUpRight"></svg>
      </a>`;
    const link = document.querySelector("a")!;
    place(link, rect(100, 600, 200, 44));
    place(link.querySelector("svg")!, rect(270, 614, 15, 15));
    textAt(rect(120, 612, 140, 20));

    const reader = createGlassReader();
    const { surfaces } = readGlass(reader);

    expect(surfaces).toHaveLength(1);
    const [surface] = surfaces;
    expect(surface).toMatchObject({
      x: 100,
      y: 600,
      w: 200,
      h: 44,
      radius: 22,
      interactive: true,
      dark: true,
      contentHeight: null,
    });
    expect(surface!.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "press", x: 0, y: 0, w: 200, h: 44 }),
        expect.objectContaining({
          kind: "text",
          text: "Open Instagram",
          x: 20,
          y: 12,
        }),
        expect.objectContaining({ kind: "icon", name: "ArrowUpRight", x: 170 }),
      ]),
    );
  });

  it("leaves out disabled buttons and nested surfaces", () => {
    document.body.innerHTML = `
      <div data-glass-surface style="color: rgb(255, 255, 255)">
        <button disabled style="color: rgb(255, 255, 255)">Back</button>
        <button data-glass-surface style="color: rgb(255, 255, 255)">Retry</button>
      </div>`;
    const [outer, inner] = Array.from(
      document.querySelectorAll<HTMLElement>("[data-glass-surface]"),
    );
    place(outer!, rect(0, 0, 300, 100));
    place(inner!, rect(10, 10, 80, 30));
    place(outer!.querySelector("button")!, rect(100, 10, 80, 30));
    textAt(rect(110, 15, 40, 18));

    const { surfaces } = readGlass(createGlassReader());

    expect(surfaces).toHaveLength(2);
    expect(surfaces[0]!.parts.map((part) => part.kind)).toEqual(["text"]);
    expect(surfaces[0]!.parts.some((part) => part.kind === "press")).toBe(false);
    expect(surfaces[1]!.parts.map((part) => part.kind)).toEqual([
      "press",
      "text",
    ]);
  });

  it("draws a run of text nodes as one label", () => {
    document.body.innerHTML = `<span data-glass-surface style="color: rgb(255, 255, 255)"></span>`;
    const span = document.querySelector("span")!;
    span.append("6", " / ", "6");
    place(span, rect(0, 0, 60, 44));
    textAt(rect(10, 12, 40, 18));
    const [surface] = readGlass(createGlassReader()).surfaces;
    expect(surface!.parts).toEqual([
      expect.objectContaining({ kind: "text", text: "6 / 6" }),
    ]);
  });

  it("keeps one glass for a key as the page swaps its element", () => {
    document.body.innerHTML = `
      <section data-glass-surface="caption" data-glass-leaving style="color: rgb(255, 255, 255)">Old</section>
      <section data-glass-surface="caption" style="color: rgb(255, 255, 255)">New</section>`;
    const [old, next] = Array.from(document.querySelectorAll("section"));
    place(old!, rect(40, 500, 300, 40));
    place(next!, rect(60, 510, 260, 40));
    textAt(rect(80, 520, 100, 18));

    const reader = createGlassReader();
    const first = readGlass(reader).surfaces;
    // The outgoing one is left out; the app fades its text itself.
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ x: 60, w: 260, morphs: true });
    expect(first[0]!.parts).toEqual([
      expect.objectContaining({ kind: "text", text: "New" }),
    ]);

    old!.remove();
    const later = document.createElement("section");
    later.setAttribute("data-glass-surface", "caption");
    later.style.color = "rgb(255, 255, 255)";
    later.textContent = "Later";
    document.body.append(later);
    place(later, rect(70, 510, 240, 40));
    next!.setAttribute("data-glass-leaving", "");
    const second = readGlass(reader).surfaces;
    // Same glass, a new element in it.
    expect(second[0]!.id).toBe(first[0]!.id);
    expect(second[0]!.member).not.toBe(first[0]!.member);
  });

  it("keeps a keyed surface while it is transparent", () => {
    document.body.innerHTML = `<div style="opacity: 0"><div data-glass-surface="caption">Hi</div></div>`;
    place(document.querySelector("[data-glass-surface]")!, rect(0, 0, 50, 20));
    expect(readGlass(createGlassReader()).surfaces).toEqual([
      expect.objectContaining({ opacity: 0, morphs: true }),
    ]);
  });

  it("skips a surface that is fully transparent", () => {
    document.body.innerHTML = `<div style="opacity: 0"><div data-glass-surface>Hi</div></div>`;
    place(document.querySelector("[data-glass-surface]")!, rect(0, 0, 50, 20));
    expect(readGlass(createGlassReader()).surfaces).toEqual([]);
  });

  it("clicks the element the app pressed", () => {
    const posted: unknown[] = [];
    (window as unknown as { webkit: unknown }).webkit = {
      messageHandlers: { chappyGlass: { postMessage: (m: unknown) => posted.push(m) } },
    };
    document.documentElement.setAttribute("data-native-glass", "");
    document.body.innerHTML = `<button data-glass-surface style="color: rgb(255, 255, 255)">Close</button>`;
    const button = document.querySelector("button")!;
    place(button, rect(0, 0, 44, 44));
    textAt(rect(4, 12, 36, 18));
    const click = vi.fn();
    button.addEventListener("click", click);

    let frame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frame = callback;
      return 1;
    });
    const stop = startNativeGlass();
    frame?.(0);

    const message = posted[0] as {
      surfaces: { parts: { kind: string; press?: number }[] }[];
    };
    const press = message.surfaces[0]!.parts.find((p) => p.kind === "press")!;
    expect(window.chappyGlass?.press(press.press!)).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);

    stop();
    expect(window.chappyGlass).toBeUndefined();
    expect(posted.at(-1)).toEqual({
      surfaces: [],
      viewport: { width: 0, height: 0 },
    });
    delete (window as unknown as { webkit?: unknown }).webkit;
  });
});

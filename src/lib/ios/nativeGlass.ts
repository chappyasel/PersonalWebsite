// The iOS app draws the site's glass controls in its own Liquid Glass.
//
// Glass has to sit above what it frosts, and the room is one web view, so the
// app can't slide real glass under a web button: it draws the whole control
// itself, glass, text and icons, above the page. An app build that does this
// sets `data-native-glass` on <html> before the page's scripts run. Each
// element the site draws in CSS glass carries `data-glass-surface`; while the
// app's flag is set, globals.css hides those elements (they keep their layout,
// so they can still be measured) and this module reads them every frame and
// posts what it finds on `chappyGlass`: where each surface is, its corner
// radius and opacity, and the text, icons, rules and tap targets inside it, in
// the styles the page computed. A tap in the app calls
// `window.chappyGlass.press(n)`, which clicks the element the site drew.
//
// The website, and an app build without the flag, keep the CSS glass. The
// app's side is `ios/Chappy/NativeGlass.swift`.

/** Set by the app's user script at document start. */
export const NATIVE_GLASS_ATTRIBUTE = "data-native-glass";
/** On each element the site draws as glass. A value is a key: every surface
 * with the same key is one piece of glass in the app, which morphs from one
 * to the next as the page swaps them (a photo's caption for the next one's),
 * with their text crossfading inside it. */
export const GLASS_SURFACE_ATTRIBUTE = "data-glass-surface";
/** On a Phosphor icon inside a surface: its name, which the app draws from
 * its own copy of the icon in the bold weight (`pnpm generate:ios-icons`). */
export const GLASS_ICON_ATTRIBUTE = "data-glass-icon";

export type GlassRect = { x: number; y: number; w: number; h: number };
export type GlassColor = [r: number, g: number, b: number, a: number];

export type GlassPart =
  | (GlassRect & {
      kind: "text";
      text: string;
      /** The computed font-family list, first choice first. */
      font: string[];
      size: number;
      weight: number;
      color: GlassColor;
      align: "left" | "center" | "right";
      /** Line height in px, or null for the font's own. */
      lineHeight: number | null;
      letterSpacing: number;
      wraps: boolean;
    })
  | (GlassRect & { kind: "icon"; name: string; color: GlassColor })
  | (GlassRect & { kind: "fill"; color: GlassColor; radius: number })
  | (GlassRect & {
      kind: "press";
      press: number;
      label: string;
    });

export type GlassSurface = GlassRect & {
  id: number;
  radius: number;
  opacity: number;
  /** Takes touches; otherwise they pass through to the page. */
  interactive: boolean;
  /** The text is light, so the glass behind it is the dark kind. */
  dark: boolean;
  /** Height of the scrolled content when it is taller than the surface. */
  contentHeight: number | null;
  /** A keyed surface: the app animates its glass to a new size rather than
   * snapping to it. */
  morphs: boolean;
  parts: GlassPart[];
};

export type GlassMessage = {
  surfaces: GlassSurface[];
  viewport: { width: number; height: number };
};

export function hasNativeGlass(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute(NATIVE_GLASS_ATTRIBUTE)
  );
}

const PRESSABLE = "a[href], button";

function parseColor(value: string, opacity: number): GlassColor | null {
  const match = /rgba?\(([^)]+)\)/.exec(value);
  if (!match?.[1]) return null;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  const [r = 0, g = 0, b = 0, a = 1] = parts;
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return [r, g, b, round(a * opacity, 1000)];
}

function round(value: number, scale = 10) {
  return Math.round(value * scale) / scale;
}

function rectWithin(rect: DOMRect, origin: DOMRect, scrollTop: number) {
  return {
    x: round(rect.left - origin.left),
    y: round(rect.top - origin.top + scrollTop),
    w: round(rect.width),
    h: round(rect.height),
  };
}

function opacityOf(style: CSSStyleDeclaration) {
  const value = Number.parseFloat(style.opacity);
  return Number.isFinite(value) ? value : 1;
}

/** Opacity from `element` up to the document, as the eye sees it. */
function chainOpacity(element: Element | null) {
  let opacity = 1;
  for (let node = element; node; node = node.parentElement) {
    opacity *= opacityOf(getComputedStyle(node));
    if (opacity <= 0) return 0;
  }
  return opacity;
}

function fontFamilies(value: string) {
  return value
    .split(",")
    .map((name) => name.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

function textAlign(value: string): "left" | "center" | "right" {
  if (value === "center") return "center";
  if (value === "right" || value === "end") return "right";
  return "left";
}

function luminance([r, g, b]: GlassColor) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

type Reader = {
  /** Elements a press part can click, by the number the app sends back. */
  targets: Map<number, HTMLElement>;
  ids: WeakMap<Element, number>;
  keys: Map<string, number>;
  next: number;
};

function idFor(reader: Reader, element: Element) {
  let id = reader.ids.get(element);
  if (id === undefined) {
    id = reader.next++;
    reader.ids.set(element, id);
  }
  return id;
}

function readParts(
  reader: Reader,
  surface: HTMLElement,
  origin: DOMRect,
  scrollTop: number,
) {
  const parts: GlassPart[] = [];
  const surfaceInert = Boolean(surface.closest("[inert]"));

  const visit = (element: Element, opacity: number) => {
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        // React writes `{index} / {total}` as three text nodes; a run of
        // them is one piece of text, drawn as one label.
        if (child.previousSibling?.nodeType === Node.TEXT_NODE) continue;
        let last: ChildNode = child;
        while (last.nextSibling?.nodeType === Node.TEXT_NODE)
          last = last.nextSibling;
        const range = document.createRange();
        range.setStartBefore(child);
        range.setEndAfter(last);
        const text = range.toString().replace(/\s+/g, " ").trim();
        if (!text) continue;
        const rect = range.getBoundingClientRect();
        if (rect.width < 0.5 || rect.height < 0.5) continue;
        const style = getComputedStyle(element);
        const color = parseColor(style.color, opacity);
        if (!color || color[3] <= 0.01) continue;
        const lineHeight = Number.parseFloat(style.lineHeight);
        parts.push({
          kind: "text",
          ...rectWithin(rect, origin, scrollTop),
          text,
          font: fontFamilies(style.fontFamily),
          size: Number.parseFloat(style.fontSize) || 16,
          weight: Number.parseInt(style.fontWeight, 10) || 400,
          color,
          align: textAlign(style.textAlign),
          lineHeight: Number.isFinite(lineHeight) ? lineHeight : null,
          letterSpacing: Number.parseFloat(style.letterSpacing) || 0,
          wraps: style.whiteSpace !== "nowrap" && style.whiteSpace !== "pre",
        });
        continue;
      }
      if (!(child instanceof Element)) continue;
      // A surface inside a surface is drawn as its own glass, above this one.
      if (child.hasAttribute(GLASS_SURFACE_ATTRIBUTE)) continue;
      const style = getComputedStyle(child);
      if (style.display === "none") continue;
      const childOpacity = opacity * opacityOf(style);
      if (childOpacity <= 0.01) continue;
      const rect = child.getBoundingClientRect();

      if (child instanceof SVGElement) {
        const name = child.getAttribute(GLASS_ICON_ATTRIBUTE);
        const color = parseColor(style.color, childOpacity);
        if (name && color && rect.width > 0)
          parts.push({
            kind: "icon",
            ...rectWithin(rect, origin, scrollTop),
            name,
            color,
          });
        continue;
      }

      const fill = parseColor(style.backgroundColor, childOpacity);
      if (fill && fill[3] > 0.02 && rect.width > 0 && rect.height > 0)
        parts.push({
          kind: "fill",
          ...rectWithin(rect, origin, scrollTop),
          color: fill,
          radius: Number.parseFloat(style.borderTopLeftRadius) || 0,
        });
      // Dividers inside a surface, such as the pager's count between its
      // arrows: drawn as hairline fills at the bordered edges.
      for (const side of ["Left", "Right", "Top", "Bottom"] as const) {
        const width = Number.parseFloat(style[`border${side}Width`]) || 0;
        if (width <= 0 || style[`border${side}Style`] === "none") continue;
        const color = parseColor(style[`border${side}Color`], childOpacity);
        if (!color || color[3] <= 0.02) continue;
        const r = rectWithin(rect, origin, scrollTop);
        parts.push({
          kind: "fill",
          x: side === "Right" ? r.x + r.w - width : r.x,
          y: side === "Bottom" ? r.y + r.h - width : r.y,
          w: side === "Left" || side === "Right" ? width : r.w,
          h: side === "Top" || side === "Bottom" ? width : r.h,
          color,
          radius: 0,
        });
      }

      if (child instanceof HTMLElement && child.matches(PRESSABLE))
        addPress(child, rect);
      visit(child, childOpacity);
    }
  };

  const addPress = (element: HTMLElement, rect: DOMRect) => {
    if (
      surfaceInert ||
      element.matches(":disabled, [aria-disabled=true]") ||
      getComputedStyle(element).pointerEvents === "none"
    )
      return;
    const press = idFor(reader, element);
    reader.targets.set(press, element);
    parts.push({
      kind: "press",
      ...rectWithin(rect, origin, scrollTop),
      press,
      label:
        element.getAttribute("aria-label") ??
        (element.textContent ?? "").replace(/\s+/g, " ").trim(),
    });
  };

  if (surface.matches(PRESSABLE)) addPress(surface, origin);
  visit(surface, 1);
  return parts;
}

function readSurface(reader: Reader, surface: HTMLElement): GlassSurface | null {
  const rect = surface.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const opacity = chainOpacity(surface);
  if (opacity <= 0.01) return null;
  const style = getComputedStyle(surface);
  const scrolls =
    /(auto|scroll)/.test(style.overflowY) &&
    surface.scrollHeight > surface.clientHeight + 1;
  const parts = readParts(reader, surface, rect, scrolls ? surface.scrollTop : 0);
  // As on the page: a surface that takes pointer events keeps taps off the
  // room behind it, whether or not they land on a link.
  const interactive =
    style.pointerEvents !== "none" && !surface.closest("[inert]");
  const ink =
    parts.find((part) => part.kind === "text")?.color ??
    parseColor(style.color, 1) ??
    ([255, 255, 255, 1] satisfies GlassColor);
  return {
    id: idFor(reader, surface),
    x: round(rect.left),
    y: round(rect.top),
    w: round(rect.width),
    h: round(rect.height),
    radius: round(
      Math.min(
        Number.parseFloat(style.borderTopLeftRadius) || 0,
        rect.width / 2,
        rect.height / 2,
      ),
    ),
    opacity: round(opacity, 100),
    interactive,
    dark: luminance(ink) > 0.6,
    contentHeight: scrolls ? round(surface.scrollHeight) : null,
    morphs: false,
    parts,
  };
}

/** Every glass surface on the page as the app should draw it now. */
export function readGlass(reader: Reader): GlassMessage {
  reader.targets.clear();
  const surfaces: GlassSurface[] = [];
  const keyed = new Map<string, GlassSurface[]>();
  for (const element of Array.from(
    document.querySelectorAll<HTMLElement>(`[${GLASS_SURFACE_ATTRIBUTE}]`),
  )) {
    const surface = readSurface(reader, element);
    if (!surface) continue;
    const key = element.getAttribute(GLASS_SURFACE_ATTRIBUTE);
    if (!key) {
      surfaces.push(surface);
      continue;
    }
    const group = keyed.get(key);
    if (group) {
      group.push(surface);
      continue;
    }
    keyed.set(key, [surface]);
    // Holds the group's place in paint order; filled in below.
    surfaces.push(surface);
  }
  for (const [key, group] of keyed) {
    const merged = mergeSurfaces(group, keyId(reader, key));
    surfaces[surfaces.indexOf(group[0]!)] = merged;
  }
  return {
    surfaces,
    viewport: { width: window.innerWidth, height: window.innerHeight },
  };
}

function keyId(reader: Reader, key: string) {
  let id = reader.keys.get(key);
  if (id === undefined) {
    id = reader.next++;
    reader.keys.set(key, id);
  }
  return id;
}

/** Surfaces that share a key, as one: the glass takes the most opaque one's
 * place and shape, and every member's text stays where the page draws it, at
 * its own share of the opacity, so an outgoing caption fades out over the
 * glass as the incoming one fades in. */
export function mergeSurfaces(
  group: GlassSurface[],
  id: number,
): GlassSurface {
  const lead = group.reduce((best, surface) =>
    surface.opacity >= best.opacity ? surface : best,
  );
  const parts = group.flatMap((member) => {
    const share = lead.opacity > 0 ? member.opacity / lead.opacity : 0;
    const dx = member.x - lead.x;
    const dy = member.y - lead.y;
    return member.parts
      .filter((part) => member === lead || part.kind !== "press")
      .map((part): GlassPart => {
        const moved = { ...part, x: round(part.x + dx), y: round(part.y + dy) };
        if (moved.kind === "press") return moved;
        const [r, g, b, a] = moved.color;
        return { ...moved, color: [r, g, b, round(a * share, 1000)] };
      });
  });
  return { ...lead, id, morphs: true, parts };
}

export function createGlassReader(): Reader {
  return { targets: new Map(), ids: new WeakMap(), keys: new Map(), next: 1 };
}

type Handler = { postMessage(message: unknown): void };

function handler(): Handler | undefined {
  return (
    window as Window & {
      webkit?: { messageHandlers?: { chappyGlass?: Handler } };
    }
  ).webkit?.messageHandlers?.chappyGlass;
}

declare global {
  interface Window {
    chappyGlass?: { press(id: number): boolean };
  }
}

/** Starts mirroring the page's glass to the app. Does nothing outside an app
 * build that draws native glass. Returns a stop function. */
export function startNativeGlass(): () => void {
  if (!hasNativeGlass() || !handler()) return () => undefined;
  const reader = createGlassReader();
  let frame: number | null = null;
  let last = "";

  window.chappyGlass = {
    press(id) {
      const target = reader.targets.get(id);
      if (!target?.isConnected) return false;
      target.click();
      return true;
    },
  };

  const post = (message: GlassMessage) => {
    const json = JSON.stringify(message);
    if (json === last) return;
    last = json;
    try {
      handler()?.postMessage(message);
    } catch {
      // The app went away.
    }
  };

  // Each frame while a surface is on the page, since surfaces move with the
  // room (labels follow their props) and fade on their own clocks.
  const tick = () => {
    frame = null;
    const message = readGlass(reader);
    post(message);
    if (document.querySelector(`[${GLASS_SURFACE_ATTRIBUTE}]`)) schedule();
  };
  const schedule = () => {
    frame ??= requestAnimationFrame(tick);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [GLASS_SURFACE_ATTRIBUTE],
  });
  schedule();

  return () => {
    observer.disconnect();
    if (frame !== null) cancelAnimationFrame(frame);
    delete window.chappyGlass;
    post({ surfaces: [], viewport: { width: 0, height: 0 } });
  };
}

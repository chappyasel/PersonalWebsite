function decodeDetail(node: SVGImageElement) {
  const image = new Image();
  image.src =
    node.getAttribute("href") ?? node.getAttribute("xlink:href") ?? "";
  return image.decode();
}

async function decodeDetails(svg: Element) {
  await Promise.all([...svg.querySelectorAll("image")].map(decodeDetail));
}

/** Settle as soon as `signal` aborts. A decode cannot be cancelled, so without
 * this a stalled picture holds its caller past the deadline. */
function before<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () =>
      reject(new DOMException("Entrance cancelled", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Read the unanimated drawing once. Overlapping vertical bounds form a row,
 * so a tall photo cannot jump ahead of the shorter object to its left.
 * Sort the animation targets only; SVG paint order must stay unchanged. */
function orderEntranceItems(items: SVGGElement[]) {
  const measured = items.map((item) => ({
    item,
    box: item.getBoundingClientRect(),
  }));
  const rows: { bottom: number; items: typeof measured }[] = [];
  for (const entry of measured.sort((a, b) => a.box.top - b.box.top)) {
    const row = rows.at(-1);
    if (row && entry.box.top <= row.bottom) {
      row.items.push(entry);
      row.bottom = Math.max(row.bottom, entry.box.bottom);
    } else rows.push({ bottom: entry.box.bottom, items: [entry] });
  }
  return rows.flatMap((row) =>
    row.items
      .sort((a, b) => a.box.left - b.box.left || a.box.top - b.box.top)
      .map(({ item }) => item),
  );
}

function aboutItems(about: SVGSVGElement) {
  return orderEntranceItems([
    ...about.querySelectorAll<SVGGElement>(
      ".stacks-boot-landmarks .stacks-boot-item-motion, .stacks-boot-floor-props .stacks-boot-item-motion",
    ),
  ]);
}

export type EntranceArtwork = {
  items: SVGGElement[];
  shadowsOf: (item: Element) => Element[];
  /** The tufts over the posts' feet. The bare shelf is drawn without them. */
  grass: Element[];
  dispose: () => void;
};

/** What can still assemble when the drawing is late. About is already inline,
 * so its props arrive on time and each picture fades in when it decodes. Every
 * other shelf is one image, which fades in over the bare shelf by itself. */
export function lateEntranceArtwork(
  stage: HTMLElement,
  fadeMs: number,
): EntranceArtwork {
  const about = stage.querySelector<SVGSVGElement>("svg.stacks-boot-scene");
  const pictures = [...(about?.querySelectorAll("image") ?? [])];
  for (const picture of pictures) {
    picture.style.opacity = "0";
    void decodeDetail(picture)
      .catch(() => undefined)
      .then(() => {
        picture.style.removeProperty("opacity");
        // Not one of the entrance's own animations: a picture can arrive after
        // the entrance has finished and cancelled those.
        picture.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: fadeMs,
          easing: "ease-out",
        });
      });
  }
  return {
    items: about ? aboutItems(about) : [],
    shadowsOf: () => [],
    grass: [],
    dispose: () => undefined,
  };
}

/** Borrow the approved drawing for assembly; its settled image stays the
 * registration target. No second set of prop positions or silhouettes. */
export async function prepareEntranceArtwork(
  stage: HTMLElement,
  signal: AbortSignal,
): Promise<EntranceArtwork> {
  const about = stage.querySelector<SVGSVGElement>("svg.stacks-boot-scene");
  if (about) {
    await before(decodeDetails(about), signal);
    signal.throwIfAborted();
    // About draws each contact shadow inside the prop it belongs to.
    return {
      items: aboutItems(about),
      shadowsOf: () => [],
      grass: [],
      dispose: () => undefined,
    };
  }
  const image = stage.querySelector<HTMLImageElement>(
    "img[data-illustration-image]",
  );
  if (!image) throw new Error("No selected entrance artwork");
  await before(image.decode(), signal);
  signal.throwIfAborted();
  const response = await before(
    fetch(image.currentSrc || image.src, { signal, cache: "force-cache" }),
    signal,
  );
  if (!response.ok) throw new Error("Entrance artwork did not load");
  const parsed = new DOMParser().parseFromString(
    await response.text(),
    "image/svg+xml",
  );
  signal.throwIfAborted();
  const svg = parsed.documentElement;
  // Same-origin generated assets reject active content at build time. A
  // failed HTML response must not become an inline scene.
  if (
    svg.localName !== "svg" ||
    svg.querySelector("parsererror, script, foreignObject") ||
    !svg.querySelector(':scope > g[data-part="shelf"]')
  )
    throw new Error("Invalid entrance artwork");
  // An SVG image and inline SVG are different resource trees. Decode the
  // latter's embedded covers/photos before their reveal clocks start.
  await before(decodeDetails(svg), signal);
  signal.throwIfAborted();
  const overlay = document.createElement("div");
  overlay.className = "room-entrance-artwork";
  overlay.setAttribute("aria-hidden", "true");
  overlay.append(document.importNode(svg, true));
  const items = [
    ...overlay.querySelectorAll<SVGGElement>(
      "svg > g[data-part]:not([data-part='shelf'])",
    ),
  ];
  items.forEach((item) => item.classList.add("room-entrance-item"));
  // The planks clip these shadows, so they are drawn with the shelf. Each one
  // still has to arrive with its prop, not wait on the bare wood.
  const shadows = [...overlay.querySelectorAll("[data-contact]")];
  stage.append(overlay);
  stage.dataset.entranceArtwork = "";
  return {
    items: orderEntranceItems(items),
    shadowsOf: (item: Element) =>
      shadows.filter(
        (shadow) =>
          shadow.getAttribute("data-contact") ===
          item.getAttribute("data-part"),
      ),
    grass: [...overlay.querySelectorAll("[data-foot-grass]")],
    dispose: () => {
      overlay.remove();
      delete stage.dataset.entranceArtwork;
    },
  };
}

export function waitForEntranceStage(root: HTMLElement, signal: AbortSignal) {
  return new Promise<HTMLElement>((resolve, reject) => {
    let frame = 0;
    const abort = () => {
      cancelAnimationFrame(frame);
      reject(new DOMException("Entrance cancelled", "AbortError"));
    };
    const inspect = () => {
      const stage = root.querySelector<HTMLElement>(
        "[data-illustration-positioned] [data-illustration-selected] .room-illustration-stage",
      );
      if (stage) {
        signal.removeEventListener("abort", abort);
        resolve(stage);
      } else frame = requestAnimationFrame(inspect);
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else inspect();
  });
}

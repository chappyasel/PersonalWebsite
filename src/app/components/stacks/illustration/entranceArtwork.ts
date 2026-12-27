async function decodeDetails(svg: Element) {
  await Promise.all(
    [...svg.querySelectorAll("image")].map((node) => {
      const image = new Image();
      image.src =
        node.getAttribute("href") ?? node.getAttribute("xlink:href") ?? "";
      return image.decode();
    }),
  );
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

/** Borrow the approved drawing for assembly; its settled image stays the
 * registration target. No second set of prop positions or silhouettes. */
export async function prepareEntranceArtwork(
  stage: HTMLElement,
  signal: AbortSignal,
) {
  const about = stage.querySelector<SVGSVGElement>("svg.stacks-boot-scene");
  if (about) {
    await decodeDetails(about);
    signal.throwIfAborted();
    const items = [
      ...about.querySelectorAll<SVGGElement>(
        ".stacks-boot-landmarks .stacks-boot-item-motion, .stacks-boot-floor-props .stacks-boot-item-motion",
      ),
    ];
    // About draws each contact shadow inside the prop it belongs to.
    return {
      items: orderEntranceItems(items),
      shadowsOf: (): Element[] => [],
      dispose: () => undefined,
    };
  }
  const image = stage.querySelector<HTMLImageElement>(
    "img[data-illustration-image]",
  );
  if (!image) throw new Error("No selected entrance artwork");
  await image.decode();
  signal.throwIfAborted();
  const response = await fetch(image.currentSrc || image.src, {
    signal,
    cache: "force-cache",
  });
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
  await decodeDetails(svg);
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

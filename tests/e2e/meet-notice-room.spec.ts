import { type Page, devices, expect, test } from "@playwright/test";

/**
 * The phone's booking card makes room for "Google hasn't confirmed" as it
 * shows: in every frame the notice's visible part ends over the Book button.
 * It once drew under the button for a second, then the card jumped taller.
 * Needs a server with open time, such as DAYBREAK_BOOKING_URL=fixture. The
 * booking itself is answered here and never reaches the server.
 */
test.use({
  ...devices["iPhone 15"],
  defaultBrowserType: undefined,
  viewport: { width: 393, height: 852 },
});

type Frame = {
  at: number;
  /** How far the notice's shown part reaches past the button's top. */
  under: number;
};

async function drag(page: Page, from: number, to: number) {
  const touch = await page.context().newCDPSession(page);
  const at = (y: number) => [{ x: 190, y }];
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: at(from),
  });
  const step = from > to ? -25 : 25;
  for (let y = from; step < 0 ? y > to : y < to; y += step) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(y),
    });
    await page.waitForTimeout(12);
  }
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function framesOfNotice(page: Page) {
  await page.evaluate(() => {
    const frames: Frame[] = [];
    (window as unknown as { frames: Frame[] }).frames = frames;
    type Frame = { at: number; under: number };
    let first = 0;
    // Just after each frame is painted, so it reads what was on screen: the
    // card is measured and sized after animation callbacks run.
    const painted = new MessageChannel();
    const next = () =>
      requestAnimationFrame(() => painted.port2.postMessage(null));
    painted.port1.onmessage = () => {
      const now = performance.now();
      const notice = document.querySelector<HTMLElement>(
        "[role=dialog] [role=alert]",
      );
      const card = document.querySelector<HTMLElement>("[role=dialog]");
      const button = card?.querySelector<HTMLElement>("[data-book]");
      if (notice && card && button) {
        first ||= now;
        // What a parent still opening shows of it: Opens clips 6 px past
        // its edge.
        let shown = notice.getBoundingClientRect().bottom;
        for (
          let el = notice.parentElement;
          el && el !== card;
          el = el.parentElement
        )
          if (getComputedStyle(el).clipPath !== "none")
            shown = Math.min(shown, el.getBoundingClientRect().bottom + 6);
        frames.push({
          at: now - first,
          under: shown - button.getBoundingClientRect().top,
        });
      }
      next();
    };
    next();
  });
}

const UNCONFIRMED = {
  ok: false,
  code: "pending",
  message:
    "Google hasn't confirmed this time yet. Check again, or watch for the invite by email.",
};

/** One call's answer as tRPC's batch stream sends it, a line for each layer. */
const streamed = [
  { "0": [[0], [null, 0, 0]] },
  [0, 0, [[{ result: 0 }], ["result", 0, 1]]],
  [1, 0, [[{ data: 0 }], ["data", 0, 2]]],
  [2, 0, [[UNCONFIRMED]]],
]
  .map((json) => `${JSON.stringify({ json })}\n`)
  .join("");

async function book(page: Page, before: (page: Page) => Promise<void>) {
  // No booking gets through: this answers it, whatever the server is.
  await page.route(/\/api\/trpc\/[^?]*booking\.book/, (route) =>
    route.fulfill({ contentType: "application/json", body: streamed }),
  );
  await page.goto("/meet", { waitUntil: "networkidle" });
  const card = page.getByRole("dialog", { name: "Your booking" });
  await expect(card).toHaveAttribute("data-state", "peek", {
    timeout: 15_000,
  });
  await page.waitForTimeout(3000);
  await before(page);
  await expect(card).toHaveAttribute("data-state", "full");
  await page.locator("#meet-name").fill("Ana Lima");
  await page.locator("#meet-email").fill("ana@example.com");
  await page.locator("#meet-about").fill("Lunch");
  await page.waitForTimeout(900);
  await framesOfNotice(page);
  await card.locator("[data-book]").tap();
  await expect(card.getByRole("button", { name: "Check again" })).toBeVisible({
    timeout: 45_000,
  });
  await page.waitForTimeout(1500);
  const frames = await page.evaluate(
    () => (window as unknown as { frames: Frame[] }).frames,
  );
  if (process.env.SHOW_FRAMES)
    console.log(
      frames
        .slice(0, 60)
        .map((f) => `${f.at.toFixed(0)}:${f.under.toFixed(1)}`)
        .join("  "),
    );
  // Few on a busy computer, and it ends with the whole notice in view.
  expect(frames.length).toBeGreaterThan(2);
  expect(frames.at(-1)!.under).toBeLessThan(0);
  return frames;
}

const open = (page: Page) =>
  page.getByRole("button", { name: "Show the whole booking" }).tap();
const opened = {
  tapped: open,
  dragged: (page: Page) => drag(page, 770, 260),
  // Down to the bar and up again, by the handle.
  "dragged there and back": async (page: Page) => {
    await open(page);
    await page.waitForTimeout(900);
    const top = await page
      .getByRole("dialog")
      .evaluate((el) => el.getBoundingClientRect().top);
    await drag(page, top + 12, 800);
    await page.waitForTimeout(900);
    await expect(page.getByRole("dialog")).toHaveAttribute(
      "data-state",
      "peek",
    );
    await drag(page, 770, 260);
  },
};

// A busy computer takes more than the 30 s a test gets.
test.setTimeout(120_000);

for (const [how, before] of Object.entries(opened))
  test(`the notice never sits under the Book button, the card ${how}`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      how !== "tapped" && browserName !== "chromium",
      "Only Chromium takes a finger's drag from a test",
    );
    const frames = await book(page, before);
    expect(Math.max(...frames.map((f) => f.under))).toBeLessThanOrEqual(1);
  });

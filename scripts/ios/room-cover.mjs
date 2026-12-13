// Renders the room as the iOS app shows it on an iPhone 18 Pro (402 by 874
// points at 3x) and writes the app's first-launch cover, one picture per
// appearance, into ios/Chappy/Assets.xcassets/RoomCover.imageset. The app
// shows it over Home until the room goes live, but only until it has saved a
// frame of its own (`RoomSnapshot` in ios/Chappy/SiteBrowser.swift), so it
// matters on the first launch after install.
//
//   pnpm ios:room-cover [--origin URL] [--settle-ms N]
//
// Rerun it when the About shelf or the sky changes enough that the first
// launch's crossfade from the picture to the live room shows a jump. Uses the
// system Google Chrome with Metal, as the social headers do; headless Chrome
// stands in for WebKit, so the grass and lighting are close, not identical.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const origin = option("origin", "https://www.chappyasel.com");
const settleMs = Number(option("settle-ms", 6000));
const outDir = resolve(
  here,
  "../../ios/Chappy/Assets.xcassets/RoomCover.imageset",
);

// WKWebView's user agent with the app's `applicationNameForUserAgent`, which
// makes the site skip its drawing handoff (src/app/components/stacks/boot/nativeShell.ts).
const userAgent =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ChappyApp/1";

// What the app injects at document start on Home (HomeCard.script and
// NativeGlass.script), and a stand-in for every script message handler. The
// room's `live` message lands in window.__chappyBoot.
const appShell = () => {
  const mark = () => {
    const root = document.documentElement;
    root.setAttribute("data-native-card", "");
    root.setAttribute("data-native-glass", "");
    // The floating tab bar's safe area plus 8pt, as SiteBrowser sets it.
    root.style.setProperty("--app-bottom-inset", "91px");
  };
  if (document.documentElement) mark();
  else document.addEventListener("readystatechange", mark, { once: true });
  const handler = (name) => ({
    postMessage(message) {
      if (
        name === "chappyRoom" &&
        message &&
        typeof message.boot === "string"
      ) {
        window.__chappyBoot = message.boot;
      }
    },
  });
  const handlers = new Proxy({}, { get: (_, name) => handler(String(name)) });
  Object.defineProperty(window, "webkit", {
    value: { messageHandlers: handlers },
  });
};

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  channel: "chrome",
  args: [
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--enable-gpu",
    "--use-angle=metal",
  ],
});

const files = {};
try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 402, height: 874 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent,
      colorScheme: theme,
      reducedMotion: "no-preference",
    });
    await context.route(/posthog|i\.ph\.|\/ingest\//, (route) => route.abort());
    const page = await context.newPage();
    // The status bar and the floating tab bar, as the web view sees them on
    // an iPhone 18 Pro: the title and controls sit below the Dynamic Island.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: 62, bottom: 83 },
    });
    await page.addInitScript(appShell);
    const started = Date.now();
    await page.goto(`${origin}/`, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await page.waitForFunction(
      () =>
        window.__chappyBoot === "live" || window.__chappyBoot === "fallback",
      null,
      {
        timeout: 180000,
        polling: 250,
      },
    );
    const boot = await page.evaluate(() => window.__chappyBoot);
    if (boot !== "live")
      throw new Error(`${theme}: the room fell back instead of going live`);
    console.log(
      `${theme}: live after ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
    await page.waitForTimeout(settleMs);
    const name = `room-cover-${theme}.jpg`;
    await page.screenshot({
      path: join(outDir, name),
      type: "jpeg",
      quality: 82,
    });
    files[theme] = name;
    await context.close();
  }
} finally {
  await browser.close();
}

writeFileSync(
  join(outDir, "Contents.json"),
  `${JSON.stringify(
    {
      images: [
        { filename: files.light, idiom: "universal" },
        {
          appearances: [{ appearance: "luminosity", value: "dark" }],
          filename: files.dark,
          idiom: "universal",
        },
      ],
      info: { author: "xcode", version: 1 },
    },
    null,
    2,
  )}\n`,
);
console.log(`Wrote ${outDir}`);

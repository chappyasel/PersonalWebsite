// Writes the iOS app's first-launch cover, one picture per appearance, into
// ios/Chappy/Assets.xcassets/RoomCover.imageset. The app shows it over Home
// until the room goes live, but only until it has saved a frame of its own
// (`RoomSnapshot` in ios/Chappy/SiteBrowser.swift), so it matters on the
// first launch after install.
//
//   pnpm ios:room-cover [--device <udid or name>]
//   pnpm ios:room-cover --render [--origin URL] [--settle-ms N]
//
// By default it copies the frames the app itself saved on a phone in reach of
// devicectl (USB or the same Wi-Fi), so the picture matches the live room
// exactly. The app saves one per appearance, 20 s after the room goes live
// with the phone in that appearance. A theme the phone has no good frame for
// keeps the picture already in the repo.
//
// `--render` draws it in headless Chrome instead (system Chrome with Metal,
// at 402 by 874 points, 3x). It tells the page where the app's resting card
// is, as the app does, so the room is framed above it.
//
// Rerun it when the About shelf or the sky changes enough that the first
// launch's crossfade from the picture to the live room shows a jump.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const outDir = resolve(
  here,
  "../../ios/Chappy/Assets.xcassets/RoomCover.imageset",
);
const themes = ["light", "dark"];
const fileFor = (theme) => `room-cover-${theme}.jpg`;
mkdirSync(outDir, { recursive: true });
// The same pictures out of focus: the launch screen, and the cover's first
// frame, which sharpens (`sharpenFromLaunch`).
const softDir = join(outDir, "../LaunchRoom.imageset");
const softFor = (theme) => `launch-room-${theme}.jpg`;
mkdirSync(softDir, { recursive: true });

if (args.includes("--render")) await render();
else fromPhone();
await soften();

const contents = (nameFor) =>
  `${JSON.stringify(
    {
      images: [
        { filename: nameFor("light"), idiom: "universal" },
        {
          appearances: [{ appearance: "luminosity", value: "dark" }],
          filename: nameFor("dark"),
          idiom: "universal",
        },
      ],
      info: { author: "xcode", version: 1 },
    },
    null,
    2,
  )}\n`;
writeFileSync(join(outDir, "Contents.json"), contents(fileFor));
writeFileSync(join(softDir, "Contents.json"), contents(softFor));
console.log(`Wrote ${outDir} and ${softDir}`);

function fromPhone() {
  const scratch = mkdtempSync(join(tmpdir(), "chappy-cover-"));
  const devicectl = (...rest) =>
    execFileSync("xcrun", ["devicectl", ...rest], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  const list = join(scratch, "devices.json");
  devicectl("list", "devices", "--json-output", list);
  const wanted = option("device", null);
  const phone = JSON.parse(readFileSync(list, "utf8")).result.devices.find(
    (d) =>
      d.hardwareProperties?.deviceType === "iPhone" &&
      d.connectionProperties?.pairingState === "paired" &&
      d.connectionProperties?.tunnelState !== "unavailable" &&
      (!wanted ||
        d.hardwareProperties.udid === wanted ||
        d.deviceProperties.name === wanted),
  );
  if (!phone) {
    console.error(
      "No paired iPhone is in reach of devicectl (USB or the same Wi-Fi). Use --render to draw it in Chrome instead.",
    );
    process.exit(1);
  }
  const copy = (source, destination) =>
    devicectl(
      "device",
      "copy",
      "from",
      "--device",
      phone.hardwareProperties.udid,
      "--domain-type",
      "appDataContainer",
      "--domain-identifier",
      "com.chappyasel.site",
      "--source",
      source,
      "--destination",
      destination,
    );
  // The app keys its frames by iOS appearance, but the room draws the site
  // theme. With the theme forced (Settings > Theme), the dark frame could hold
  // a light room, so import only when it follows iOS.
  const prefs = join(scratch, "prefs.plist");
  copy("Library/Preferences/com.chappyasel.site.plist", prefs);
  let siteTheme = "system";
  try {
    siteTheme = execFileSync(
      "plutil",
      ["-extract", "siteTheme", "raw", prefs],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    // No saved choice: the app follows iOS.
  }
  if (siteTheme !== "system") {
    console.error(
      `The app's theme is set to ${siteTheme}, so its saved frames may not match their names. Set Theme to System in the app's Settings, open Home in each appearance for 20 s, and run this again.`,
    );
    process.exit(1);
  }
  // Home's frames carry the build that took them (`RoomSnapshot`).
  const listing = join(scratch, "frames.json");
  let names = "";
  try {
    devicectl(
      "device",
      "info",
      "files",
      "--device",
      phone.hardwareProperties.udid,
      "--domain-type",
      "appDataContainer",
      "--domain-identifier",
      "com.chappyasel.site",
      "--subdirectory",
      "Library/Caches/room-cover",
      "--json-output",
      listing,
    );
    names = readFileSync(listing, "utf8");
  } catch (error) {
    if (!/error 7000/.test(String(error.stderr ?? ""))) throw error;
  }
  for (const theme of themes) {
    const local = join(scratch, `${theme}.jpg`);
    const saved = newestFrame(names, theme);
    if (!saved) {
      console.log(`${theme}: the phone has no saved frame; keeping the repo's`);
      continue;
    }
    try {
      copy(`Library/Caches/room-cover/${saved}`, local);
    } catch (error) {
      // CoreDeviceError 7000: no such file. Anything else is a real failure.
      if (!/error 7000/.test(String(error.stderr ?? ""))) throw error;
      console.log(`${theme}: the phone has no saved frame; keeping the repo's`);
      continue;
    }
    // A full-screen frame of the room is 300 KB or more at this size; a
    // black one (a frame WebKit had dropped) is about 50 KB.
    if (statSync(local).size < 120_000) {
      console.log(
        `${theme}: the phone's frame looks blank; keeping the repo's`,
      );
      continue;
    }
    copyFileSync(local, join(outDir, fileFor(theme)));
    console.log(`${theme}: copied the phone's frame`);
  }
}

/** The newest build's `home-b<build>-<theme>` frame named in `listing`. */
function newestFrame(listing, theme) {
  const builds = [
    ...listing.matchAll(new RegExp(`home-b(\\d+)-${theme}-402x874\\.jpg`, "g")),
  ].map((match) => Number(match[1]));
  return builds.length
    ? `home-b${Math.max(...builds)}-${theme}-402x874.jpg`
    : null;
}

async function soften() {
  const { default: sharp } = await import("sharp");
  for (const theme of themes)
    await sharp(join(outDir, fileFor(theme)))
      .resize({ width: 201 })
      .blur(5)
      .withIccProfile("srgb")
      .jpeg({ quality: 90 })
      .toFile(join(softDir, softFor(theme)));
}

async function render() {
  const { chromium } = await import("playwright");
  const origin = option("origin", "https://www.chappyasel.com");
  const settleMs = Number(option("settle-ms", 6000));
  // WKWebView's user agent with the app's `applicationNameForUserAgent`,
  // which makes the site skip its drawing handoff
  // (src/app/components/stacks/boot/nativeShell.ts).
  const userAgent =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ChappyApp/1";
  // What the app injects at document start on Home (HomeCard.script and
  // NativeGlass.script), and a stand-in for every script message handler.
  // The room's `live` message lands in window.__chappyBoot.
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

  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: "chrome" }),
    args: [
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--enable-gpu",
      "--use-angle=metal",
    ],
  });
  try {
    for (const theme of themes) {
      const context = await browser.newContext({
        viewport: { width: 402, height: 874 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent,
        colorScheme: theme,
        reducedMotion: "no-preference",
      });
      await context.route(/posthog|i\.ph\.|\/ingest\//, (route) =>
        route.abort(),
      );
      const page = await context.newPage();
      // The status bar and the floating tab bar, as the web view sees them
      // on an iPhone 18 Pro: the title sits below the Dynamic Island.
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
        { timeout: 180000, polling: 250 },
      );
      const boot = await page.evaluate(() => window.__chappyBoot);
      if (boot !== "live")
        throw new Error(`${theme}: the room fell back instead of going live`);
      console.log(
        `${theme}: live after ${((Date.now() - started) / 1000).toFixed(1)} s`,
      );
      // The app draws these itself or hides them.
      await page.addStyleTag({
        content:
          "[data-app-chrome], [data-glass-surface] { visibility: hidden !important }",
      });
      // HomeCard.sitePeek at this size, resting.
      await page.evaluate(() => window.chappyNativeCard?.frame(235, 0));
      await page.waitForTimeout(settleMs);
      await page.screenshot({
        path: join(outDir, fileFor(theme)),
        type: "jpeg",
        quality: 82,
      });
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

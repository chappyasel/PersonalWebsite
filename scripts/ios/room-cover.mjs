// Writes the iOS app's first-launch covers, one picture per screen shape
// (`RoomShape`) and appearance, into ios/Chappy/Assets.xcassets/RoomCover*.
// The app shows the one nearest its screen over Home
// until the room goes live, but only until it has saved a frame of its own
// (`RoomSnapshot` in ios/Chappy/SiteBrowser.swift), so it matters on the
// first launch after install.
//
//   pnpm ios:room-cover [--device <udid or name>]
//   pnpm ios:room-cover --simulator <udid>
//   pnpm ios:room-cover --render [--origin URL] [--settle-ms N]
//
// `--shape phone|DuoClosed|DuoOpen|DuoTall` limits any of them to one shape.
//
// By default it copies the frames the app itself saved on a phone in reach of
// devicectl (USB or the same Wi-Fi), so the picture matches the live room
// exactly. The app saves one per appearance, 20 s after the room goes live
// with the phone in that appearance. A theme the phone has no good frame for
// keeps the picture already in the repo. `--simulator` copies the same frames
// from an app in a booted simulator, which can be any iPhone; a Duo has three
// screens, and its hinge takes a UI test (DuoHomeTests).
//
// `--render` draws it in headless Chrome instead (system Chrome with Metal,
// at each shape's points, 3x). It tells the page where the app's resting card
// is, as the app does, so the room is framed above it.
//
// Rerun it when the About shelf or the sky changes enough that the first
// launch's crossfade from the picture to the live room shows a jump.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
const assets = resolve(here, "../../ios/Chappy/Assets.xcassets");
const themes = ["light", "dark"];
// `RoomShape` in SiteBrowser.swift, with each screen's safe areas for
// `--render`: a Duo closed or open wide has its tab bar on the right.
const shapes = [
  { name: "phone", suffix: "", width: 402, height: 874, top: 62, bottom: 83 },
  { name: "DuoClosed", width: 466, height: 678, right: 84, bottom: 34 },
  { name: "DuoOpen", width: 951, height: 669, right: 84, bottom: 34 },
  { name: "DuoTall", width: 669, height: 951, top: 82, bottom: 83 },
].map((shape) => ({ suffix: shape.name, ...shape }));
const only = option("shape", null);
const wantedShapes = shapes.filter(({ name }) => !only || name === only);
if (!wantedShapes.length) {
  console.error(`No shape "${only}": ${shapes.map((s) => s.name).join(", ")}`);
  process.exit(1);
}
const outDir = ({ suffix }) => join(assets, `RoomCover${suffix}.imageset`);
const fileFor = (theme) => `room-cover-${theme}.jpg`;
// The same pictures out of focus: the launch screen, and the cover's first
// frame, which sharpens (`sharpenFromLaunch`).
const softDir = ({ suffix }) => join(assets, `LaunchRoom${suffix}.imageset`);
const softFor = (theme) => `launch-room-${theme}.jpg`;
for (const shape of wantedShapes) {
  mkdirSync(outDir(shape), { recursive: true });
  mkdirSync(softDir(shape), { recursive: true });
}

if (args.includes("--render")) await render();
else if (args.includes("--simulator")) fromSimulator();
else fromPhone();
await soften();

const images = (nameFor, more = {}) => [
  { filename: nameFor("light"), idiom: "universal", ...more },
  {
    appearances: [{ appearance: "luminosity", value: "dark" }],
    filename: nameFor("dark"),
    idiom: "universal",
    ...more,
  },
];
const contents = (list) =>
  `${JSON.stringify({ images: list, info: { author: "xcode", version: 1 } }, null, 2)}\n`;
for (const shape of wantedShapes) {
  writeFileSync(
    join(outDir(shape), "Contents.json"),
    contents(images(fileFor)),
  );
  writeFileSync(
    join(softDir(shape), "Contents.json"),
    contents(images(softFor)),
  );
}
// The launch screen can only name one picture, `LaunchRoom`, so that set also
// holds an open Duo's for screens iOS calls wide.
const wideFor = (theme) => `launch-room-wide-${theme}.jpg`;
const [phone, wide] = ["phone", "DuoOpen"].map((name) =>
  shapes.find((shape) => shape.name === name),
);
for (const theme of themes)
  copyFileSync(
    join(softDir(wide), softFor(theme)),
    join(softDir(phone), wideFor(theme)),
  );
writeFileSync(
  join(softDir(phone), "Contents.json"),
  contents([
    ...images(softFor),
    ...images(wideFor, { "width-class": "regular" }),
  ]),
);
console.log(
  `Wrote ${wantedShapes.map(({ name }) => name).join(", ")} in ${assets}`,
);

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
  importFrames(names, (saved, local) =>
    copy(`Library/Caches/room-cover/${saved}`, local),
  );
}

function fromSimulator() {
  const container = execFileSync(
    "xcrun",
    [
      "simctl",
      "get_app_container",
      option("simulator", "booted"),
      "com.chappyasel.site",
      "data",
    ],
    { encoding: "utf8" },
  ).trim();
  const folder = join(container, "Library/Caches/room-cover");
  const names = existsSync(folder) ? readdirSync(folder) : [];
  importFrames(names.join("\n"), (saved, local) =>
    copyFileSync(join(folder, saved), local),
  );
}

/** Copies the app's own frame of every shape and theme `listing` names. */
function importFrames(listing, copy) {
  const scratch = mkdtempSync(join(tmpdir(), "chappy-cover-"));
  for (const shape of wantedShapes)
    for (const theme of themes) {
      const label = `${shape.name} ${theme}`;
      const local = join(scratch, `${shape.name}-${theme}.jpg`);
      const saved = newestFrame(listing, theme, shape);
      if (!saved) {
        console.log(`${label}: the app has no saved frame; keeping the repo's`);
        continue;
      }
      try {
        copy(saved, local);
      } catch (error) {
        // CoreDeviceError 7000: no such file. Anything else is a real failure.
        if (!/error 7000/.test(String(error.stderr ?? ""))) throw error;
        console.log(`${label}: the app has no saved frame; keeping the repo's`);
        continue;
      }
      // A full-screen frame of the room is 300 KB or more on every one of
      // these screens; a black one (a frame WebKit had dropped) is about 50 KB.
      if (statSync(local).size < 120_000) {
        console.log(
          `${label}: the app's frame looks blank; keeping the repo's`,
        );
        continue;
      }
      copyFileSync(local, join(outDir(shape), fileFor(theme)));
      console.log(`${label}: copied the app's frame`);
    }
}

/** The newest build's `home-b<build>-<theme>` frame named in `listing`. */
function newestFrame(listing, theme, { width, height }) {
  const size = `${width}x${height}`;
  const builds = [
    ...listing.matchAll(new RegExp(`home-b(\\d+)-${theme}-${size}\\.jpg`, "g")),
  ].map((match) => Number(match[1]));
  return builds.length
    ? `home-b${Math.max(...builds)}-${theme}-${size}.jpg`
    : null;
}

async function soften() {
  const { default: sharp } = await import("sharp");
  for (const shape of wantedShapes)
    for (const theme of themes)
      await sharp(join(outDir(shape), fileFor(theme)))
        .resize({ width: Math.round(shape.width / 2) })
        .blur(5)
        .withIccProfile("srgb")
        .jpeg({ quality: 90 })
        .toFile(join(softDir(shape), softFor(theme)));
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
  const appShell = (bottomInset) => {
    const mark = () => {
      const root = document.documentElement;
      root.setAttribute("data-native-card", "");
      root.setAttribute("data-native-glass", "");
      // The floating tab bar's safe area plus 8pt, as SiteBrowser sets it.
      root.style.setProperty("--app-bottom-inset", `${bottomInset + 8}px`);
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
    for (const shape of wantedShapes)
      for (const theme of themes) {
        const { top = 0, right = 0, bottom } = shape;
        const label = `${shape.name} ${theme}`;
        const context = await browser.newContext({
          viewport: { width: shape.width, height: shape.height },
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
        // on this screen: a phone's title sits below the Dynamic Island.
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", {
          insets: { top, right, bottom, left: 0 },
        });
        await page.addInitScript(appShell, bottom);
        const started = Date.now();
        await page.goto(`${origin}/`, {
          waitUntil: "domcontentloaded",
          timeout: 60000,
        });
        await page.waitForFunction(
          () =>
            window.__chappyBoot === "live" ||
            window.__chappyBoot === "fallback",
          null,
          { timeout: 180000, polling: 250 },
        );
        const boot = await page.evaluate(() => window.__chappyBoot);
        if (boot !== "live")
          throw new Error(`${label}: the room fell back instead of going live`);
        console.log(
          `${label}: live after ${((Date.now() - started) / 1000).toFixed(1)} s`,
        );
        // The app draws these itself or hides them.
        await page.addStyleTag({
          content:
            "[data-app-chrome], [data-glass-surface] { visibility: hidden !important }",
        });
        // HomeCard.sitePeek at this size, resting.
        const vh = shape.height - bottom - 8;
        const peek = Math.round(Math.min(280, Math.max(168, vh * 0.3)));
        await page.evaluate(
          (room) => window.chappyNativeCard?.frame(room.peek, 0, room),
          { vh, peek },
        );
        await page.waitForTimeout(settleMs);
        await page.screenshot({
          path: join(outDir(shape), fileFor(theme)),
          type: "jpeg",
          quality: 82,
        });
        await context.close();
      }
  } finally {
    await browser.close();
  }
}

// Render the room in screenshot mode and grade it into the X header and
// LinkedIn banner. See README.md in this folder.
//
//   pnpm generate:social-headers <out_dir> [--origin URL] [--theme light|dark]
//                                [--params "&screenshot-fov=24&..."] [--settle-ms N]
//
// Writes <out_dir>/room.png (the 3x render), then runs headers.py build into
// <out_dir>. Uses the system Google Chrome with Metal so WebGL renders at full
// quality.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const outArg = args[0];
if (!outArg || outArg.startsWith("--")) {
  console.error("usage: pnpm generate:social-headers <out_dir> [--origin URL] [--theme light|dark] [--params '&k=v']");
  process.exit(2);
}
const outDir = resolve(outArg);
const origin = option("origin", "https://www.chappyasel.com");
const theme = option("theme", "light");
// fov 24 is screenshot mode's floor (the telephoto look that moves the Golden
// Gate left and the sun out of frame); tilt 0 lowers the horizon; grass-patches 0
// evens out the lawn, whose dark patch otherwise reads as a hidden shelf's shadow.
const params = option("params", "&screenshot-fov=24&screenshot-dolly=6&screenshot-tilt=0&screenshot-grass-patches=0");
const settleMs = Number(option("settle-ms", 25000));

// Check for uv before spending a minute on the render.
const uvCheck = spawnSync("uv", ["--version"], { stdio: "ignore" });
if (uvCheck.error || uvCheck.status !== 0) {
  console.error("generate:social-headers needs uv on PATH to run headers.py (https://docs.astral.sh/uv/).");
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const render = join(outDir, "room.png");

const browser = await chromium.launch({
  headless: true,
  channel: "chrome",
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--enable-gpu", "--use-angle=metal"],
});
const context = await browser.newContext({
  // headers.py's crop constants assume this viewport at 3x.
  viewport: { width: 1500, height: 603 },
  deviceScaleFactor: 3,
  colorScheme: theme,
  reducedMotion: "no-preference",
});
const page = await context.newPage();
await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
await page.goto(`${origin}/?screenshot=1${params}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForSelector('html[data-world="ready"]', { state: "attached", timeout: 300000 });
// Grass, butterflies and textures keep settling after the world reports ready.
await page.waitForTimeout(settleMs);
await page.screenshot({ path: render, animations: "allow", caret: "hide" });
console.log("wrote", render);
// browser.close() can hang on an orphaned crashpad handler.
await Promise.race([browser.close(), new Promise((done) => setTimeout(done, 5000))]);

const build = spawnSync("uv", ["run", "-q", join(here, "headers.py"), "build", render, outDir], {
  stdio: "inherit",
});
if (build.error) console.error("headers.py build could not start:", build.error.message);
process.exit(build.status ?? 1);

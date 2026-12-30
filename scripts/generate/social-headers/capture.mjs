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
// How much of the room's fog to keep, 0 to 1, near the shelf and at the horizon.
// At this distance all of it turns the grass teal and washes out the shelf.
const share = (name, fallback) => {
  const text = option(name, String(fallback));
  const value = text?.trim() ? Number(text) : NaN;
  if (value >= 0 && value <= 1) return value;
  console.error(`--${name} needs a number from 0 to 1, not ${text}.`);
  process.exit(2);
};
const fog = share("fog", 0.25);
const farFog = share("far-fog", 0.4);

/** Runs in the page before its scripts: thins the fog in the shaders on their way
 * to the GPU, and counts what it changed so a shader that has moved on fails the run. */
function thinFog({ near, far }) {
  const [n, f] = [near.toFixed(3), far.toFixed(3)];
  const seen = { meadow: 0, props: 0 };
  const context = WebGL2RenderingContext.prototype;
  const { shaderSource } = context;
  context.shaderSource = function (shader, source) {
    let next = source.replace(
      "return ramp * mix(cap, 1.0, recover);",
      `return ramp * mix(cap, 1.0, recover) * mix(${f}, ${n}, smoothstep(-22.0, -8.0, wp.z));`,
    );
    if (next !== source) seen.meadow += 1;
    const props = next.replace(
      /mix\(\s*gl_FragColor\.rgb,\s*fogColor,\s*fogFactor\s*\)/g,
      `mix(gl_FragColor.rgb, fogColor, ${n} * fogFactor)`,
    );
    if (props !== next) seen.props += 1;
    document.documentElement.dataset.thinFog = `${seen.meadow} ${seen.props}`;
    return shaderSource.call(this, shader, props);
  };
}

/** The room covers its far hill with a few huge tufts and hides them in fog and
 * lens blur, so visitors' machines can draw it. This lens magnifies them into dark
 * stripes. A still has no frame rate to keep, so plant many more, much narrower,
 * and ease the blur. Each edit must match once across the site's scripts. */
const FINER = [
  ["middle tufts", /(\bmid:\s*\{\s*count:\s*)(?:2500|2\.5e3)\b/g, "$110000"],
  ["far tufts", /(\bridge:\s*\{\s*count:\s*)(?:1000|1e3)\b/g, "$122000"],
  ["middle tuft width", /(?<![\d.])0?\.32\s*\+\s*0?\.16\s*\*/g, "0.2+0.1*"],
  ["far tuft width", /(?<![\d.])1\.4\s*\+\s*0?\.7\s*\*/g, "0.32+0.16*"],
  ["lens blur", /(\bdepthOfFieldBokehScale:\s*)2(?=\s*[,}])/g, "$10.6"],
];
const finerHits = new Map(FINER.map(([name]) => [name, 0]));

async function growFiner(route) {
  const response = await route.fetch();
  let body = await response.text();
  const plants = /\bridge:\s*\{\s*count:/.test(body);
  for (const [name, pattern, value] of FINER) {
    if (name.endsWith("width") && !plants) continue;
    body = body.replace(pattern, (_, kept) => {
      finerHits.set(name, finerHits.get(name) + 1);
      return value.replace("$1", typeof kept === "string" ? kept : "");
    });
  }
  await route.fulfill({ response, body });
}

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
await page.addInitScript(thinFog, { near: fog, far: farFog });
await page.route(/\/_next\/static\/chunks\/.*\.js/, growFiner);
await page.goto(`${origin}/?screenshot=1${params}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForSelector('html[data-world="ready"]', { state: "attached", timeout: 300000 });
const thinned = await page.evaluate(() => document.documentElement.dataset.thinFog ?? "0 0");
if (thinned.split(" ").includes("0")) {
  console.error(`The fog's shaders changed (${thinned}): update thinFog.`);
  process.exit(1);
}
const missed = [...finerHits].filter(([, hits]) => hits !== 1);
if (missed.length > 0) {
  console.error(`The meadow's code changed (${missed.map(([name, hits]) => `${name}: ${hits}`).join(", ")}): update FINER.`);
  process.exit(1);
}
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

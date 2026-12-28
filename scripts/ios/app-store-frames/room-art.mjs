// Renders the 3D room behind the App Store frames, one shelf per frame and a
// wide one for the header, from the site's screenshot mode
// (`src/app/components/stacks/scene/screenshotMode.ts`).
//
// Usage: node scripts/ios/app-store-frames/room-art.mjs --out <dir> [--only <name>]
//   [--origin <url>] (default: https://www.chappyasel.com)
// The names, shelves and themes are in config.json's `art`.
//
// The sky is drawn plain: the city, the bridges and the moon pull the eye off
// the shelf at this size, so they come out of the sky's shader on its way to
// the GPU. The site itself is unchanged.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({
  options: {
    out: { type: "string" },
    only: { type: "string" },
    origin: { type: "string", default: "https://www.chappyasel.com" },
  },
});
if (!args.out) throw new Error("--out is required");
const { art } = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));
const names = Object.keys(art).filter(
  (name) => !args.only || name === args.only,
);
if (!names.length) throw new Error(`no art named ${args.only}`);
mkdirSync(args.out, { recursive: true });

/** Runs in the page before its scripts. Marks the page once the sky is plain,
 * so a shader that has moved on fails the run instead of bringing the city
 * back. */
function plainSky() {
  const edits = [
    // The moon never rises.
    [/float moonGate = [^;]+;/, "float moonGate = 0.0;"],
    // Keep the sky as it stands with its clouds and stars...
    [/vec3 skyBase = col;/, "$&\n    vec3 plainSky = col;"],
    [
      /col \+= starColor \* core \* twinkle \* brightness \* starGate;/,
      "$&\n        plainSky = col;",
    ],
    // ...and let nothing drawn over it through.
    [/gl_FragColor = vec4\(col, 1\.0\);/, "gl_FragColor = vec4(plainSky, 1.0);"],
  ];
  const context = WebGL2RenderingContext.prototype;
  const { shaderSource } = context;
  context.shaderSource = function (shader, source) {
    if (source.includes("moonGate")) {
      if (edits.every(([find]) => find.test(source))) {
        for (const [find, to] of edits) source = source.replace(find, to);
        document.documentElement.dataset.plainSky = "";
      }
    }
    return shaderSource.call(this, shader, source);
  };
}

// The room needs a real GPU; headless Chrome's software one takes minutes.
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  for (const name of names) {
    const { path, theme, viewport, wide } = art[name];
    const context = await browser.newContext({
      viewport: { width: viewport[0], height: viewport[1] },
      deviceScaleFactor: 3,
      colorScheme: theme,
      isMobile: !wide,
      hasTouch: !wide,
    });
    const page = await context.newPage();
    await page.addInitScript(
      (value) => localStorage.setItem("theme", value),
      theme,
    );
    await page.addInitScript(plainSky);
    await page.goto(args.origin + path, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('html[data-world="ready"]', {
      state: "attached",
      timeout: 90_000,
    });
    if (!(await page.locator("html[data-plain-sky]").count()))
      throw new Error("the sky's shader changed: update plainSky");
    // Late textures, the lamp's warm-up and the grass.
    await page.waitForTimeout(8000);
    await page.addStyleTag({
      content:
        "body *{visibility:hidden!important}" +
        "canvas,.stacks-world-shell:has(canvas){visibility:visible!important}",
    });
    await page.waitForTimeout(600);
    const file = join(args.out, `${name}.png`);
    await page.screenshot({ path: file });
    console.log(file);
    await context.close();
  }
} finally {
  await browser.close();
}

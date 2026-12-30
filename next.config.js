/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

await import("./src/env.js");
const { meetRedirects, meetRewrites } = await import(
  "./src/lib/booking/meetRoutes.js"
);

const ROOM_ASSET_DIRS = ["models", "images/stacks"];

/** One hash over the room's models and images in `public/`. three's loaders
 * fetch them with `?v=<this>`, which the headers below cache for a year, so a
 * deploy that leaves them alone leaves the phone's copies valid
 * (`src/app/components/stacks/scene/roomAssetVersion.ts`). */
function roomAssetVersion() {
  const hash = createHash("sha1");
  /** @param {string} dir */
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else hash.update(path).update(readFileSync(path));
    }
  };
  for (const dir of ROOM_ASSET_DIRS) walk(join("public", dir));
  return hash.digest("hex").slice(0, 10);
}
// Production only: `next dev` computes this once at startup, so an asset
// edited mid-session would keep its old, year-cached URL.
const roomAssetHash =
  process.env.NODE_ENV === "production" ? roomAssetVersion() : "";

const diagnosticBuildId = (
  process.env.VERCEL_GIT_COMMIT_SHA ??
  process.env.GITHUB_SHA ??
  "local"
).slice(0, 12);

/** @type {import("next").NextConfig} */
const config = {
  // Local subdomains redirect into the shared main app. Next's proxy adapter
  // otherwise compares against its internal localhost URL and makes that
  // cross-host Location relative, redirecting books.localhost back to itself.
  skipProxyUrlNormalize: process.env.NODE_ENV === "development",
  env: {
    NEXT_PUBLIC_STACKS_BUILD_ID: diagnosticBuildId,
    NEXT_PUBLIC_ROOM_ASSET_VERSION: roomAssetHash,
  },
  // React Three Fiber releases an unmounted Canvas on a 500 ms delay. React
  // Strict Mode's development remount reuses that canvas/root before the old
  // cleanup runs, so the cleanup force-loses the live replacement context.
  // Production is unaffected by Strict effects; opting out keeps the local
  // WebGL lifecycle equivalent to production.
  reactStrictMode: false,
  // The iOS app's debug builds can open a dev server served over the tailnet
  // (`-ChappySiteOrigin`); dev-only, so production ignores it.
  allowedDevOrigins: ["*.ts.net"],
  outputFileTracingIncludes: {
    "/weightlifting/**": ["./src/fonts/weightlifting/*.otf"],
    "/meet/**": ["./src/fonts/meet/*.otf", "./public/images/about/portrait.jpg"],
    "/api/search": ["./content/dad-search-index.json"],
    // The Log Weight card renders on request, so its fonts must be on disk.
    "/api/weight-log/week-card": ["./src/fonts/weight-log/*.otf"],
  },
  outputFileTracingExcludes: {
    "/*": [
      "./data/personality-prototype/**/*",
      "./data/personalities/**/*",
      "./**/*.xlsx",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
  async redirects() {
    return [
      // The iOS app's Settings and the MCP server's errors link the AI setup
      // page by this address. The page is for the app's users, so it lives
      // beside the app's privacy policy, outside the training log's layout
      // and its exercise-sheet interceptor.
      {
        source: "/weightlifting/ai",
        destination: "/weightliftingapp/ai",
        permanent: false,
      },
      // /meet/aic and the like moved to /aic (meetRoutes.js).
      ...meetRedirects(),
    ];
  },
  async rewrites() {
    return {
      // A shared section link (/systems?section=<id>, from the copy-link
      // button and the iOS app) gets its own preview card. Serving that card
      // from the page itself meant reading searchParams, which rendered
      // /systems, /manual, and /routine on every request. The share routes
      // are cached per id instead. beforeFiles, because the pages exist and
      // a later rewrite would never be reached. A value outside the id
      // alphabet falls through to the static page and its own card.
      beforeFiles: ["systems", "manual", "routine"].map((page) => ({
        source: `/${page}`,
        has: [
          {
            type: /** @type {const} */ ("query"),
            key: "section",
            value: "(?<section>[A-Za-z0-9_-]+)",
          },
        ],
        destination: `/${page}/share/:section`,
      })),
      afterFiles: [
        // Nothing links /favicon.ico any more, but crawlers and old bookmarks
        // still ask for it. Serve the generated tab icon; the subdomain proxy
        // exempts the path, so every host gets the same face.
        { source: "/favicon.ico", destination: "/icon" },
        // /aic, /aic/15, /personal, and the like are /meet/[slug] pages.
        ...meetRewrites(),
      ],
      fallback: [],
    };
  },
  async headers() {
    return [
      // Apple reads the universal links file as JSON; it has no extension.
      {
        source: "/.well-known/apple-app-site-association",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
      ...["/personalities/:path*", "/api/personalities/:path*"].map(
        (source) => ({
          source,
          headers: [
            { key: "Cache-Control", value: "private, no-store, max-age=0" },
            { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
            { key: "Referrer-Policy", value: "no-referrer" },
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "X-Frame-Options", value: "DENY" },
          ],
        }),
      ),
      {
        source: "/weight-log/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive",
          },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      // Only this build's hash: older hand-written `?v=` URLs (the Musings
      // paper textures) keep the default revalidating cache.
      ...(roomAssetHash ? ROOM_ASSET_DIRS : []).map((dir) => ({
        source: `/${dir}/:path*`,
        has: [{ type: "query", key: "v", value: roomAssetHash }],
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      })),
      {
        source: "/fonts/v1/:font*.woff2",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

export default config;

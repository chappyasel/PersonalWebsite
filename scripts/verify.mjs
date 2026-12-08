#!/usr/bin/env node
// The code gate. Everything here is deterministic, needs no credentials, and
// no build output, so a red result means someone broke the code.
//
// One thing is deliberately not here.
//
// Room OG card freshness lives in `pnpm verify:artifacts`. It asks whether a
// committed binary still matches the source it was captured from, which is a
// question about an artifact rather than about the code, and answering it green
// again needs a production build with database credentials. Folding it in here
// would mean the code gate could never go green on a correct branch. The pixel
// answer comes from `postbuild` after a local build
// (scripts/generate/room-og-postbuild.mjs).
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const binary = (name) => path.join(root, "node_modules", ".bin", name);

if (!existsSync(path.join(root, "node_modules"))) {
  console.error("Dependencies are missing. Run `pnpm install` first.");
  process.exit(1);
}

/**
 * `next-env.d.ts` and `.next/types` are both gitignored, and TypeScript needs
 * them to know that `import image from "public/images/..."` resolves. Without
 * them `tsc` reports eight phantom TS2307 errors and the type-aware lint rules
 * turn the same imports into `no-unsafe-assignment` errors — in a fresh
 * worktree only, which is exactly where nobody expects it. `next typegen` is
 * the supported way to write both without a full build. It loads next.config,
 * which validates env, so skip that: this generates types, it does not deploy.
 */
const STEPS = [
  {
    name: "next typegen",
    detail: "writes next-env.d.ts and .next/types (both gitignored)",
    command: binary("next"),
    args: ["typegen"],
    env: { SKIP_ENV_VALIDATION: "1" },
  },
  {
    name: "tsc",
    detail: "type check, no emit",
    command: binary("tsc"),
    args: ["--noEmit"],
  },
  {
    name: "eslint",
    detail: "src, warnings are failures",
    command: binary("eslint"),
    args: ["--max-warnings", "0", "src/**/*.{js,jsx,ts,tsx}"],
  },
  {
    name: "vitest",
    detail: "unit suite, Playwright specs excluded",
    command: binary("vitest"),
    args: ["run", "--exclude", "tests/e2e/**"],
  },
  {
    name: "artwork unit tests",
    detail: "Node test runner for deterministic image and contour checks",
    command: process.execPath,
    args: [
      "--test",
      ...readdirSync(path.join(root, "scripts/room-artwork-quality"))
        .filter((name) => name.endsWith(".test.mjs"))
        .sort()
        .map((name) => `scripts/room-artwork-quality/${name}`),
    ],
  },
  {
    name: "search index",
    detail: "generated Universal Search asset is fresh",
    command: binary("tsx"),
    args: ["scripts/generate/universal-search-index.ts", "--check"],
  },
  {
    name: "ios icons",
    detail: "the app's Phosphor icons match the site's package",
    command: process.execPath,
    args: ["scripts/generate/ios-icons.mjs", "--check"],
  },
  {
    name: "meadow",
    detail: "no reachable meadow boundary from any pose",
    command: binary("tsx"),
    args: ["scripts/stacks-meadow-check.ts"],
  },
];

/** @param {(typeof STEPS)[number]} step */
function run(step) {
  return new Promise((resolve) => {
    const child = spawn(step.command, step.args, {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, ...step.env },
    });
    child.once("error", (error) => {
      console.error(`${step.name} could not start: ${error.message}`);
      resolve(false);
    });
    child.once("exit", (code, signal) => resolve(code === 0 && !signal));
  });
}

const results = [];
for (const step of STEPS) {
  console.log(`\n── ${step.name} — ${step.detail}`);
  const passed = await run(step);
  results.push({ name: step.name, passed });
  // Everything after typegen reads what it wrote, so a failure there makes the
  // remaining results meaningless rather than merely red.
  if (!passed && step.name === "next typegen") break;
}

const width = Math.max(...results.map((result) => result.name.length));
console.log("\n── summary");
for (const result of results) {
  console.log(
    `${result.passed ? "pass" : "FAIL"}  ${result.name.padEnd(width)}`,
  );
}
for (const step of STEPS.slice(results.length)) {
  console.log(`skip  ${step.name.padEnd(width)}`);
}
console.log("\nNot covered here:");
console.log("  room OG card freshness — `pnpm verify:artifacts`");

process.exit(results.every((result) => result.passed) ? 0 : 1);

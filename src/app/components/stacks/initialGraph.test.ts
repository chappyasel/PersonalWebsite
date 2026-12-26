import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The first route load must not carry three.js or zod. The 3D room arrives
 * through `dynamic(() => import("./StacksCanvas"))`, so three should only ever
 * live in that lazy chunk. Any client component a page imports is in its
 * initial chunk group, rendered or not, and React waits for the whole group
 * before it hydrates. PR #45 put three there through a shelf-layout constant,
 * and PR #64 through a development-only prototype that `RoomHomePage`
 * imported and never rendered in production. Zod came in through constants
 * that shared a file with a schema.
 *
 * This walks the static import graph from the pages themselves and names the
 * chain when it finds one, so the failure reads as a path, not a size. A
 * server component may use zod, so only client modules count: a file marked
 * "use client", and everything it imports.
 */

const STACKS_DIR = path.dirname(new URL(import.meta.url).pathname);
const SRC_DIR = path.resolve(STACKS_DIR, "../../..");
const HOME = path.join(SRC_DIR, "app/page.tsx");
const MEET = path.join(SRC_DIR, "app/meet/page.tsx");
const LAYOUT = path.join(SRC_DIR, "app/layout.tsx");
const SHEET_SLOT = path.join(SRC_DIR, "app/@sheet/layout.tsx");
const HEAVY = /^(three|three\/.*|@react-three\/.*|zod|zod\/.*)$/;
/** Libraries only an opened document sheet needs. The root layout and its
 * `@sheet` slot are on every page, plain text included. */
const SHEET_ONLY =
  /^(framer-motion|react-photo-view|@radix-ui\/.*|tailwind-merge)$/;
const USE_CLIENT = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/;
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const IMPORT =
  /(?:^|\n)\s*(import|export)\s+(type\s+)?([^"';]*?)\s+from\s+["']([^"']+)["']/g;
/** `import "./register"`: no names, but the module still ships and runs. */
const SIDE_EFFECT_IMPORT = /(?:^|\n)\s*import\s+["']([^"']+)["']/g;

function resolveSpecifier(from: string, specifier: string) {
  const base = specifier.startsWith("~/")
    ? path.join(SRC_DIR, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.join(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  for (const extension of ["", ...EXTENSIONS]) {
    const candidate = base + extension;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile())
      return candidate;
  }
  return null;
}

function typeOnlyClause(clause: string) {
  const trimmed = clause.trim();
  if (!/^\{[\s\S]*\}$/.test(trimmed)) return false;
  return trimmed
    .replace(/[{}]/g, "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .every((part) => /^type\s/.test(part));
}

/** Static value-import chains from `roots` to any heavy client module. */
export function heavyImportChains(roots: string[], heavy = HEAVY) {
  // The server and client graphs are walked apart, since a server page and a
  // client component can both import the same file.
  const parent = new Map<string, string | null>();
  const queue: Array<{ file: string; from: string | null; client: boolean }> =
    roots.map((file) => ({ file, from: null, client: false }));
  const chains: string[] = [];
  let clientModules = 0;
  while (queue.length) {
    const { file, from, client: fromClient } = queue.shift()!;
    const source = fs.readFileSync(file, "utf8");
    const client = fromClient || USE_CLIENT.test(source);
    const key = `${client ? "client" : "server"}:${file}`;
    if (parent.has(key)) continue;
    parent.set(key, from);
    if (client) clientModules += 1;
    const specifiers = [...source.matchAll(SIDE_EFFECT_IMPORT)].map(
      ([, specifier]) => specifier!,
    );
    for (const match of source.matchAll(IMPORT)) {
      const [, , typeKeyword, clause, specifier] = match;
      if (typeKeyword || typeOnlyClause(clause ?? "")) continue;
      specifiers.push(specifier!);
    }
    for (const specifier of specifiers) {
      if (heavy.test(specifier)) {
        if (!client) continue;
        const chain: string[] = [];
        let cursor: string | null = key;
        while (cursor) {
          chain.push(
            path.relative(SRC_DIR, cursor.slice(cursor.indexOf(":") + 1)),
          );
          cursor = parent.get(cursor) ?? null;
        }
        chains.push(`${specifier} <= ${chain.join(" <= ")}`);
        continue;
      }
      const resolved = resolveSpecifier(file, specifier);
      if (resolved) queue.push({ file: resolved, from: key, client });
    }
  }
  return { chains, clientModules };
}

describe("initial client graph", () => {
  it.each([
    { page: "the homepage", root: HOME, atLeast: 200 },
    { page: "/meet", root: MEET, atLeast: 30 },
    { page: "the root layout", root: LAYOUT, atLeast: 15 },
  ])("keeps three.js and zod out of $page", ({ root, atLeast }) => {
    const { chains, clientModules } = heavyImportChains([root]);
    expect(clientModules).toBeGreaterThan(atLeast);
    expect(chains, chains.join("\n")).toEqual([]);
  });

  it("keeps the document sheet's libraries off every page", () => {
    const { chains, clientModules } = heavyImportChains(
      [LAYOUT, SHEET_SLOT],
      SHEET_ONLY,
    );
    expect(clientModules).toBeGreaterThan(15);
    expect(chains, chains.join("\n")).toEqual([]);
  });
});

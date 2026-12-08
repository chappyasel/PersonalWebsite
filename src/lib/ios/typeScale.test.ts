import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The iOS app's type scale (AGENTS.md "iOS app parity"): native text picks
 * an iOS text style, at the style's standard size (`BooksInk.serif(_:)`,
 * `.font(.body)`), so it follows the phone's text size and sits on one
 * scale. A literal point size drifts off it, so this fails on one.
 */
const ROOT = join(__dirname, "../../../ios/Chappy");

/** Where a literal size is the scale itself, not a use of it. */
const ALLOWED = [
  // The bar's large and small titles, sized as iOS's own (34pt, 17pt).
  /UIFont\(name: "Georgia-Bold", size: (34|17)\)/,
  /\.boldSystemFont\(ofSize: (34|17)\)/,
];

const LITERAL_SIZE = [
  /serif\(\s*\d/,
  /\.system\(size:\s*\d/,
  /\.custom\([^)]*size:\s*\d/,
  /systemFont\(ofSize:\s*\d/,
  /UIFont\(name:[^)]*size:\s*\d/,
];

function swiftFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return swiftFiles(path);
    return entry.name.endsWith(".swift") ? [path] : [];
  });
}

describe("iOS type scale", () => {
  it("has no literal font sizes in the app's Swift", () => {
    const offenders = swiftFiles(ROOT).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line, index) => ({ file, line, number: index + 1 }))
        .filter(({ line }) => !line.trim().startsWith("//"))
        .filter(({ line }) => LITERAL_SIZE.some((pattern) => pattern.test(line)))
        .filter(({ line }) => !ALLOWED.some((pattern) => pattern.test(line)))
        .map(({ file, line, number }) => `${file.slice(ROOT.length + 1)}:${number}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });
});

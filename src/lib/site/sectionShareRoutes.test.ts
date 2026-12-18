import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { sectionPreviewIds } from "./sectionPreviews.server";
import type { SectionSharePage } from "./sectionShare";
import { requireSharedSection } from "./sectionShareRoute";

vi.mock("server-only", () => ({}));

const PAGES: SectionSharePage[] = ["systems", "manual", "routine"];
const root = path.resolve(__dirname, "../../..");
const source = (file: string) => readFileSync(path.join(root, file), "utf8");

type Rewrite = {
  source: string;
  destination: string;
  has?: { type: string; key: string; value?: string }[];
};

async function beforeFiles(): Promise<Rewrite[]> {
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  const { default: config } = (await import("@/next.config.js")) as {
    default: { rewrites: () => Promise<{ beforeFiles: Rewrite[] }> };
  };
  return (await config.rewrites()).beforeFiles;
}

describe("section share routes", () => {
  // Reading searchParams anywhere in these pages renders them on every
  // request. The preview card lives on share/[section] for that reason.
  it.each(PAGES)("keeps /%s free of searchParams", (page) => {
    const body = source(`src/app/${page}/page.tsx`);
    const code = body.replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/searchParams/);
    expect(body).toMatch(/export const revalidate = \d+;/);
  });

  it.each(PAGES)(
    "rewrites a /%s section link to its share route",
    async (page) => {
      const rule = (await beforeFiles()).find((r) => r.source === `/${page}`);
      expect(rule).toMatchObject({
        destination: `/${page}/share/:section`,
        has: [{ type: "query", key: "section" }],
      });
      const share = source(`src/app/${page}/share/[section]/page.tsx`);
      expect(share).toContain(`sectionMetadata("${page}", params, parent)`);
      expect(share).toContain(`await requireSharedSection("${page}", params);`);
      expect(share).toMatch(/generateStaticParams\(\) \{\n {2}return \[\];/);
    },
  );

  // Next anchors a `has` value at both ends. A synced Notion id outside this
  // alphabet would fall through to the plain page and lose its card.
  it.each(PAGES)("matches every %s section id", async (page) => {
    const rule = (await beforeFiles()).find((r) => r.source === `/${page}`);
    const value = new RegExp(`^${rule!.has![0]!.value!}$`);
    const ids = sectionPreviewIds(page);
    expect(ids.length).toBeGreaterThan(5);
    expect(ids.filter((id) => !value.test(id))).toEqual([]);
    expect(value.test("a/b")).toBe(false);
  });

  // An unknown id must not render and cache a whole copy of the document.
  it.each(PAGES)(
    "redirects an unknown %s id to the plain page",
    async (page) => {
      const [known] = sectionPreviewIds(page);
      await expect(
        requireSharedSection(page, Promise.resolve({ section: known! })),
      ).resolves.toBeUndefined();
      await expect(
        requireSharedSection(
          page,
          Promise.resolve({ section: "not-a-heading" }),
        ),
      ).rejects.toMatchObject({
        digest: expect.stringContaining(`;/${page};`) as string,
      });
    },
  );
});

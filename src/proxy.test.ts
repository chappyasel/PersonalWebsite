import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dadAccessToken } from "~/lib/dad/access";
import { youtubeAccessToken } from "~/lib/youtube/access";

import { wlSearchParams } from "./app/weightlifting/lib/searchParams";
import { WEIGHTLIFTING_VIEW_PARAMS, proxy } from "./proxy";

vi.mock("~/env", () => ({
  env: { DAD_CONTENT_PASSWORD: "correct-password" },
}));

function dadRequest(cookie?: string, path = "/dad/journal/entry") {
  return new NextRequest(`https://chappyasel.com${path}`, {
    headers: cookie ? { cookie: `dad-access=${cookie}` } : undefined,
  });
}

function youtubeRequest(cookie?: string, path = "/youtube/calibrate") {
  return new NextRequest(`https://chappyasel.com${path}`, {
    headers: cookie ? { cookie: `youtube-access=${cookie}` } : undefined,
  });
}

describe("Dad proxy authorization", () => {
  it("redirects missing and arbitrary Dad access cookies", async () => {
    const missing = await proxy(dadRequest());
    const arbitrary = await proxy(dadRequest("authenticated"));

    expect(missing.status).toBe(307);
    expect(missing.headers.get("location")).toBe("https://chappyasel.com/dad");
    expect(arbitrary.status).toBe(307);
  });

  it("accepts a Dad access cookie signed with the current password", async () => {
    const response = await proxy(
      dadRequest(dadAccessToken("correct-password")),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("guards every path under /dad, including /dad/api", async () => {
    const response = await proxy(dadRequest(undefined, "/dad/api/entries"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://chappyasel.com/dad");
  });

  it("leaves the section's tab icon public for the password gate", async () => {
    const response = await proxy(dadRequest(undefined, "/dad/tab-icon"));

    expect(response.headers.get("location")).toBeNull();
  });
});

describe("YouTube proxy authorization", () => {
  it.each([
    ["a missing", undefined],
    ["an arbitrary", "authenticated"],
    ["a non-ASCII", "é".repeat(64)],
    ["a Dad-signed", dadAccessToken("correct-password")],
    ["a stale", youtubeAccessToken("old-password")],
  ])("redirects %s YouTube access cookie", async (_, cookie) => {
    const response = await proxy(youtubeRequest(cookie));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://chappyasel.com/youtube",
    );
  });

  it("guards /youtube/api like any other YouTube path", async () => {
    const response = await proxy(youtubeRequest(undefined, "/youtube/api/x"));

    expect(response.status).toBe(307);
  });

  it("accepts the token the YouTube login action sets", async () => {
    const response = await proxy(
      youtubeRequest(youtubeAccessToken("correct-password")),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("local connected-site entry points", () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([
    [
      "http://weightlifting.localhost:3001/",
      "http://127.0.0.1:3001/weightlifting",
    ],
    [
      "http://books.localhost:3001/?tags=Psychology",
      "http://127.0.0.1:3001/books?tags=Psychology",
    ],
    [
      "http://manual.localhost:3001/?section=intro",
      "http://127.0.0.1:3001/manual?section=intro",
    ],
    ["http://routine.localhost:3001/", "http://127.0.0.1:3001/routine"],
    [
      "http://books.localhost:3001/behave",
      "http://127.0.0.1:3001/books/behave",
    ],
    [
      "http://books.localhost:3001/books/behave",
      "http://127.0.0.1:3001/books/behave",
    ],
    [
      "http://weightlifting.localhost:3001/weightlifting/squat",
      "http://127.0.0.1:3001/weightlifting/squat",
    ],
  ])("opens %s in the shared local app", async (href, expected) => {
    vi.stubEnv("NODE_ENV", "development");
    const response = await proxy(
      new NextRequest(href, { headers: { accept: "text/html" } }),
    );
    expect(response.headers.get("location")).toBe(expected);
  });
  it.each(["manual", "routine"])(
    "opens the production %s entry point in the main app",
    async (site) => {
      vi.stubEnv("NODE_ENV", "production");
      const response = await proxy(
        new NextRequest(`https://${site}.chappyasel.com/?search=example`, {
          headers: { accept: "text/html" },
        }),
      );
      expect(response.headers.get("location")).toBe(
        `https://www.chappyasel.com/${site}?search=example`,
      );
    },
  );
  it("preserves deep production subdomain URLs", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await proxy(
      new NextRequest("https://weightlifting.chappyasel.com/exercise/squat", {
        headers: { accept: "text/html" },
      }),
    );
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://weightlifting.chappyasel.com/weightlifting/exercise/squat",
    );
  });
  it("does not redirect a local RSC request", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const response = await proxy(
      new NextRequest("http://books.localhost:3001/", {
        headers: { accept: "text/x-component", rsc: "1" },
      }),
    );
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("production standalone section URLs", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(["books", "weightlifting"])(
    "serves %s roots and deep links on their own host",
    async (site) => {
      vi.stubEnv("NODE_ENV", "production");
      for (const path of ["/", "/example?sort=rating"]) {
        const response = await proxy(
          new NextRequest(`https://${site}.chappyasel.com${path}`, {
            headers: { accept: "text/html" },
          }),
        );
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("x-middleware-rewrite")).toBe(
          `https://${site}.chappyasel.com/${site}${path === "/" ? "" : path}`,
        );
      }
    },
  );

  it.each(["books", "weightlifting"])(
    "redirects old %s entry links without losing query parameters",
    async (site) => {
      vi.stubEnv("NODE_ENV", "production");
      for (const method of ["GET", "HEAD"]) {
        const response = await proxy(
          new NextRequest(`https://www.chappyasel.com/${site}/?sort=rating`, {
            method,
            headers: { accept: "text/html" },
          }),
        );
        expect(response.status).toBe(308);
        expect(response.headers.get("location")).toBe(
          `https://${site}.chappyasel.com/?sort=rating`,
        );
      }
      const rsc = await proxy(
        new NextRequest(`https://www.chappyasel.com/${site}`, {
          headers: { rsc: "1", accept: "text/x-component" },
        }),
      );
      expect(rsc.headers.get("location")).toBeNull();
    },
  );

  it.each(["books", "weightlifting"])(
    "strips only the complete %s prefix",
    async (site) => {
      vi.stubEnv("NODE_ENV", "production");
      const prefixed = await proxy(
        new NextRequest(`https://${site}.chappyasel.com/${site}/example?x=1`),
      );
      expect(prefixed.headers.get("location")).toBe(
        `https://${site}.chappyasel.com/example?x=1`,
      );
      const slug = await proxy(
        new NextRequest(`https://${site}.chappyasel.com/${site}-example`),
      );
      expect(slug.headers.get("location")).toBeNull();
      expect(slug.headers.get("x-middleware-rewrite")).toBe(
        `https://${site}.chappyasel.com/${site}/${site}-example`,
      );
    },
  );
});

describe("weightlifting dashboard routing", () => {
  const rewriteOf = async (href: string) =>
    (await proxy(new NextRequest(href, { headers: { rsc: "1" } }))).headers.get(
      "x-middleware-rewrite",
    );

  it("lists every parameter the dashboard reads", () => {
    expect([...WEIGHTLIFTING_VIEW_PARAMS].sort()).toEqual(
      Object.keys(wlSearchParams).sort(),
    );
  });

  it.each(Object.keys(wlSearchParams))(
    "renders a URL with ?%s= on request",
    async (param) => {
      expect(
        await rewriteOf(`https://weightlifting.chappyasel.com/?${param}=1`),
      ).toBe(
        `https://weightlifting.chappyasel.com/weightlifting/view/dashboard?${param}=1`,
      );
      expect(
        await rewriteOf(`https://www.chappyasel.com/weightlifting?${param}=1`),
      ).toBe(
        `https://www.chappyasel.com/weightlifting/view/dashboard?${param}=1`,
      );
    },
  );

  it("serves the cached page for any other URL", async () => {
    expect(
      await rewriteOf("https://weightlifting.chappyasel.com/?utm_source=x"),
    ).toBe("https://weightlifting.chappyasel.com/weightlifting?utm_source=x");
    expect(
      await rewriteOf("https://www.chappyasel.com/weightlifting?utm_source=x"),
    ).toBeNull();
    expect(
      await rewriteOf("https://weightlifting.chappyasel.com/squat?year=2020"),
    ).toBe("https://weightlifting.chappyasel.com/weightlifting/squat?year=2020");
  });
});

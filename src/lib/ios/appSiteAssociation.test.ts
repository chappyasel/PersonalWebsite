import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The universal links file (`public/.well-known/apple-app-site-association`).
 * A site link opens the app when this names the app and doesn't exclude the
 * path. The app opens private pages in Safari (`OwnerBuild.sendsToSafari`),
 * so the file must leave them out, or Safari would hand them back.
 */
const ROOT = join(__dirname, "../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

type Component = {
  "/": string;
  "?"?: Record<string, string>;
  exclude?: boolean;
};
const association = JSON.parse(
  read("public/.well-known/apple-app-site-association"),
) as {
  applinks: { details: { appIDs: string[]; components: Component[] }[] };
};
const [details] = association.applinks.details;

describe("apple-app-site-association", () => {
  it("names the app's team and bundle", () => {
    const project = read("ios/project.yml");
    const team = /DEVELOPMENT_TEAM: (\w+)/.exec(project)?.[1];
    const bundle = /PRODUCT_BUNDLE_IDENTIFIER: (com\.chappyasel\.site)\n/.exec(
      project,
    )?.[1];
    expect(details?.appIDs).toEqual([`${team}.${bundle}`]);
  });

  it("excludes each private page and everything under it", () => {
    const owner = read("ios/Chappy/OwnerBuild.swift");
    const list = /privatePaths = \[([^\]]*)\]/.exec(owner)?.[1] ?? "";
    const privatePaths = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(privatePaths.length).toBeGreaterThan(0);
    const excluded = details!.components
      .filter((c) => c.exclude)
      .map((c) => c["/"]);
    for (const path of privatePaths) {
      expect(excluded).toContain(path);
      expect(excluded).toContain(`${path}/*`);
    }
  });

  it("leaves files to Safari", () => {
    // A link to /images/x.jpg or /data/x.json opens the file, not the app.
    // The sitemaps have no page path with a dot in it.
    const excluded = details!.components
      .filter((c) => c.exclude)
      .map((c) => c["/"]);
    expect(excluded).toContain("/*.*");
    expect(excluded).toContain("/_next/*");
  });

  it("leaves the app's own link to the site in Safari", () => {
    // Settings opens the site with ?web=1. Without this the link comes
    // straight back to the app; even the bare domain does, through its
    // redirect to www.
    const settings = read("ios/Chappy/SettingsView.swift");
    expect(settings).toContain('"https://www.chappyasel.com/?web=1"');
    expect(details!.components).toContainEqual(
      expect.objectContaining({ "/": "/*", "?": { web: "1" }, exclude: true }),
    );
  });

  it("ends on the rule that sends every other page to the app", () => {
    // iOS takes the first component that matches, so exclusions go first.
    expect(details!.components.at(-1)).toMatchObject({ "/": "/*" });
    expect(details!.components.at(-1)?.exclude).toBeUndefined();
  });

  it("is in the app's associated domains", () => {
    // XcodeGen writes the entitlement from project.yml, so both must list
    // every host the site serves pages on.
    const hosts = [
      "www.chappyasel.com",
      "books.chappyasel.com",
      "weightlifting.chappyasel.com",
      "manual.chappyasel.com",
      "routine.chappyasel.com",
    ].map((host) => `applinks:${host}`);
    const fromProject = [
      ...read("ios/project.yml").matchAll(/- (applinks:[\w.]+)/g),
    ].map((m) => m[1]);
    const fromEntitlement = [
      ...read("ios/Chappy/Chappy.entitlements").matchAll(
        /<string>(applinks:[\w.]+)<\/string>/g,
      ),
    ].map((m) => m[1]);
    expect(fromProject).toEqual(hosts);
    expect(fromEntitlement).toEqual(hosts);
  });
});

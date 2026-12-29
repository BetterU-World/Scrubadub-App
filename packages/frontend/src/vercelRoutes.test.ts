import { publicPagePaths, publicHtmlPath } from "./marketing/publicPagePaths";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync("packages/frontend/vercel.json", "utf8")) as {
  trailingSlash: boolean;
  functions: Record<string, { includeFiles: string }>;
  redirects: { source: string; destination: string; permanent: boolean }[];
  rewrites: { source: string; destination: string }[];
};

function destination(path: string) {
  if (config.trailingSlash === false && path.length > 1 && path.endsWith("/")) return `308 ${path.slice(0, -1)}`;
  const redirect = config.redirects.find(route => route.source === path);
  if (redirect) return `${redirect.permanent ? 308 : 307} ${redirect.destination}`;
  for (const route of config.rewrites) {
    const match = new RegExp(`^${route.source}$`).exec(path);
    if (match) return route.destination.replace(/\$(\d+)/g, (_value, group) => match[Number(group)] ?? "");
  }
  return null;
}

describe("Vercel slash routing", () => {
  it("redirects the public pricing URL to the landing section before the mini-site rewrite", () => {
    expect(destination("/pricing")).toBe("308 /#pricing");
    expect(destination("/pricing/")).toBe("308 /pricing");
    // Root has no rewrite: the prerendered dist/index.html is served by the filesystem.
    expect(destination("/")).toBeNull();
  });

  it.each(["/scrubadubsolutionsllc", "/showcase", "/login", "/definitely-missing-slug-zz20261001"])(
    "sends %s through the mini-site function",
    path => expect(destination(path)).toBe(`/api/mini-site?slug=${path.split("/")[1]}`),
  );

  it.each(["/scrubadubsolutionsllc/cleaner"])(
    "sends %s through the cleaner handler",
    path => expect(destination(path)).toBe("/api/mini-site?slug=scrubadubsolutionsllc&subpage=cleaner"),
  );

  it("preserves static and capability routes", () => {
    expect(destination("/giveaway")).toBe("/giveaway/index.html");
    expect(destination("/sitemap.xml")).toBe("/api/sitemap");
    for (const path of ["/r/token", "/c/token", "/proposal/token", "/client/billing", "/internal/demo/owner/jobs"]) {
      expect(destination(path)).toBe("/app-shell.html");
    }
  });

  it.each(["proposals", "estimates", "walkthroughs"])("preserves root and nested application dispatch for %s", root => {
    expect(destination(`/${root}`)).toBe(`/api/mini-site?slug=${root}`);
    expect(destination(`/${root}/example-id`)).toBe("/app-shell.html");
  });

  it("keeps public proposal tokens separate from authenticated customer proposals", () => {
    expect(destination("/proposal/example-token")).toBe("/app-shell.html");
    expect(destination("/client/proposals/example-id")).toBe("/app-shell.html");
  });

  it("redirects trailing slashes to the slashless canonical path", () => {
    for (const path of ["/scrubadubsolutionsllc/", "/scrubadubsolutionsllc/cleaner/", "/login/", "/showcase/", "/giveaway/", "/r/token/", "/c/token/"]) {
      expect(destination(path)).toBe(`308 ${path.slice(0, -1)}`);
    }
  });

  it("packages the built Vite shell with the mini-site function", () => {
    expect(config.functions["api/mini-site.ts"].includeFiles).toBe("dist/app-shell.html");
  });
});

it("routes every allowlisted public page before tenant and generic application dispatch", () => {
  for (const path of publicPagePaths.filter(path => path !== "/")) {
    expect(destination(path)).toBe(publicHtmlPath(path));
    expect(destination(path + "/")).toBe("308 " + path);
  }
  // The short roots remain tenant-compatible; only exact marketing paths are owned.
  expect(destination("/platform")).toBe("/api/mini-site?slug=platform");
  expect(destination("/solutions/cleaner")).toBe("/api/mini-site?slug=solutions&subpage=cleaner");
  expect(destination("/marketing/platform/unknown")).toBe("/app-shell.html");
  for (const path of ["/index.html", "/app-shell.html", "/assets/app.js", "/robots.txt", "/_public-html/marketing/platform.html"]) expect(destination(path)).toBeNull();
});

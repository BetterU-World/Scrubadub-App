// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import { renderPublicPages } from "../../build/renderPublicPages";
import { productRegistryEvidence } from "../../build/productRegistryEvidence";
import { historicalPaths, publicHtmlPath, publicPagePaths } from "./publicPagePaths";
import { capabilityIds } from "./productRegistry";
import { renderSitemap } from "../../api/sitemap";

test("renders every public route, stable homepage pricing, and the no-script content in one tree", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-15T12:00:00Z"));
  try {
    const pages = await renderPublicPages(2026);
    expect(pages.map(({ path }) => path)).toEqual(publicPagePaths);
    expect(new Set(pages.map(({ title }) => title)).size).toBe(24);
    expect(new Set(pages.map(({ description }) => description)).size).toBe(24);
    for (const page of pages) {
      const document = new DOMParser().parseFromString(page.markup, "text/html");
      expect(document.querySelectorAll("h1")).toHaveLength(1);
      expect(document.querySelector('a[href="/get-started"]')).not.toBeNull();
      expect(document.querySelector("h1")?.textContent).toBeTruthy();
      expect(page.markup).not.toContain("pages/owner/");
      if (page.entry === "discovery") {
        expect(document.querySelector('[aria-label="Breadcrumb"] [aria-current="page"]')?.textContent).toBe(page.breadcrumbLabel);
      }
      if (page.path === "/") {
        expect(document.querySelectorAll(".journey-panel")).toHaveLength(7);
        expect(document.querySelector("[data-recovered-monthly]")?.textContent).toBe("10.8");
        expect(document.querySelector("[data-recovered-days]")?.textContent).toBe("16.3 days");
        expect(document.querySelector("[data-recovery-cost]")?.textContent).toBe("$6.00");
        expect(document.querySelector("#pricing")?.textContent).toContain("All features included");
        expect(document.querySelectorAll("#faq details p")).toHaveLength(11);
        expect(document.querySelectorAll(".home-pillar-list li")).toHaveLength(6);
        expect(document.querySelector("#pricing")?.textContent).toContain("$34.99");
        expect(document.querySelector("#pricing")?.textContent).not.toContain("SCRUBHOLIDAY");
      }
    }
  } finally {
    vi.restoreAllMocks();
  }
});

test("serves the same public and legacy paths from the sitemap and the explicit Vercel rewrites", () => {
  const config = JSON.parse(readFileSync(resolve(__dirname, "../../vercel.json"), "utf8"));
  const routes = config.rewrites.filter(({ destination }: { destination: string }) => destination.startsWith("/_public-html/"));
  expect(routes.map(({ source }: { source: string }) => source)).toEqual(publicPagePaths.slice(1));
  expect(publicHtmlPath("/")).toBe("/index.html");
  expect(config.rewrites.some(({ source }: { source: string }) => new RegExp(`^${source}$`).test("/"))).toBe(false);
  expect(config.functions["api/mini-site.ts"].includeFiles).toBe("dist/app-shell.html");
  for (const { source, destination } of routes) expect(destination).toBe(publicHtmlPath(source));
  const xml = new DOMParser().parseFromString(renderSitemap(["platform", "brightside", "brightside"]), "application/xml");
  expect(xml.querySelector("parsererror")).toBeNull();
  const links = [...xml.querySelectorAll("loc")].map((element) => element.textContent);
  expect(links).toEqual([...publicPagePaths, "/platform", "/brightside"].map((path) => `https://scrubscrubscrub.com${path}`));
  for (const path of historicalPaths) expect(config.redirects).not.toContainEqual(expect.objectContaining({ source: path }));
  for (const source of ["/r/(.*)", "/c/(.*)", "/proposal/(.*)", "/client/(.*)", "/internal/(.*)", "/_public-html/(.*)"]) {
    expect(config.headers).toContainEqual({ source, headers: [{ key: "X-Robots-Tag", value: "noindex" }] });
  }
});

test("retains maintainer evidence for each capability outside the browser registry", () => {
  expect(Object.keys(productRegistryEvidence)).toEqual(capabilityIds);
  for (const paths of Object.values(productRegistryEvidence)) {
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(existsSync(resolve(__dirname, "..", path))).toBe(true);
  }
  expect(readFileSync(resolve(__dirname, "productRegistry.ts"), "utf8")).not.toContain("sourceReferences");
});

test("uses the application shell offline and removes only the older SCRUB shell cache", async () => {
  const source = readFileSync(resolve(__dirname, "../../public/sw.js"), "utf8");
  const listeners = new Map<string, (event: any) => void>();
  const add = vi.fn();
  const match = vi.fn().mockResolvedValue("app-shell");
  const remove = vi.fn();
  runInNewContext(source, {
    fetch: () => Promise.reject(new Error("offline")),
    caches: { open: async () => ({ add }), keys: async () => ["scrubadub-v1", "scrubadub-v2", "other-service"], delete: remove, match },
    self: { addEventListener: listeners.set.bind(listeners), skipWaiting() {}, clients: { claim() {} } },
  });
  for (const name of ["install", "activate", "fetch"]) {
    const capture = vi.fn();
    listeners.get(name)?.({ waitUntil: capture, respondWith: capture, request: { mode: "navigate" } });
    await capture.mock.calls[0]?.[0];
  }
  expect(add).toHaveBeenCalledWith("/app-shell.html");
  expect(match).toHaveBeenCalledWith("/app-shell.html");
  expect(remove.mock.calls).toEqual([["scrubadub-v1"]]);
});

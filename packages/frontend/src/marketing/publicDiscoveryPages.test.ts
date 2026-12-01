// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { RESERVED_SLUGS as convexReservations } from "../../../../convex/lib/slugs";
import { RESERVED_SLUGS as edgeReservations, validMiniSiteSlug } from "../../api/_miniSiteRuntime";
import { renderSitemap } from "../../api/sitemap";
import { getShowcasePage } from "../demo/showcaseRegistry";
import { publicHtmlPath } from "./publicPagePaths";
import { MarketingHeader, MarketingFooter } from "./MarketingNavigation";
import { capabilityPages, solutionPages } from "./publicDiscoveryContent";
import { applyPublicDiscoveryMetadata, PublicDiscoveryPage, publicDiscoveryMetadata } from "./PublicDiscoveryPage";
import {
  capabilityPath, liveCapabilities, platformPath, resolvePublicDiscoveryRoute, solutionIds, solutionPath, solutionsPath,
} from "./publicDiscoveryRoutes";

const rollout = vi.hoisted(() => ({ assessment: false }));
vi.mock("../lib/assessmentFeature", () => ({
  get isOperationsAssessmentEnabled() { return rollout.assessment; },
}));

const paths = [platformPath, ...liveCapabilities.map(({ id }) => capabilityPath(id)), solutionsPath, ...solutionIds.map(solutionPath)];
const legacy = [
  "cleaning-business-software", "airbnb-cleaning-software", "cleaning-company-management-software",
  "cleaning-checklist-app", "janitorial-software", "maid-service-software", "commercial-cleaning-software",
  "house-cleaning-business-software",
];

function parse(markup: string) {
  return new DOMParser().parseFromString(markup, "text/html");
}

afterEach(() => {
  rollout.assessment = false;
  vi.unstubAllEnvs();
});

test("publishes an exact allowlist under deep routes without taking tenant roots or cleaner paths", () => {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, "../../vercel.json"), "utf8"));
  expect(vercel.redirects).toEqual([{ source: "/pricing", destination: "/#pricing", permanent: true }]);
  const regexes = vercel.rewrites.map(({ source }: { source: string }) => new RegExp(`^${source}$`));
  const firstRewrite = (path: string) => vercel.rewrites[regexes.findIndex((match: RegExp) => match.test(path))].destination;
  for (const slug of ["platform", "solutions", "marketing"]) {
    expect(convexReservations.has(slug)).toBe(false);
    expect(edgeReservations.has(slug)).toBe(false);
    expect(validMiniSiteSlug(slug)).toBe(true);
    expect(firstRewrite(`/${slug}`)).toBe("/api/mini-site?slug=$1");
    expect(firstRewrite(`/${slug}/cleaner`)).toBe("/api/mini-site?slug=$1&subpage=cleaner");
  }
  expect(paths).toHaveLength(15);
  expect(new Set(paths).size).toBe(15);
  for (const path of paths) {
    expect(resolvePublicDiscoveryRoute(path)).toBeDefined();
    expect(resolvePublicDiscoveryRoute(`${path}/`)).toEqual(resolvePublicDiscoveryRoute(path));
    expect(firstRewrite(path)).toBe(publicHtmlPath(path));
  }
  for (const path of ["/platform", "/solutions", "/platform/cleaner", "/solutions/cleaner", "/marketing", "/marketing/cleaner",
    "/marketing/platform/missing", "/marketing/solutions/cleaner", "/marketing/platform/client-portal/extra", "/r/fake-token",
    "/c/fake-token", "/proposal/fake-token", "/client/home", "/jobs/123", "/assessment", "/showcase", "/terms", "/"]) {
    expect(resolvePublicDiscoveryRoute(path)).toBeUndefined();
  }
});

test("retains historical route declarations, reservations, and sitemap destinations", () => {
  const app = readFileSync(resolve(__dirname, "../App.tsx"), "utf8");
  for (const slug of legacy) {
    expect(convexReservations.has(slug)).toBe(true);
    expect(edgeReservations.has(slug)).toBe(true);
    expect(app).toContain(`path="/${slug}"`);
    expect(renderSitemap([])).toContain(`https://scrubscrubscrub.com/${slug}</loc>`);
    expect(resolvePublicDiscoveryRoute(`/${slug}`)).toBeUndefined();
  }
  for (const path of paths) expect(renderSitemap([])).toContain(`https://scrubscrubscrub.com${path}</loc>`);
});

test("renders distinct substantive pages with usable breadcrumbs, FAQ answers and unique metadata", () => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const headings = new Set<string>();
  const knownLinks = new Set(["/", "/#pricing", "/#product-proof", "/#faq", "/login", "/contact", "/privacy", "/terms", "/showcase", "/get-started", ...paths]);
  expect(Object.keys(capabilityPages)).toEqual(liveCapabilities.map(({ id }) => id));
  expect(Object.keys(solutionPages)).toEqual(solutionIds);
  for (const path of paths) {
    const route = resolvePublicDiscoveryRoute(path)!;
    const data = publicDiscoveryMetadata(route);
    const document = parse(renderToStaticMarkup(createElement(PublicDiscoveryPage, { route })));
    document.head.innerHTML = '<meta name="description"><link rel="canonical" href="https://scrubscrubscrub.com"><meta property="og:url">';
    applyPublicDiscoveryMetadata(document, route);
    expect(document.title).toBe(`${data.title} | SCRUB`);
    expect(document.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(data.description);
    expect(document.querySelector('link[rel="canonical"], meta[property="og:url"]')).toBeNull();
    expect(data.path).toBe(path);
    titles.add(document.title);
    descriptions.add(data.description);
    const main = document.querySelector("main")!;
    expect(main.querySelectorAll("h1")).toHaveLength(1);
    headings.add(main.querySelector("h1")!.textContent!);
    expect(main.querySelector('[aria-label="Breadcrumb"] [aria-current="page"]')).not.toBeNull();
    if (route.kind === "solution" || route.kind === "capability") {
      expect(main.querySelectorAll("details")).toHaveLength(2);
      for (const detail of main.querySelectorAll("details")) {
        expect(detail.querySelector("summary")?.textContent?.trim().endsWith("?")).toBe(true);
        expect(detail.querySelector("p")?.textContent?.trim().length).toBeGreaterThan(55);
      }
      expect(main.querySelector("figcaption")?.textContent).toContain("fictional business data");
      expect(main.querySelectorAll(".discovery-workflow li")).toHaveLength(3);
    }
    for (const anchor of document.querySelectorAll('a[href^="/"]')) {
      expect(knownLinks.has(anchor.getAttribute("href")!)).toBe(true);
    }
    expect(main.textContent).not.toContain("pages/owner/");
  }
  expect(titles.size).toBe(paths.length);
  expect(descriptions.size).toBe(paths.length);
  expect(headings.size).toBe(paths.length);
});

test("only links to an implemented Showcase destination with demo mode enabled", () => {
  const detailPaths = paths.filter((path) => path !== platformPath && path !== solutionsPath);
  for (const path of detailPaths) {
    const route = resolvePublicDiscoveryRoute(path)!;
    vi.stubEnv("VITE_ENABLE_DEMO_MODE", "false");
    let document = parse(renderToStaticMarkup(createElement(PublicDiscoveryPage, { route })));
    expect(document.querySelector('a[href^="/internal/demo"]')).toBeNull();
    expect(document.querySelector('.home-final a[href="/showcase"]')).not.toBeNull();

    vi.stubEnv("VITE_ENABLE_DEMO_MODE", "true");
    document = parse(renderToStaticMarkup(createElement(PublicDiscoveryPage, { route })));
    const link = document.querySelector('.home-final a[href^="/internal/demo"]');
    if (link) {
      const [, , , persona, ...rest] = link.getAttribute("href")!.split("/");
      if (persona !== "owner" && persona !== "worker" && persona !== "client") throw Error("Unknown persona");
      expect(getShowcasePage(persona, `/${rest.join("/")}`)?.availability).toBe("implemented");
    } else {
      expect(["company-microsites", "quality-management"].some((id) => path.endsWith(id))).toBe(true);
      expect(document.querySelector('.home-final a[href="/showcase"]')?.textContent).toContain("SCRUB Showcase");
    }
  }
});

test("shared navigation maintains pricing fragments, account and legal links, and gates assessment", () => {
  const renderNavigation = (homepage: boolean) => parse([
    renderToStaticMarkup(createElement(MarketingHeader, { homepage })),
    renderToStaticMarkup(createElement(MarketingFooter, { homepage })),
  ].join(""));
  const homepage = renderNavigation(true);
  expect(homepage.querySelector('[href="#pricing"]')).not.toBeNull();
  expect(homepage.querySelector('[href="#product-proof"]')).not.toBeNull();
  expect(homepage.querySelector('[href="#faq"]')).not.toBeNull();
  expect(homepage.querySelector('[href="/assessment"]')).toBeNull();
  rollout.assessment = true;
  const detail = renderNavigation(false);
  for (const href of ["/", "/#pricing", "/#product-proof", "/#faq", "/assessment", "/login", "/get-started",
    "/showcase", "/privacy", "/terms", "/contact", platformPath, solutionsPath]) {
    expect(detail.querySelector(`[href="${href}"]`)).not.toBeNull();
  }
  expect(detail.querySelector('.home-menu summary[aria-label="Navigation menu"]')).not.toBeNull();
});

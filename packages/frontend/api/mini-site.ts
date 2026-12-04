import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { ConvexHttpClient } from "convex/browser";
import { RESERVED_SLUGS, getBySlug, getApplicationBySlug, validMiniSiteSlug } from "./_miniSiteRuntime.js";
import { renderMiniSiteHtml } from "./_miniSiteHtml.js";

async function appShell() {
  return readFile(new URL("../dist/app-shell.html", import.meta.url), "utf8");
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const requestUrl = new URL(req.url || "/", "https://scrubscrubscrub.com");
  const slug = requestUrl.searchParams.get("slug") || "";
  const isHiringPage = requestUrl.searchParams.get("subpage") === "cleaner";
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (RESERVED_SLUGS.has(slug) && !isHiringPage) {
    try { res.statusCode = 200; res.end(await appShell()); }
    catch { res.statusCode = 503; res.end("Page temporarily unavailable"); }
    return;
  }
  if (!validMiniSiteSlug(slug)) {
    res.statusCode = 404;
    res.setHeader("X-Robots-Tag", "noindex");
    if (isHiringPage) {
      try { res.end(await appShell()); }
      catch { res.statusCode = 503; res.end("Page temporarily unavailable"); }
      return;
    }
    res.end("<!doctype html><html><head><title>Page not found</title></head><body><h1>Page not found</h1></body></html>");
    return;
  }
  const convexUrl = process.env.VITE_CONVEX_URL;
  if (!convexUrl) {
    res.statusCode = 503;
    res.setHeader("X-Robots-Tag", "noindex");
    res.end("Page temporarily unavailable");
    return;
  }
  try {
    const client = new ConvexHttpClient(convexUrl);
    if (isHiringPage) {
      const application = await client.query(getApplicationBySlug, { slug, refreshKey: Date.now() });
      res.statusCode = application ? 200 : 404;
      res.setHeader("X-Robots-Tag", "noindex");
      res.end(await appShell());
      return;
    }
    const site = await client.query(getBySlug, { slug, refreshKey: Date.now() });
    if (!site) {
      res.statusCode = 404;
      res.setHeader("X-Robots-Tag", "noindex");
      res.end("<!doctype html><html><head><title>Page not found</title></head><body><h1>Page not found</h1></body></html>");
      return;
    }
    res.statusCode = 200;
    if (site.searchIndexEligible === false || (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")) res.setHeader("X-Robots-Tag", "noindex");
    res.end(renderMiniSiteHtml(await appShell(), site));
  } catch {
    res.statusCode = 503;
    res.setHeader("X-Robots-Tag", "noindex");
    res.end("Page temporarily unavailable");
  }
}

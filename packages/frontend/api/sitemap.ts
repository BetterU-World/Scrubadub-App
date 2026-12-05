import type { IncomingMessage, ServerResponse } from "node:http";
import { ConvexHttpClient } from "convex/browser";
import { MINI_SITE_ORIGIN, listPublishedSlugs } from "./_miniSiteRuntime.js";
import { publicPagePaths } from "../src/marketing/publicPagePaths.js";

export function renderSitemap(slugs: string[]) {
  const paths = new Set([...publicPagePaths, ...slugs.map(slug => `/${slug}`)]);
  const urls = [...paths].map(path => `${MINI_SITE_ORIGIN}${path}`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(url => `<url><loc>${url}</loc></url>`).join("")}</urlset>`;
}

export default async function handler(_req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (process.env.VERCEL_ENV !== "production") res.setHeader("X-Robots-Tag", "noindex");
  const convexUrl = process.env.VITE_CONVEX_URL;
  if (!convexUrl) { res.statusCode = 503; res.end("Sitemap unavailable"); return; }
  try {
    const client = new ConvexHttpClient(convexUrl);
    const slugs: string[] = [];
    let cursor: string | undefined;
    let complete = false;
    for (let pageNumber = 0; pageNumber < 25; pageNumber++) {
      const page = await client.query(listPublishedSlugs, { cursor, refreshKey: Date.now() });
      slugs.push(...page.slugs);
      if (page.isDone) { complete = true; break; }
      cursor = page.continueCursor;
    }
    if (!complete) throw new Error("Sitemap capacity exceeded");
    res.statusCode = 200;
    res.end(renderSitemap(slugs));
  } catch {
    res.statusCode = 503;
    res.end("Sitemap unavailable");
  }
}

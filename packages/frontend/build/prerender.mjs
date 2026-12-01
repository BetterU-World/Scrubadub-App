import { mkdtemp, mkdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const origin = "https://scrubscrubscrub.com";
const indexable = process.env.VERCEL_ENV === "production";
const year = new Date().getUTCFullYear();
const escapeHtml = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const assetPath = (path) => path === "/" ? "/index.html" : `/_public-html${path}.html`;

function schema(page, url) {
  const website = `${origin}/#website`;
  const brand = `${origin}/#organization`;
  const breadcrumb = `${url}#breadcrumb`;
  const pageNode = { "@type": "WebPage", "@id": url, url, name: page.title, description: page.description, inLanguage: "en", isPartOf: { "@id": website } };
  const graph = [
    { "@type": "Organization", "@id": brand, name: "Scrubadub Solutions LLC", alternateName: "SCRUB", url: origin },
    { "@type": "WebSite", "@id": website, url: origin, name: "SCRUB", inLanguage: "en", publisher: { "@id": brand } },
    pageNode,
  ];
  if (page.path === "/") {
    const software = `${origin}/#software`;
    pageNode.mainEntity = { "@id": software };
    graph.push({ "@type": "SoftwareApplication", "@id": software, name: "SCRUB", url, description: page.description,
      applicationCategory: "BusinessApplication", publisher: { "@id": brand } });
  }
  if (page.entry === "discovery") {
    const items = [["Home", "/"]];
    if (page.breadcrumb) items.push(page.breadcrumb);
    items.push([page.breadcrumbLabel, page.path]);
    pageNode.breadcrumb = { "@id": breadcrumb };
    graph.push({ "@type": "BreadcrumbList", "@id": breadcrumb, itemListElement: items.map(([name, path], index) => ({
      "@type": "ListItem", position: index + 1, name, item: `${origin}${path}`,
    })) });
  }
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

function documentHtml(template, page) {
  if (!template.includes('<div id="root"></div>') || !template.includes("</head>")) {
    throw new Error(`Missing HTML template marker for ${page.path}`);
  }
  const url = `${origin}${page.path}`;
  const escape = escapeHtml;
  const meta = [
    ['name', 'description', page.description], ['property', 'og:title', page.title], ['property', 'og:description', page.description],
    ['property', 'og:url', url], ['property', 'og:type', 'website'], ['property', 'og:locale', 'en_US'],
    ['property', 'og:image', `${origin}/scrub-social-preview.png`], ['property', 'og:image:alt', 'SCRUB'],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', page.title],
    ['name', 'twitter:description', page.description], ['name', 'twitter:image', `${origin}/scrub-social-preview.png`],
    ['name', 'twitter:image:alt', 'SCRUB'],
    ...(!indexable ? [['name', 'robots', 'noindex']] : []),
  ].map(([attribute, key, value]) => `<meta ${attribute}="${key}" content="${escape(value)}" />`);
  const tags = [
    ...meta, `<link rel="canonical" href="${escape(url)}" />`,
    `<script type="application/ld+json">${schema(page, url)}</script>`,
    ...(page.entry === "app" ? ['<script src="/_public-html/first-paint.js"></script>'] : []),
  ];
  const markup = page.entry === "app"
    ? `<div id="public-app-snapshot">${page.markup}</div><div id="root"></div>`
    : `<div id="root" data-footer-year="${year}">${page.markup}</div>`;
  return template
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escape(page.title)}</title>`)
    .replace(/\s*<meta (?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[^>]*>/g, "")
    .replace(/\s*<link rel="canonical"[^>]*>/g, "")
    .replace("</head>", () => `  ${tags.join("\n    ")}\n  </head>`)
    .replace('<div id="root"></div>', () => markup);
}

const bundle = await build({
  root, configFile: false, mode: "production", envDir: join(root, "../.."),
  plugins: [react()], resolve: { alias: { "@": join(root, "src") } },
  build: { ssr: "build/renderPublicPages.tsx", write: false, rollupOptions: { output: { inlineDynamicImports: true } } },
});
const renderedModule = bundle.output.find((chunk) => chunk.type === "chunk" && chunk.isEntry);
if (!renderedModule) throw new Error("Public page renderer did not produce an entry");

const scratch = await mkdtemp(join(root, ".public-render-"));
const file = join(scratch, "render.mjs");
try {
  await writeFile(file, renderedModule.code);
  const { renderPublicPages, STAFF_SESSION_KEY } = await import(pathToFileURL(file).href);
  const pages = await renderPublicPages(year);
  const [app, discovery, config] = await Promise.all([
    readFile(join(dist, "index.html"), "utf8"),
    readFile(join(dist, "discovery.html"), "utf8"),
    readFile(join(root, "vercel.json"), "utf8").then(JSON.parse),
  ]);
  const exactRewrites = config.rewrites.filter(({ destination }) => destination.startsWith("/_public-html/"));
  const rewrittenPages = pages.filter(({ path }) => path !== "/");
  if (exactRewrites.length !== rewrittenPages.length || rewrittenPages.some(({ path }) =>
    !exactRewrites.some(({ source, destination }) => source === path && destination === assetPath(path)))) {
    throw new Error("Public HTML allowlist and Vercel rewrites disagree");
  }
  await writeFile(join(dist, "app-shell.html"), app);
  await Promise.all(pages.map(async (page) => {
    const target = join(dist, assetPath(page.path).slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, documentHtml(page.entry === "app" ? app : discovery, page));
  }));
  await writeFile(join(dist, "_public-html/first-paint.js"),
    `try { if (localStorage.getItem(${JSON.stringify(STAFF_SESSION_KEY)})) document.documentElement.dataset.deferPublicSnapshot = ""; } catch {}\n`);
  await unlink(join(dist, "discovery.html"));
  console.log(`Generated ${pages.length} public HTML documents (${indexable ? "production" : "noindex"})`);
} finally {
  await unlink(file);
  await rmdir(scratch);
}

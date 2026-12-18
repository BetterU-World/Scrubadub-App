import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { giveawayHtml } from "./build/giveawayMetadata";
import vercelConfig from "./vercel.json";

export default defineConfig({
  plugins: [react(), {
    name: "local-public-html-preview",
    configurePreviewServer(server) {
      const publicRewrites = new Map(vercelConfig.rewrites
        .filter(({ destination }) => destination.startsWith("/_public-html/"))
        .map(({ source, destination }) => [source, destination]));
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        for (const rule of vercelConfig.headers) {
          if (new RegExp(`^${rule.source}$`).test(url.pathname)) {
            for (const { key, value } of rule.headers) response.setHeader(key, value);
          }
        }
        const canonicalPath = url.pathname.replace(/\/$/, "") || "/";
        if (canonicalPath === "/pricing") {
          response.writeHead(308, { Location: "/#pricing" }).end();
          return;
        }
        const asset = publicRewrites.get(canonicalPath);
        if (asset) {
          if (canonicalPath !== url.pathname) {
            response.writeHead(308, { Location: canonicalPath + url.search }).end();
            return;
          }
          request.url = asset + url.search;
        } else if (/^\/c\/(?:testimonials|testimonials-embed)\/[a-f0-9]{40}$/.test(url.pathname)) {
          request.url = "/testimonials.html" + url.search;
        } else if (url.pathname !== "/" && !url.pathname.includes(".")) {
          request.url = "/app-shell.html" + url.search;
        }
        next();
      });
    },
  }, {
    name: "giveaway-social-metadata",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const index = bundle["index.html"];
        if (index?.type !== "asset" || typeof index.source !== "string") throw new Error("Missing HTML for giveaway metadata");
        this.emitFile({ type: "asset", fileName: "giveaway/index.html", source: giveawayHtml(index.source) });
      },
    },
  }],
  envDir: path.resolve(__dirname, "../.."),
  server: { headers: { "X-Robots-Tag": "noindex" } },
  build: {
    rollupOptions: {
      input: {
        app: path.resolve(__dirname, "index.html"),
        invoice: path.resolve(__dirname, "invoice.html"),
        discovery: path.resolve(__dirname, "discovery.html"),
        testimonials: path.resolve(__dirname, "testimonials.html"),
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});

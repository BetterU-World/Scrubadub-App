// Loopback-only component fixture. Never connects to Convex or deploys application code.
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import loadConfig from "tailwindcss/loadConfig.js";
import { fileURLToPath } from "node:url";
import path from "node:path";
const repo = fileURLToPath(new URL("../", import.meta.url));
const tailwindConfig = loadConfig(path.join(repo, "packages/frontend/tailwind.config.js"));
const src = path.join(repo, "packages/frontend/src");
const fixture = path.join(repo, "scripts/fixtures/estimating-workspace");
const server = await createServer({ configFile: false, root: fixture, publicDir: path.join(repo, "packages/frontend/public"), plugins: [react()],
  resolve: { alias: [
    { find: "@/hooks/useAuth", replacement: path.join(fixture, "auth.ts") },
    { find: "convex/react", replacement: path.join(fixture, "convex.ts") },
    { find: "@", replacement: src },
  ], dedupe: ["react", "react-dom"] },
  css: { postcss: { plugins: [tailwindcss({ ...tailwindConfig,
    content: [src.replaceAll("\\", "/") + "/**/*.{ts,tsx}"] }), autoprefixer()] } },
  server: { host: "127.0.0.1", port: 5188, strictPort: true, fs: { allow: [repo, path.resolve(repo, "../..", "node_modules")] },
    headers: { "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:5188; img-src 'self' data:; font-src 'self' data:" } },
});
await server.listen();
console.log("Isolated component fixture: http://127.0.0.1:5188 (no live backend)");

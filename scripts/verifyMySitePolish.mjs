// Isolated local template verification. External requests are blocked; no backend is connected.
import { createServer } from "vite";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd();
const chrome = process.env.SCRUB_QA_CHROME;
if (!chrome) throw new Error("Set SCRUB_QA_CHROME to an installed headless Chromium executable");
const artifacts = process.env.SCRUB_QA_ARTIFACT_DIR ?? await mkdtemp(path.join(os.tmpdir(), "scrub-my-site-v5-"));
await mkdir(artifacts, { recursive: true });
const root = path.join(repo, "packages/frontend");
process.chdir(root); // Tailwind content globs are relative to the frontend package.
const server = await createServer({ configFile: path.join(root, "vite.config.ts"), root,
  optimizeDeps: { entries: [path.join(repo, "scripts/fixtures/my-site-v5/entry.tsx")] },
  plugins: [{ name: "isolated-my-site-v5-qa", configureServer(dev) {
    dev.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith("/my-site-v5")) return next();
      const entry = `/@fs/${path.join(repo, "scripts/fixtures/my-site-v5/entry.tsx").replaceAll("\\", "/")}`;
      const html = await dev.transformIndexHtml("/my-site-v5", `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`);
      res.setHeader("Content-Type", "text/html"); res.end(html);
    });
  } }],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo, path.resolve(repo, "../../node_modules")] } },
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const profile = await mkdtemp(path.join(os.tmpdir(), "scrub-my-site-v5-chromium-"));
const child = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
const endpoint = await new Promise((resolve, reject) => {
  let output = ""; const timeout = setTimeout(() => reject(new Error("Chromium startup timed out")), 20000);
  child.stderr.on("data", chunk => { output += chunk; const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timeout); resolve(match[1]); } });
  child.on("error", reject);
});
const port = new URL(endpoint).port;
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item => item.type === "page");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
let serial = 0; const pending = new Map(); const failures = []; const blocked = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++serial; const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
  pending.set(id, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
socket.addEventListener("message", async event => {
  const message = JSON.parse(String(event.data));
  if (message.id) { const task = pending.get(message.id); if (task) { pending.delete(message.id); message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result); } }
  if (message.method === "Runtime.exceptionThrown") failures.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  if (message.method === "Fetch.requestPaused") {
    const { requestId, request } = message.params;
    if (request.url.startsWith(origin) || request.url.startsWith("data:")) await send("Fetch.continueRequest", { requestId });
    else { blocked.push(request.url); await send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }); }
  }
});
const evaluate = async expression => {
  const value = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).catch(error => { if (/navigated|context|closed/.test(error.message)) return { result: {} }; throw error; });
  if (value.exceptionDetails) throw new Error(value.exceptionDetails.text);
  return value.result.value;
};
const wait = async expression => {
  for (let attempt = 0; attempt < 100; attempt++) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error(`Page condition failed: ${expression}; browser: ${JSON.stringify(failures)}; body: ${await evaluate("document.body.innerText.slice(0, 600)")}`);
};
const results = [];
try {
  await send("Page.enable"); await send("Runtime.enable"); await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  for (const id of ["C", "E", "G"]) for (const accent of ["0D7568", "9333EA", "CA8A04"]) for (const theme of ["light", "dark"]) for (const width of [320, 390, 768, 1440]) for (const sparse of [false, true]) {
    console.log(id, theme, width, sparse);
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await send("Page.navigate", { url: origin + "/my-site-v5?id=" + id + "&theme=" + theme + "&sparse=" + sparse + "&accent=" + accent });
    await wait('Boolean(document.querySelector("[data-site-template]"))');
    await evaluate('document.querySelectorAll("img").forEach(img => img.loading = "eager")');
    await wait('Array.from(document.images).every(img => img.complete)');
    await evaluate('Promise.all(Array.from(document.images).map(img => img.decode().catch(() => {})))');
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const facts = await evaluate('({ overflow: document.documentElement.scrollWidth > innerWidth, escapes: Array.from(document.querySelectorAll("main *, nav *, footer *")).filter(el => { const r=el.getBoundingClientRect(); return r.width && (r.right > innerWidth+1 || r.left < -1); }).map(el=>el.tagName+"."+el.className).slice(0,6), headings: document.querySelectorAll("h1").length, broken: Array.from(document.images).some(img=>!img.naturalWidth), heroSize: getComputedStyle(document.querySelector("h1")).fontSize })');
    const signatureDecoration = id === "C" && [768, 1440].includes(width) &&
      facts.escapes.every(value => value.startsWith("DIV.designed-site-visual") || value === "IMG." || value === "SPAN.");
    if (facts.overflow || (!signatureDecoration && facts.escapes.length) || facts.broken || facts.headings !== 1) throw new Error(JSON.stringify({ id, theme, width, sparse, ...facts }));
    if (!sparse && id === "G") {
      const shadow = await evaluate('getComputedStyle(document.querySelector(".site-service-card")).boxShadow');
      if (shadow === "none") throw new Error("Vibrant card styling was overridden");
    }
    if (!sparse && id === "E" && width >= 1024) {
      const stacked = await evaluate('document.querySelector(".designed-site-visual").getBoundingClientRect().top >= document.querySelector(".designed-site-intro").getBoundingClientRect().bottom');
      if (!stacked) throw new Error("Serenity must retain its centered, stacked composition");
    }
    if ([390, 1440].includes(width)) {
      await evaluate('Promise.resolve().then(async () => { for (let y=0; y<document.documentElement.scrollHeight; y+=700) { scrollTo(0,y); await new Promise(resolve=>setTimeout(resolve,30)); } scrollTo(0,0); await new Promise(resolve=>setTimeout(resolve,100)); })');
      const metrics = await send("Page.getLayoutMetrics");
      const shot = await send("Page.captureScreenshot", { format: "webp", quality: 78, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: metrics.cssContentSize.height, scale: 1 } });
      await writeFile(path.join(artifacts, id + "-" + width + "-" + theme + "-" + accent + (sparse ? "-sparse" : "") + ".webp"), Buffer.from(shot.data, "base64"));
    }
    if (!sparse && width === 390) {
      await evaluate('document.querySelector(".site-gallery button").click()');
      await wait('Boolean(document.querySelector("[role=dialog]"))');
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await wait('!document.querySelector("[role=dialog]")');
    }
    const contrast = await evaluate(`(() => {
      const luminance = value => value.match(/[\\d.]+/g).slice(0, 3).map(Number).reduce((sum, value, index) => {
        const c = value / 255;
        return sum + [.2126, .7152, .0722][index] * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
      }, 0);
      const background = luminance(getComputedStyle(document.querySelector(".site-final-cta")).backgroundColor);
      return Math.min(...Array.from(document.querySelectorAll(".site-final-cta h2, .site-final-cta p")).map(el => {
        const foreground = luminance(getComputedStyle(el).color);
        return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05);
      }));
    })()`);
    if (contrast < 4.5) throw new Error("CTA contrast failed: " + JSON.stringify({ id, theme, width, sparse, contrast }));
    results.push({ id, accent, theme, width, sparse, ctaTextContrast: contrast, ...facts });
  }
  if (failures.length) throw new Error(failures.join("\n"));
  await writeFile(path.join(artifacts, "results.json"), JSON.stringify({ results, blockedExternalRequests: blocked.length, runtimeErrors: failures }, null, 2));
  console.log(JSON.stringify({ passed: results.length, artifacts }));
} finally { try { await send("Browser.close"); } catch {} socket.close(); if (child.exitCode === null) child.kill(); await server.close(); }

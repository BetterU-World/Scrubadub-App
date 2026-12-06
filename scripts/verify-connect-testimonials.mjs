import { build } from "vite";
import tailwind from "tailwindcss";
import loadConfig from "tailwindcss/loadConfig.js";
const tailwindConfig = loadConfig(
  process.cwd() + "/packages/frontend/tailwind.config.js",
);
import react from "@vitejs/plugin-react";
import { getTransformedRoutes } from "@vercel/routing-utils";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, mkdtemp } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  qa = path.join(repo, "scripts/fixtures/connect-testimonials"),
  out = path.join(repo, "tmp/connect-testimonials-qa/dist"),
  artifacts = path.join(repo, "artifacts/connect-testimonials-phase4");
await mkdir(artifacts, { recursive: true });
await build({
  root: repo,
  configFile: false,
  css: {
    postcss: {
      plugins: [
        tailwind({
          ...tailwindConfig,
          content: [path.join(repo, "packages/frontend/src/**/*.{ts,tsx}")],
        }),
      ],
    },
  },
  plugins: [react()],
  resolve: {
    alias: [
      { find: "convex/react", replacement: path.join(qa, "convex.tsx") },
      { find: "@/hooks/useAuth", replacement: path.join(qa, "auth.ts") },
      { find: "@", replacement: path.join(repo, "packages/frontend/src") },
    ],
  },
  define: {
    "import.meta.env.VITE_CONVEX_URL": JSON.stringify(
      "https://synthetic.invalid",
    ),
  },
  build: {
    outDir: out,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        widget: path.join(qa, "widget.html"),
        owner: path.join(qa, "owner.html"),
      },
    },
  },
});
const config = JSON.parse(
    await readFile("packages/frontend/vercel.json", "utf8"),
  ),
  compiled = getTransformedRoutes(config);
if (compiled.error) throw Error(JSON.stringify(compiled.error));
let enabled = true,
  rows = [
    {
      rating: 5,
      displayName: "A. Synthetic",
      comment: "Excellent synthetic cleaning. <img src=x onerror=alert(1)>",
    },
  ];
const id = "a".repeat(40);
const configuration = {
  publicId: id,
  enabled: true,
  eligible: true,
  theme: "light",
  layout: "cards",
  limit: 6,
  height: 640,
};
const headersFor = (p) => {
  const h = {};
  for (const r of compiled.routes ?? [])
    if (r.headers && new RegExp(r.src).test(p))
      for (const [k, v] of Object.entries(r.headers)) h[k.toLowerCase()] = v;
  return h;
};
const widget = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://local"),
      p = url.pathname;
    for (const [k, v] of Object.entries(headersFor(p))) res.setHeader(k, v);
    if (p === "/fixture") {
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        Object.assign(configuration, JSON.parse(body));
        enabled = configuration.enabled;
        res.end("{}");
        return;
      }
      res.end(
        JSON.stringify(
          url.searchParams.get("name") ===
            "testimonialDisplays:getConfiguration"
            ? configuration
            : enabled
              ? {
                  companyName: "Synthetic Cleaning",
                  companyLogoUrl: null,
                  theme: "light",
                  layout: "cards",
                  refreshAt: Date.now() + 30000,
                  testimonials: rows,
                }
              : null,
        ),
      );
      return;
    }
    let file = p.startsWith("/assets/")
      ? path.join(out, p)
      : path.join(
          out,
          "scripts/fixtures/connect-testimonials",
          p === "/owner" ? "owner.html" : "widget.html",
        );
    if (p === "/login") {
      res.setHeader("Content-Type", "text/html");
      res.end("<h1>Protected synthetic login</h1>");
      return;
    }
    res.setHeader(
      "Content-Type",
      p.endsWith(".js")
        ? "text/javascript"
        : p.endsWith(".css")
          ? "text/css"
          : "text/html",
    );
    res.end(await readFile(file));
  } catch (e) {
    res.statusCode = 500;
    res.end(String(e));
  }
});
await new Promise((r) => widget.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + widget.address().port;
let options = "lang=en&theme=light&layout=cards&limit=6";
const parent = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><iframe title="Testimonials" src="' +
      origin +
      "/c/testimonials-embed/" +
      id +
      "?" +
      options +
      '" width="100%" height="700" style="border:0"></iframe><iframe title="Protected" src="' +
      origin +
      '/login"></iframe></body></html>',
  );
});
await new Promise((r) => parent.listen(0, "127.0.0.1", r));
const parentOrigin = "http://127.0.0.1:" + parent.address().port;
const responses = [];
for (const p of [
  "/c/testimonials-embed/" + id,
  "/c/testimonials/" + id,
  "/login",
  "/owner",
  "/c/review/" + id,
  "/testimonials.html",
]) {
  const r = await fetch(origin + p);
  responses.push({
    path: p,
    status: r.status,
    headers: Object.fromEntries(r.headers),
  });
  if (p.includes("testimonials-embed")) {
    if (r.headers.has("x-frame-options")) throw Error("Embed denied");
  } else if (r.headers.get("x-frame-options") !== "DENY")
    throw Error("Protection weakened");
}
const profile = await mkdtemp(path.join(os.tmpdir(), "scrub-connect-"));
const child = spawn(
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--disable-gpu",
    "about:blank",
  ],
  { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
);
const endpoint = await new Promise((resolve, reject) => {
  let text = "";
  const timer = setTimeout(() => reject(Error("Chrome timeout")), 20000);
  child.stderr.on("data", (chunk) => {
    text += chunk;
    const match = text.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) {
      clearTimeout(timer);
      resolve(match[1]);
    }
  });
  child.on("error", reject);
});
const port = new URL(endpoint).port;
const target = (
  await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
).find((x) => x.type === "page");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => socket.addEventListener("open", r, { once: true }));
let serial = 0;
const pending = new Map(),
  exceptions = [],
  blocked = [],
  contexts = new Map(),
  logs = [];
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
socket.addEventListener("message", async (event) => {
  const m = JSON.parse(String(event.data));
  if (m.id) {
    const task = pending.get(m.id);
    if (task) {
      pending.delete(m.id);
      m.error ? task.reject(Error(m.error.message)) : task.resolve(m.result);
    }
  }
  if (
    m.method === "Runtime.executionContextCreated" &&
    m.params.context.auxData?.isDefault
  )
    contexts.set(m.params.context.auxData.frameId, m.params.context.id);
  if (m.method === "Runtime.executionContextsCleared") contexts.clear();
  if (m.method === "Runtime.exceptionThrown")
    exceptions.push(m.params.exceptionDetails);
  if (m.method === "Log.entryAdded") logs.push(m.params.entry.text);
  if (m.method === "Fetch.requestPaused") {
    const { requestId, request } = m.params;
    if (
      request.url.startsWith(origin) ||
      request.url.startsWith(parentOrigin) ||
      request.url.startsWith("data:")
    )
      await send("Fetch.continueRequest", { requestId });
    else {
      blocked.push(request.url);
      await send("Fetch.failRequest", {
        requestId,
        errorReason: "BlockedByClient",
      });
    }
  }
});
const evaluate = async (expression, contextId) => {
  const r = await send("Runtime.evaluate", {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.text);
  return r.result.value;
};
const wait = async (fn) => {
  for (let i = 0; i < 100; i++) {
    try {
      if (await fn()) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Condition timed out");
};
const cases = [];
try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.qaStorage=[];for(const name of ['getItem','setItem','removeItem']){const original=Storage.prototype[name];Storage.prototype[name]=function(...args){window.qaStorage.push(name);return original.apply(this,args);};}`,
  });
  for (const lang of ["en", "es"])
    for (const width of [320, 390, 1280]) {
      options = `lang=${lang}&theme=${lang === "es" ? "dark" : "light"}&layout=${width === 390 ? "list" : "cards"}&limit=6`;
      enabled = true;
      rows = [
        {
          rating: 5,
          displayName: "A. Synthetic",
          comment: "Excellent synthetic cleaning. <img src=x onerror=alert(1)>",
        },
      ];
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await send("Page.navigate", { url: parentOrigin });
      let frame, context;
      await wait(async () => {
        const tree = await send("Page.getFrameTree");
        frame = tree.frameTree.childFrames?.find((f) =>
          f.frame.url.includes("/c/testimonials-embed/"),
        )?.frame;
        context = frame && contexts.get(frame.id);
        return (
          context &&
          (await evaluate(
            'document.querySelectorAll("article").length===1',
            context,
          ))
        );
      });
      const facts = await evaluate(
        '({text:document.body.innerText,overflow:document.documentElement.scrollWidth>innerWidth,storage:window.qaStorage,unsafe:!!document.querySelector("form,input,button,.testimonial-comment img")})',
        context,
      );
      if (facts.overflow || facts.storage.length || facts.unsafe)
        throw Error(JSON.stringify(facts));
      if (!facts.text.includes("<img"))
        throw Error("Plain text escaping failed");
      const tree = await send("Page.getFrameTree");
      if (
        !tree.frameTree.childFrames?.some((f) =>
          f.frame.url.startsWith("chrome-error:"),
        )
      )
        throw Error("Sensitive frame was not blocked");
      const populated = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        path.join(artifacts, `populated-${lang}-${width}.png`),
        Buffer.from(populated.data, "base64"),
      );
      rows = [];
      await wait(() =>
        evaluate('document.querySelectorAll("article").length===0', context),
      );
      enabled = false;
      await wait(() =>
        evaluate('document.querySelector("[role=status] h1")!==null', context),
      );
      enabled = true;
      await wait(() =>
        evaluate('document.querySelector("[role=status] h1")===null', context),
      );
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        path.join(artifacts, `embed-${lang}-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
      cases.push({
        view: "cross-origin iframe",
        lang,
        width,
        ...facts,
        withdrawal: true,
        disabled: true,
        reenabled: true,
        protectedLoginBlocked: true,
      });
    }
  for (const lang of ["en", "es"])
    for (const width of [320, 1280]) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await send("Page.navigate", { url: origin + "/owner?lang=" + lang });
      await wait(() =>
        evaluate('!!document.querySelector("#connect-testimonials select")'),
      );
      const facts = await evaluate(
        '({overflow:document.documentElement.scrollWidth>innerWidth,controls:document.querySelectorAll("select").length,text:document.body.innerText.slice(0,1500)})',
      );
      if (facts.overflow || facts.controls !== 4)
        throw Error(JSON.stringify(facts));
      const shot = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
      });
      await writeFile(
        path.join(artifacts, `owner-${lang}-${width}.png`),
        Buffer.from(shot.data, "base64"),
      );
      cases.push({ view: "mocked owner", lang, width, ...facts });
    }
  if (exceptions.length) throw Error(JSON.stringify(exceptions));
  if (blocked.length)
    throw Error("Unexpected external network " + JSON.stringify(blocked));
  await writeFile(
    path.join(artifacts, "browser-results.json"),
    JSON.stringify(
      {
        context:
          "Production Vite fixture build, official Vercel route compiler, real HTTP headers and Chrome; synthetic polling provider only, no connected Convex backend or production changes",
        origin,
        parentOrigin,
        cases,
        responses,
        exceptions,
        blocked,
        logs,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      cases: cases.length,
      artifacts,
      exceptions: exceptions.length,
      blocked: blocked.length,
    }),
  );
} finally {
  socket.close();
  child.kill();
  widget.close();
  parent.close();
}

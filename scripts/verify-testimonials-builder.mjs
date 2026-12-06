import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/testimonials-builder"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts = path.join(repo, "artifacts/testimonials-builder-phase41");
await mkdir(artifacts, { recursive: true });
process.chdir(root);
const server = await createServer({
  root,
  configFile: false,
  plugins: [
    react(),
    {
      name: "synthetic-builder",
      configureServer(dev) {
        dev.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith("/builder-qa")) return next();
          const html = await dev.transformIndexHtml(
            "/builder-qa",
            '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/@fs/' +
              path.join(fixture, "entry.tsx").replaceAll("\\", "/") +
              '"></script></body></html>',
          );
          res.setHeader("Content-Type", "text/html");
          res.end(html);
        });
      },
    },
  ],
  resolve: {
    alias: [
      { find: "convex/react", replacement: path.join(fixture, "convex.tsx") },
      { find: "@/hooks/useAuth", replacement: path.join(fixture, "auth.ts") },
      { find: "@", replacement: path.join(root, "src") },
    ],
  },
  optimizeDeps: { entries: [path.join(fixture, "entry.tsx")] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo] } },
});
await server.listen();
const origin = "http://127.0.0.1:" + server.httpServer.address().port;
const profile = await mkdtemp(
  path.join(os.tmpdir(), "scrub-my-site-v5-chromium-"),
);
const child = spawn(
  chrome,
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
  let output = "";
  const timeout = setTimeout(
    () => reject(new Error("Chromium startup timed out")),
    20000,
  );
  child.stderr.on("data", (chunk) => {
    output += chunk;
    const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) {
      clearTimeout(timeout);
      resolve(match[1]);
    }
  });
  child.on("error", reject);
});
const port = new URL(endpoint).port;
const target = (
  await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
).find((item) => item.type === "page");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});
let serial = 0;
const pending = new Map();
const failures = [];
const blocked = [];
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++serial;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timeout: ${method}`));
    }, 15000);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      reject,
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
socket.addEventListener("message", async (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id) {
    const task = pending.get(message.id);
    if (task) {
      pending.delete(message.id);
      message.error
        ? task.reject(new Error(message.error.message))
        : task.resolve(message.result);
    }
  }
  if (message.method === "Runtime.exceptionThrown")
    failures.push(
      message.params.exceptionDetails.exception?.description ??
        message.params.exceptionDetails.text,
    );
  if (message.method === "Fetch.requestPaused") {
    const { requestId, request } = message.params;
    if (request.url.startsWith(origin) || request.url.startsWith("data:"))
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
const evaluate = async (expression) => {
  const value = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }).catch((error) => {
    if (/navigated|context|closed/.test(error.message)) return { result: {} };
    throw error;
  });
  if (value.exceptionDetails)
    throw new Error(
      value.exceptionDetails.exception?.description ??
        value.exceptionDetails.text,
    );
  return value.result.value;
};
const wait = async (expression) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Page condition failed: ${expression}; browser: ${JSON.stringify(failures)}; body: ${await evaluate("document.body.innerText.slice(0, 600)")}`,
  );
};
const results = [];
try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  for (const lang of ["en", "es"])
    for (const width of [320, 1280]) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await send("Page.navigate", {
        url: origin + "/builder-qa?lang=" + lang + "&case=" + lang + width,
      });
      await wait(
        '!!document.querySelector("[aria-controls=site-section-reviews-editor]")',
      );
      await evaluate(
        'document.querySelector("[aria-controls=site-section-reviews-editor]").click()',
      );
      await wait(
        '!!document.querySelector("#site-section-reviews-editor select")',
      );
      await evaluate(
        '(()=>{const p=document.querySelector("#site-section-reviews-editor");const i=p.querySelector("input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(i,"Client stories");i.dispatchEvent(new Event("input",{bubbles:true}));const s=p.querySelectorAll("select");s[0].value="list";s[0].dispatchEvent(new Event("change",{bubbles:true}));s[1].value="selected";s[1].dispatchEvent(new Event("change",{bubbles:true}));})()',
      );
      await wait(
        'document.querySelectorAll("[data-testimonial-picker] ol li").length===2',
      );
      await evaluate(
        'document.querySelectorAll("[data-testimonial-picker] ol li")[1].querySelector("button").click()',
      );
      await evaluate(
        'document.querySelector("#site-section-reviews-editor").closest("li").firstElementChild.querySelectorAll("button")[1].click()',
      );
      await evaluate(
        'document.querySelector("#site-section-reviews-editor").scrollIntoView({block:"start"})',
      );
      const facts = await evaluate(
        '({overflow:document.documentElement.scrollWidth>innerWidth,names:Array.from(document.querySelectorAll("[data-testimonial-picker] ol li>p:first-child")).map(n=>n.textContent),hasManagementLink:Array.from(document.querySelectorAll("#site-section-reviews-editor a")).some(a=>a.getAttribute("href")==="/feedback")})',
      );
      if (
        facts.overflow ||
        !facts.names[0].includes("B. Customer") ||
        !facts.hasManagementLink
      )
        throw Error(JSON.stringify(facts));
      let shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(artifacts, "builder-" + lang + "-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      await evaluate(
        'Array.from(document.querySelectorAll("button")).find(b=>b.textContent===window.qaStrings.preview).click()',
      );
      await wait(
        '!!document.querySelector("[role=dialog] [data-testimonial-layout=list]")',
      );
      await evaluate(
        'document.querySelector("[data-testimonial-layout=list]").scrollIntoView({block:"center"})',
      );
      const preview = await evaluate(
        '({text:document.querySelector("[role=dialog]").innerText,overflow:document.documentElement.scrollWidth>innerWidth})',
      );
      if (
        preview.overflow ||
        preview.text.indexOf("Second synthetic") >
          preview.text.indexOf("First synthetic")
      )
        throw Error("Preview order/layout mismatch");
      shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(artifacts, "preview-" + lang + "-" + width + ".png"),
        Buffer.from(shot.data, "base64"),
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Escape",
        code: "Escape",
      });
      await wait('!document.querySelector("[role=dialog]")');
      await evaluate(
        'document.querySelector("form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}))',
      );
      await wait("!!window.qaSaved");
      const saved = await evaluate("window.qaSaved");
      if (
        saved.sections.findIndex((s) => s.id === "reviews") !== 3 ||
        saved.presentation.testimonialLayout !== "list" ||
        saved.testimonialSelection.join(",") !== "b,a"
      )
        throw Error("Save mismatch");
      await evaluate("window.qaReloadMarker=true");
      await send("Page.reload");
      await wait(
        '!window.qaReloadMarker && !!document.querySelector("[aria-controls=site-section-reviews-editor]")',
      );
      await evaluate(
        'document.querySelector("[aria-controls=site-section-reviews-editor]").click()',
      );
      await wait(
        'document.querySelectorAll("[data-testimonial-picker] ol li").length===2',
      );
      if (
        !(await evaluate(
          'document.querySelector("[data-testimonial-picker] ol li").textContent.includes("B. Customer")',
        ))
      )
        throw Error("Reload mismatch");
      results.push({
        lang,
        width,
        ...facts,
        previewOrder: true,
        layout: "list",
        saveReload: true,
      });
    }
  if (failures.length || blocked.length)
    throw Error(JSON.stringify({ failures, blocked }));
  await writeFile(
    path.join(artifacts, "results.json"),
    JSON.stringify(
      {
        cases: results,
        failures,
        blocked,
        context:
          "Actual builder/components in isolated Vite browser; synthetic Convex/auth provider and local save persistence only. No connected backend, production or real customer data.",
      },
      null,
      2,
    ),
  );
  console.log({ cases: results.length, artifacts, failures, blocked });
} finally {
  socket.close();
  child.kill();
  await server.close();
}

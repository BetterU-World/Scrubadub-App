import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/upcoming-services"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts =
    process.env.SCRUB_BROWSER_ARTIFACTS ??
    path.join(repo, "artifacts/sev2-07-browser");
await mkdir(artifacts, { recursive: true });
process.chdir(root);
const server = await createServer({
  root,
  configFile: false,
  plugins: [
    react(),
    {
      name: "synthetic-checklist-library",
      configureServer(dev) {
        dev.middlewares.use(async (req, res, next) => {
          if (req.url === "/fixture-upload") {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ storageId: "fixture-photo" }));
            return;
          }
          if (!req.url?.startsWith("/checklist-qa")) return next();
          const html = await dev.transformIndexHtml(
            "/checklist-qa",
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
const profile = await mkdtemp(path.join(os.tmpdir(), "scrub-sev2-checklist-"));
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
  if (
    message.method === "Runtime.consoleAPICalled" &&
    message.params.type === "error"
  )
    console.error("Browser console", JSON.stringify(message.params.args));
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
const click = (key) =>
  evaluate(
    `(()=>{const text=window.qaText(${JSON.stringify(key)});const button=Array.from(document.querySelectorAll('button')).find(item=>item.textContent.trim()===text);if(!button)throw Error('Button not found: '+text);button.click()})()`,
  );
const shot = async (name) => {
  const overflow = await evaluate(
    "document.documentElement.scrollWidth>innerWidth",
  );
  if (overflow) throw Error(`Horizontal overflow: ${name}`);
  const image = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(
    path.join(artifacts, `${name}.png`),
    Buffer.from(image.data, "base64"),
  );
};

const input = async (selector, value) =>
  evaluate(
    "(()=>{const e=document.querySelector(" +
      JSON.stringify(selector) +
      ');if(!e)throw Error("Missing input");Object.getOwnPropertyDescriptor(e.tagName==="SELECT"?HTMLSelectElement.prototype:HTMLInputElement.prototype,"value").set.call(e,' +
      JSON.stringify(value) +
      ');e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}));})()',
  );
const disclosure = async (key, args) => {
  const text = JSON.stringify(key);
  await evaluate(
    `(()=>{const el=Array.from(document.querySelectorAll('summary')).find(s=>s.textContent.trim()===window.qaText(${text},${JSON.stringify(args ?? {})}));if(!el)throw Error('Missing disclosure '+${text});el.click()})()`,
  );
};
const mode = async (value) => {
  await evaluate(`window.qaPreview.setMode(${JSON.stringify(value)})`);
  await new Promise((r) => setTimeout(r, 100));
};
const inspect = async (name, selector = "article[data-preview-state]") => {
  await evaluate(
    `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({block:'start'})`,
  );
  await new Promise((r) => setTimeout(r, 80));
  await shot(name);
};
try {
  await send("Page.enable");
  await send("Page.bringToFront");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  for (const lang of ["en", "es"])
    for (const width of [375, 1280]) {
      const suffix = `${lang}-${width}`;
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await send("Page.navigate", {
        url: origin + "/checklist-qa?lang=" + lang,
      });
      await wait(
        '!!window.qaPreview && !!window.qaText && !!document.querySelector("button")',
      );
      await click("residential.title");
      await wait(
        'Array.from(document.querySelectorAll("summary")).some(s=>s.textContent===window.qaText("upcoming.title"))',
      );
      if (await evaluate("window.qaPreview.queries.length"))
        throw Error("Preview loaded before disclosure");
      // Native disclosure also has keyboard semantics; exercise the actual Enter key.
      await evaluate(
        'Array.from(document.querySelectorAll("summary")).find(s=>s.textContent===window.qaText("upcoming.title")).focus()',
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        text: "\r",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
      });
      await wait(
        'document.querySelectorAll("article[data-preview-state]").length===2',
      );
      if (
        await evaluate(
          '!!document.querySelector(`article[data-preview-state=projected] a[href^="/jobs/"]`)',
        )
      )
        throw Error("Projected job link");
      if (
        await evaluate(
          'document.body.innerText.includes("Use the approved safe method")',
        )
      )
        throw Error("Tasks rendered before expansion");
      await inspect("mixed-" + suffix);
      await disclosure("upcoming.tasks", { count: 2 });
      await wait(
        'document.body.innerText.includes("Clean the saved ceiling fans")',
      );
      await inspect("saved-details-" + suffix);
      await evaluate("window.qaPreview.editRule()");
      await wait('document.body.innerText.includes("Interior cabinets")');
      if (
        !(await evaluate(
          'document.body.innerText.includes("Clean the saved ceiling fans")',
        ))
      )
        throw Error("Saved work changed after rule edit");
      await inspect(
        "rule-edit-" + suffix,
        "article[data-preview-state=projected]",
      );
      await mode("ordinary");
      await inspect("ordinary-" + suffix);
      await mode("monthly");
      await inspect("monthly-projected-" + suffix);
      await mode("claimed");
      await wait(
        'document.body.innerText.includes(window.qaText("upcoming.claimed",{name:"Monthly baseboards",month:"2030-01"}))',
      );
      await inspect("monthly-claimed-" + suffix);
      await mode("moved");
      await wait(
        'document.body.innerText.includes(window.qaText("upcoming.moved",{original:new Intl.DateTimeFormat(' +
          JSON.stringify(lang) +
          ',{dateStyle:"medium",timeZone:"UTC"}).format(new Date("2030-01-07T12:00Z")),current:new Intl.DateTimeFormat(' +
          JSON.stringify(lang) +
          ',{dateStyle:"medium",timeZone:"UTC"}).format(new Date("2030-01-10T12:00Z"))}))',
      );
      await inspect("moved-" + suffix);
      await mode("cancelled");
      await inspect("cancelled-" + suffix);
      for (const lifecycle of ["paused", "ended"]) {
        await mode(lifecycle);
        await wait(
          '!document.querySelector("article[data-preview-state=projected]")',
        );
        await inspect(lifecycle + "-" + suffix);
      }
      await mode("attention");
      await inspect("attention-" + suffix);
      await mode("empty");
      await inspect("empty-" + suffix, "select");
      await mode("overflow");
      await wait('!!document.querySelector(`a[href="/calendar"]`)');
      await inspect("overflow-" + suffix, "select");
      await mode("mixed");
      await click("upcoming.later");
      await wait("window.qaPreview.queries.at(-1).offsetDays===14");
      await inspect("later-" + suffix);
      await click("upcoming.earlier");
      await wait("window.qaPreview.queries.at(-1).offsetDays===0");
      await input("select", "7");
      await wait("window.qaPreview.queries.at(-1).days===7");
      if (await evaluate("window.qaPreview.mutations.length"))
        throw Error("Preview mutated data");
      const touch = await evaluate(
        'Array.from(document.querySelectorAll("summary")).filter(s=>s.textContent===window.qaText("upcoming.title")).every(s=>s.getBoundingClientRect().height>=44)',
      );
      if (!touch) throw Error("Disclosure touch target too small");
      results.push({
        lang,
        width,
        keyboard: true,
        lazy: true,
        frozenAfterEdit: true,
        readOnly: true,
        ordinary: true,
        monthly: true,
        moved: true,
        cancelled: true,
        paused: true,
        ended: true,
        attention: true,
        empty: true,
        boundedNavigation: true,
        noProjectedJobLink: true,
        noOverflow: true,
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
          "Actual ResidentialSchedulesPanel and UpcomingServicesPanel with local synthetic Convex/auth fixtures. Real registered-handler tests independently cover backend reads, dates, authorization and frozen content. No deployment or production writes.",
      },
      null,
      2,
    ),
  );
  console.log({
    cases: results.length,
    screenshots: results.length * 14,
    artifacts,
    failures,
    blocked,
  });
} finally {
  socket.close();
  child.kill();
  await server.close();
}

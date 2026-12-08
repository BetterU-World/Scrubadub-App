import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/residential-recurrence"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts =
    process.env.SCRUB_BROWSER_ARTIFACTS ??
    path.join(repo, "artifacts/sev2-05-browser");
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
try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  for (const lang of ["en", "es"])
    for (const width of [375, 1280]) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await send("Page.navigate", {
        url:
          origin +
          "/checklist-qa?recurring=true&lang=" +
          lang +
          "&manager=" +
          (width === 375 ? "1" : "0"),
      });
      await wait(
        '!!window.qaText&&document.body.innerText.includes(window.qaText("residential.create"))',
      );
      await evaluate("window.confirm=()=>true");
      await click("residential.create");
      await wait('!!document.querySelector("form")');
      await input("form select", "property");
      await input("input[type=date]", "2030-01-07");
      await evaluate('(()=>{const summary=document.querySelector("form [role=status]");if(!summary?.textContent.includes("9:00"))throw Error("Missing recurrence summary");if(document.querySelector("form").textContent.includes("quick.duration"))throw Error("Untranslated duration");summary.scrollIntoView({block:"center"});})()');
      await shot("weekly-summary-" + lang + "-" + width);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait(
        'window.qaState().rows.length===1&&!document.querySelector("form")',
      );
      await click("residential.jobs");
      await wait(
        'document.body.innerText.includes(window.qaText("residential.originalDate",{date:"2030-01-07"}))',
      );
      await shot("generated-jobs-" + lang + "-" + width);
      await click("residential.actions.paused");
      await wait('window.qaState().rows[0].status==="paused"');
      await shot("paused-" + lang + "-" + width);
      await click("residential.actions.active");
      await wait('window.qaState().rows[0].status==="active"');
      await click("residential.edit");
      await wait('!!document.querySelector("form")');
      await input("input[type=time]", "10:00");
      await evaluate("window.confirm=()=>false");
      await click("common.cancel");
      if (!(await evaluate('!!document.querySelector("form")')))
        throw Error("Draft discarded without confirmation");
      await evaluate(
        'window.qaStale=true;document.querySelector("form").requestSubmit()',
      );
      await wait('!!document.querySelector("[role=alert]")');
      await shot("stale-draft-" + lang + "-" + width);
      if (
        (await evaluate('document.querySelector("input[type=time]").value')) !==
        "10:00"
      )
        throw Error("Lost draft");
      await evaluate("window.qaStale=false;window.confirm=()=>true");
      await click("common.cancel");
      await click("residential.actions.ended");
      await wait('window.qaState().rows[0].status==="ended"');
      await shot("ended-history-" + lang + "-" + width);
      await click("residential.create");
      await input("form select", "property");
      await input("input[type=date]", "2030-01-31");
      await input("form label:nth-of-type(3) select", "monthly");
      await evaluate('(()=>{const summary=document.querySelector("form [role=status]");if(!summary?.textContent.includes("31"))throw Error("Missing monthly anchor summary");summary.scrollIntoView({block:"center"});})()');
      await shot("monthly-summary-" + lang + "-" + width);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait(
        'window.qaState().rows.length===2&&!document.querySelector("form")',
      );
      await evaluate(
        'Array.from(document.querySelectorAll("a")).find(a=>a.textContent===window.qaText("residential.openJob")).click()',
      );
      await wait(
        'document.body.innerText.includes(window.qaText("jobRequirements.viewSaved"))',
      );
      await click("jobRequirements.viewSaved");
      await wait('document.body.innerText.includes("Clean oven racks")');
      await shot("captured-checklist-" + lang + "-" + width);
      await evaluate(
        'history.pushState({},"","/jobs/new");window.dispatchEvent(new PopStateEvent("popstate"))',
      );
      await wait('!!document.querySelector("form")');
      await evaluate(
        'Array.from(document.querySelectorAll("form button")).find(b=>b.textContent.includes("Casa de la familia")).click()',
      );
      await input("input[type=date]", "2030-02-01");
      await shot("one-time-scheduling-" + lang + "-" + width);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait("!!window.qaOneTime");
      if ((await evaluate("window.qaOneTime.scheduledDate")) !== "2030-02-01")
        throw Error("One time schedule broken");
      results.push({
        lang,
        width,
        manager: width === 375,
        weekly: true,
        monthly: true,
        summary: true,
        generatedJobs: true,
        pauseResumeEnd: true,
        draftGuard: true,
        stalePreservesDraft: true,
        capturedChecklist: true,
        oneTime: true,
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
          "Actual recurring-service, assignment, canonical saved-checklist preview and one-time quick job components. Local synthetic auth/Convex data; independent real-handler backend tests. No production writes.",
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

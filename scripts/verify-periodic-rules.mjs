import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/periodic-rules"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts =
    process.env.SCRUB_BROWSER_ARTIFACTS ??
    path.join(repo, "artifacts/sev2-06-browser");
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
  if (!name.startsWith("ordinary") && !name.startsWith("worker") && !name.startsWith("frozen")) await evaluate('(()=>{const draft=document.querySelector("input[maxlength]");const headings=Array.from(document.querySelectorAll("details h4"));const target=draft?.closest(".rounded-lg") ?? headings.at(-1)?.parentElement ?? Array.from(document.querySelectorAll("details")).find(d=>d.open);target?.scrollIntoView({block:"start"});})()');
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
const fillWork = async (label, index = 0) => {
  await evaluate(
    'Array.from(document.querySelectorAll("button")).filter(b=>b.textContent===window.qaText("periodic.editWork"))[' +
      index +
      "].click()",
  );
  await wait('!!document.querySelector("textarea")');
  await evaluate(
    '(()=>{const e=document.querySelector("textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,' +
      JSON.stringify(label) +
      ');e.dispatchEvent(new Event("input",{bubbles:true}));})()',
  );
  await click("checklists.save");
  await wait('!document.querySelector("textarea")');
};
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
          "/checklist-qa?recurring=true&addons=1&lang=" +
          lang +
          "&manager=" +
          (width === 375 ? "1" : "0"),
      });
      await wait(
        '!!window.qaText&&document.body.innerText.includes(window.qaText("residential.create"))',
      );
      await evaluate("window.confirm=()=>true");
      await click("residential.create");
      await input("form select", "property");
      await input("input[type=date]", "2030-01-07");
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait(
        'window.qaState().rows.length===1&&!document.querySelector("form")',
      );
      await shot("ordinary-recurrence-" + lang + "-" + width);
      await evaluate(
        '(()=>{const d=Array.from(document.querySelectorAll("details")).find(d=>d.querySelector("summary")?.textContent.includes(window.qaText("periodic.title")));d.open=true;d.dispatchEvent(new Event("toggle"));d.scrollIntoView({block:"start"});})()',
      );
      await wait(
        'document.body.innerText.includes(window.qaText("periodic.empty"))',
      );
      await shot("unconfigured-periodic-" + lang + "-" + width);
      await click("periodic.create");
      await click("common.cancel");
      if ((await evaluate("window.qaPeriodic().length")) !== 0)
        throw Error("Cancel activated work");
      await click("periodic.create");
      await input("input[maxlength]", "Fans");
      await fillWork("Clean ceiling fans");
      await shot("nth-rule-draft-" + lang + "-" + width);
      await click("periodic.publish");
      await wait("window.qaPeriodic().length===1");
      await shot("published-nth-" + lang + "-" + width);
      await click("periodic.edit");
      await input("input[maxlength]", "Fans updated");
      await evaluate("window.qaPeriodicStale=true");
      await click("periodic.publish");
      await wait('!!document.querySelector("[role=alert]")');
      if (
        (await evaluate('document.querySelector("input[maxlength]").value')) !==
        "Fans updated"
      )
        throw Error("Lost stale draft");
      await shot("stale-periodic-draft-" + lang + "-" + width);
      await evaluate("window.qaPeriodicStale=false");
      await click("common.cancel");
      await click("periodic.edit");
      await input("input[maxlength]", "Fans revised");
      await click("periodic.publish");
      await wait('window.qaPeriodic()[0].name==="Fans revised"');
      await click("periodic.create");
      await input("input[maxlength]", "Rotation");
      await input("select", "rotation");
      await fillWork("Baseboards", 0);
      await fillWork("Vents", 1);
      await click("periodic.publish");
      await wait("window.qaPeriodic().length===2");
      await shot("published-rotation-" + lang + "-" + width);
      await click("periodic.create");
      await input("input[maxlength]", "Monthly detail");
      await input("select", "monthly");
      await fillWork("Inspect vents");
      await click("periodic.publish");
      await wait("window.qaPeriodic().length===3");
      await shot("published-monthly-" + lang + "-" + width);
      await click("periodic.edit");
      await evaluate('document.querySelector("input[type=checkbox]").click()');
      await click("periodic.publish");
      await wait("window.qaPeriodic()[0].enabled===false");
      await shot("disabled-retained-history-" + lang + "-" + width);
      await click("residential.jobs");
      await wait(
        'Array.from(document.querySelectorAll("a")).some(a=>a.textContent===window.qaText("residential.openJob"))',
      );
      await evaluate(
        'Array.from(document.querySelectorAll("a")).find(a=>a.textContent===window.qaText("residential.openJob")).click()',
      );
      await click("jobRequirements.viewSaved");
      await wait('document.body.innerText.includes("Clean ceiling fans")');
      await shot("frozen-periodic-checklist-" + lang + "-" + width);
      await evaluate('localStorage.removeItem("scrubadub_form_job")');
      await send("Page.navigate", {
        url:
          origin +
          "/checklist-qa?view=worker&addons=1&references=1&lang=" +
          lang,
      });
      await wait('!!document.querySelector("[role=switch]")');
      await evaluate('document.querySelector("[role=switch]").click()');
      await wait(
        'Array.from(document.querySelectorAll("h2")).some(h=>h.textContent.includes("Fans"))',
      );
      await evaluate(
        '(()=>{const h=Array.from(document.querySelectorAll("h2")).find(h=>h.textContent.includes("Fans"));const b=Array.from(h.parentElement.querySelectorAll("button")).find(b=>b.textContent.includes(window.qaText("fastMode.confirmSection").split("{{section}}")[0]));b.click();h.scrollIntoView({block:"center"});})()',
      );
      await wait('window.qaConfirmed?.sectionKey==="periodic:fixture:work"');
      if (
        await evaluate(
          '!!window.qaReferenceReads||!!document.querySelector("[role=dialog]")',
        )
      )
        throw Error("Periodic Fast Mode required viewing");
      if (
        !(await evaluate(
          'document.body.innerText.includes(window.qaText("checklists.photoNeeded"))',
        ))
      )
        throw Error("Missing evidence warning");
      await shot("worker-periodic-fast-mode-" + lang + "-" + width);
      results.push({
        lang,
        width,
        synthetic: true,
        ordinaryRecurrence: true,
        nth: true,
        rotation: true,
        monthly: true,
        edit: true,
        staleDraft: true,
        cancel: true,
        frozenPreview: true,
        disabledHistory: true,
        oneTapFastMode: true,
        requiredPhotoStillMissing: true,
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
          "Actual recurring/periodic editor/preview/worker components with local synthetic Convex/auth fixtures. Independent real-handler tests cover transactions, permissions, eligibility and captures. No deployment or production writes.",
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

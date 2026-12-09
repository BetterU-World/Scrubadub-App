import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/quality-inspections"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts =
    process.env.SCRUB_BROWSER_ARTIFACTS ??
    path.join(repo, "artifacts/sev2-10-browser");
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
            res.end(
              JSON.stringify({
                storageId: "fixture-photo-" + crypto.randomUUID(),
              }),
            );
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
  const dimensions = await evaluate(
    "({width:innerWidth,height:document.documentElement.scrollHeight})",
  );
  const image = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: {
      x: 0,
      y: 0,
      width: dimensions.width,
      height: dimensions.height,
      scale: 1,
    },
  });
  await writeFile(
    path.join(artifacts, `${name}.png`),
    Buffer.from(image.data, "base64"),
  );
};

const input = async (selector, value) =>
  evaluate(
    "(()=>{const e=document.querySelector(" +
      JSON.stringify(selector) +
      ');if(!e)throw Error("Missing input");Object.getOwnPropertyDescriptor(e.tagName==="SELECT"?HTMLSelectElement.prototype:e.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,"value").set.call(e,' +
      JSON.stringify(value) +
      ');e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}));})()',
  );
const confirmations = [];
socket.addEventListener("message", async (event) => {
  const m = JSON.parse(String(event.data));
  if (m.method === "Page.javascriptDialogOpening") {
    confirmations.push(m.params.message);
    await send("Page.handleJavaScriptDialog", { accept: true });
  }
});
const actor = async (name) => {
  await evaluate(`window.qaActor(${JSON.stringify(name)})`);
  await new Promise((r) => setTimeout(r, 150));
};

const upload = async (selector) => {
  const doc = await send("DOM.getDocument");
  const found = await send("DOM.querySelector", {
    nodeId: doc.root.nodeId,
    selector,
  });
  if (!found.nodeId) throw Error("Missing upload input " + selector);
  await send("DOM.setFileInputFiles", {
    nodeId: found.nodeId,
    files: [
      path.join(repo, "scripts/fixtures/checklist-library/reference-a.png"),
    ],
  });
};
try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  for (const lang of ["en", "es"])
    for (const width of [375, 1280]) {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width === 375,
      });
      await send("Page.navigate", {
        url: origin + "/checklist-qa?lang=" + lang + "&case=" + width,
      });
      await wait(
        "Boolean(window.qaState && document.querySelector('[data-quality-panel]'))",
      );
      const suffix = lang + "-" + width,
        originalEvidence = await evaluate(
          "JSON.stringify(window.qaState().execution)",
        );
      await click("quality.begin");
      await wait("window.qaState().assessments.length===1");
      await click("quality.criterion");
      await input(
        "[data-criterion=residue] textarea",
        "My unsaved observation — preserve during conflict",
      );
      await evaluate("window.qaConcurrent()");
      await wait(
        "document.body.innerText.includes(window.qaText('quality.conflictHelp'))",
      );
      if (
        (await evaluate(
          "document.querySelector('[data-criterion=residue] textarea').value",
        )) !== "My unsaved observation — preserve during conflict"
      )
        throw Error("Unsaved draft replaced");
      await click("quality.inspectLatest");
      await shot("conflict-" + suffix);
      await click("quality.reload");
      await input(
        "[data-criterion=residue] textarea",
        "Visible residue remains on the fixtures.",
      );
      await evaluate(
        `(()=>{const e=document.querySelectorAll('[data-criterion=residue] textarea')[1];Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Verified the residue independently');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
      await click("quality.save");
      await wait(
        "!document.querySelector('[data-criterion=residue] textarea')",
      );
      await click("quality.criterion");
      await upload("[data-criterion=supplies] input[type=file]");
      await wait(
        "!Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes(window.qaText('quality.saving')))",
      );
      await click("quality.save");
      await wait("window.qaState().assessments[0].formal.results.length===2");
      await click("quality.finalize");
      await wait("window.qaState().assessments[0].formal.state==='finalized'");
      await evaluate(
        "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.startsWith(window.qaText('quality.viewEvidence'))).click()",
      );
      await shot("failed-evidence-" + suffix);
      await actor("owner");
      await click("quality.changes");
      await shot("reviewer-history-" + suffix);
      await evaluate("window.qaStatus('rework_requested')");
      await wait(
        "document.body.innerText.includes(window.qaText('quality.eligibleHelp'))",
      );
      await shot("rework-boundary-" + suffix);
      await evaluate("window.qaStatus('submitted')");
      await click("quality.reopen");
      await actor("manager");
      await click("quality.next");
      await wait("window.qaState().assessments.length===2");
      await click("quality.criterion");
      await click("quality.save");
      await wait("window.qaState().assessments[0].formal.results.length===1");
      await click("quality.criterion");
      await upload("[data-criterion=supplies] input[type=file]");
      await wait(
        "!document.querySelector('[data-criterion=supplies] fieldset').disabled",
      );
      await click("quality.save");
      await wait("window.qaState().assessments[0].formal.results.length===2");
      await click("quality.finalize");
      await wait("window.qaState().assessments[0].formal.outcome==='passed'");
      await evaluate(
        "Array.from(document.querySelectorAll('summary')).find(s=>s.textContent===window.qaText('quality.history')).click()",
      );
      await shot("reinspection-" + suffix);
      if (
        (await evaluate("JSON.stringify(window.qaState().execution)")) !==
        originalEvidence
      )
        throw Error("Cleaner evidence changed");
      await actor("worker");
      await wait("!document.querySelector('[data-quality-panel]')");
      if (
        !(await evaluate("Boolean(document.querySelector('[data-execution]'))"))
      )
        throw Error("Ordinary execution absent");
      await shot("worker-boundary-" + suffix);
      await actor("owner");
      await evaluate("window.qaMode('company')");
      await wait("Boolean(document.querySelector('[data-quality-standards]'))");
      await shot("standards-" + suffix);
      await click("quality.newStandard");
      await wait("Boolean(document.querySelector('input[maxlength]'))");
      await input("input[maxlength]", "Synthetic inspection standard");
      await evaluate(
        `(()=>{const all=document.querySelectorAll('input[maxlength]');if(!all[1])throw Error('Missing section name');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(all[1],'Presentation');all[1].dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
      await input(
        "textarea[maxlength]",
        "Presentation matches the property standard",
      );
      await shot("standard-builder-" + suffix);
      await click("checklists.save");
      await wait("Boolean(document.querySelector('[data-quality-standards]'))");
      await evaluate("window.qaMode('property')");
      await wait("Boolean(document.querySelector('[data-quality-standards]'))");
      if (
        !(await evaluate(
          "document.body.innerText.includes(window.qaText('quality.propertyType')) && !document.body.innerText.includes('checklists.propertyTypes')",
        ))
      )
        throw Error("Property type label is not localized");
      await shot("property-standards-" + suffix);
      await evaluate("window.qaArchiveProperty()");
      await wait(
        "Array.from(document.querySelectorAll('button')).filter(b=>b.textContent===window.qaText('quality.bind')||b.textContent===window.qaText('quality.propertyCopy')).every(b=>b.disabled)",
      );
      if (
        !(await evaluate(
          "Array.from(document.querySelectorAll('button')).some(b=>b.textContent===window.qaText('checklists.preview')&&!b.disabled)",
        ))
      )
        throw Error("Archived property preview unavailable");
      await shot("archived-property-" + suffix);
      results.push({
        lang,
        width,
        draftPreserved: true,
        scopedEvidence: true,
        failedFinding: true,
        history: true,
        reworkBoundary: true,
        reinspection: true,
        workerDenied: true,
        cleanerEvidenceUnchanged: true,
        configuration: true,
        archivedPropertyReadOnly: true,
        localizedPropertyType: true,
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
        screenshots: results.length * 10,
        confirmations,
        failures,
        blocked,
        context:
          "Actual QualityInspectionPanel, QualityStandardsPanel and ChecklistEditor with clearly synthetic local auth/Convex fixtures. Rework status transitions in the browser fixture are simulated; the real requestRework handler, eligibility, tenant, subscription, evidence and concurrency boundaries are separately tested against the registered backend handlers. No live backend or production writes.",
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

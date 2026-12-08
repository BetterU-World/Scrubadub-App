import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/collaborative-execution"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts =
    process.env.SCRUB_BROWSER_ARTIFACTS ??
    path.join(repo, "artifacts/sev2-08-browser");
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
const task = async (index) =>
  evaluate(
    `Array.from(document.querySelectorAll('button')).find(b=>b.getAttribute('aria-label')===window.qaState().items[${index}].itemName).click()`,
  );
const open = async (index = 0) => {
  await evaluate(
    `(()=>{const s=Array.from(document.querySelectorAll('summary')).filter(s=>s.textContent.includes(window.qaText('collaboration.details',{count:window.qaState().items[${index}].contributionCount??0})))[0];if(!s)throw Error('Missing contribution disclosure');if(!s.parentElement.open)s.click();})()`,
  );
  await wait(
    'document.body.innerText.includes(window.qaText("collaboration.addNote"))||document.body.innerText.includes(window.qaText("collaboration.reviewer"))',
  );
};
const text = async (value, index = 0) =>
  evaluate(
    `(()=>{const el=document.querySelectorAll('form textarea')[${index}];if(!el)throw Error('Missing textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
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
const inspect = async (name) => {
  await evaluate(
    `(()=>{const form=document.querySelector('form');const error=document.querySelector('[role=alert]');const target=error??form??Array.from(document.querySelectorAll('details')).find(d=>d.open);target?.scrollIntoView({block:'start'});})()`,
  );
  await new Promise((r) => setTimeout(r, 80));
  await shot(name);
};
const entryAction = async (note, key) =>
  evaluate(
    `(()=>{const article=Array.from(document.querySelectorAll('article')).find(a=>a.textContent.includes(${JSON.stringify(note)}));const button=Array.from(article?.querySelectorAll('button')??[]).find(b=>b.textContent===window.qaText(${JSON.stringify(key)}));if(!button)throw Error('Missing contribution action');button.click()})()`,
  );
try {
  await send("Page.enable");
  await send("Page.bringToFront");
  await send("Runtime.enable");
  await send("DOM.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  for (const lang of ["en", "es"])
    for (const width of [375, 1280]) {
      const suffix = lang + "-" + width;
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
        '!!window.qaState && !!window.qaText && !!document.querySelector("button[aria-pressed]")',
      );
      await task(0);
      await wait("window.qaState().items[0].completed");
      await open();
      await click("collaboration.addNote");
      await text("Avery kitchen note");
      await click("common.save");
      await wait('!document.querySelector("form")');
      await inspect("worker-a-note-" + suffix);
      await actor("B");
      await wait(
        'document.querySelector("button[aria-pressed=true]")?.disabled===true',
      );
      await evaluate('document.querySelector("button[role=switch]").click()');
      await wait(
        'Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()===window.qaText("fastMode.confirmSection",{section:"Bathroom"}))',
      );
      await evaluate(
        'Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()===window.qaText("fastMode.confirmSection",{section:"Bathroom"})).click()',
      );
      await wait("window.qaState().items[1].completed");
      if (
        !(await evaluate(
          'window.qaState().items[0].completionConfirmation.confirmedById==="A"',
        ))
      )
        throw Error("Fast Mode transferred peer attribution");
      await click("jobCompletion.review");
      await wait(
        'Array.from(document.querySelectorAll("button")).some(b=>b.textContent===window.qaText("jobCompletion.submit"))',
      );
      await evaluate(
        'document.querySelector("fieldset input[type=checkbox]").click()',
      );
      if (
        !(await evaluate(
          'Array.from(document.querySelectorAll("button")).find(b=>b.textContent===window.qaText("jobCompletion.submit")).disabled',
        ))
      )
        throw Error("Missing-photo submission enabled");
      await inspect("evidence-required-" + suffix);
      await evaluate(
        'Array.from(document.querySelectorAll("button")).find(b=>b.getAttribute("aria-label")===window.qaText("jobCompletion.backToChecklist")).click()',
      );
      await actor("A");
      await upload("input[type=file][aria-label]");
      await wait('window.qaState().entries.some(e=>e.kind==="photo")');
      await open();
      await inspect("worker-a-evidence-" + suffix);
      await actor("B");
      await open();
      await click("collaboration.addNote");
      await text("Riley independent note");
      await click("common.save");
      await wait('!document.querySelector("form")');
      await click("collaboration.addPhoto");
      await upload("form input[type=file]");
      await click("common.save");
      await wait(
        'window.qaState().entries.filter(e=>e.kind==="photo").length===2',
      );
      if (
        !(await evaluate(
          'window.qaState().entries.some(e=>e.authorId==="A"&&e.kind==="photo")',
        ))
      )
        throw Error("Peer photo lost");
      await inspect("worker-b-independent-" + suffix);
      await actor("A");
      await open();
      await entryAction("Avery kitchen note", "collaboration.editOwn");
      await text("Avery unsaved correction");
      await evaluate("window.qaExternalReview()");
      await wait('document.body.innerText.includes("Newer reviewer note")');
      await click("common.save");
      await wait('!!document.querySelector("form [role=alert]")');
      if (
        !(await evaluate(
          'document.querySelector("form textarea").value==="Avery unsaved correction"',
        ))
      )
        throw Error("Conflict discarded draft");
      await inspect("conflict-draft-" + suffix);
      await click("collaboration.reload");
      await wait('!document.querySelector("form")');
      await actor("owner");
      await open();
      await entryAction("Newer reviewer note", "collaboration.correct");
      await text("Reviewer verified kitchen note");
      await text("Verified with both contributors", 1);
      await click("common.save");
      await wait('!document.querySelector("form")');
      await click("collaboration.history");
      await inspect("reviewer-note-history-" + suffix);
      await evaluate(
        'Array.from(document.querySelectorAll("summary")).find(s=>s.textContent===window.qaText("collaboration.reviewer")).click()',
      );
      await click("collaboration.correctCompletion");
      await text("Kitchen requires another check");
      await click("common.save");
      await wait("!window.qaState().items[0].completed");
      await inspect("reviewer-completion-" + suffix);
      await actor("B");
      await task(0);
      await wait(
        'window.qaState().items[0].completionConfirmation.confirmedById==="B"',
      );
      await evaluate("window.qaRevoke()");
      await actor("A");
      await wait(
        'document.body.innerText.includes(window.qaText("jobs.executionUnavailable"))',
      );
      await inspect("revoked-" + suffix);
      await actor("B");
      await open();
      if (
        !(await evaluate(
          'document.body.innerText.includes("Avery")&&document.body.innerText.includes("Reviewer verified kitchen note")',
        ))
      )
        throw Error("Former contribution hidden");
      await click("collaboration.history");
      await inspect("former-contributor-history-" + suffix);
      await click("jobCompletion.review");
      await wait('!!document.querySelector("fieldset input[type=checkbox]")');
      await evaluate(
        'document.querySelector("fieldset input[type=checkbox]").click()',
      );
      await inspect("canonical-review-" + suffix);
      await click("jobCompletion.submit");
      await wait('window.qaState().job.status==="submitted"');
      await inspect("canonical-submitted-" + suffix);
      results.push({
        lang,
        width,
        simulatedWorkers: 2,
        canonicalJob: true,
        independentNotes: true,
        independentPhotos: true,
        fastModePreservedAttribution: true,
        missingEvidenceBlocked: true,
        staleDraftPreserved: true,
        reviewerReason: true,
        correctionHistory: true,
        revokedEditing: true,
        formerAttributionRetained: true,
        canonicalSubmission: true,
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
        screenshots: results.length * 11,
        confirmations,
        failures,
        blocked,
        context:
          "Actual CleaningFormPage, task details/contribution and reviewer components. Local synthetic auth/Convex fixtures simulate two authorized workers and a reviewer on one canonical job. Independent real-handler tests prove backend ownership, transactions, media binding, tenant isolation and financial preservation. No production writes or deployment.",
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

import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo = process.cwd(),
  root = path.join(repo, "packages/frontend"),
  fixture = path.join(repo, "scripts/fixtures/checklist-library"),
  chrome =
    process.env.SCRUB_CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
  artifacts = path.join(repo, "artifacts/sev2-02b-browser");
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
          if (req.url === "/fixture-upload") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ storageId: "fixture-photo" })); return; }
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
const profile = await mkdtemp(
  path.join(os.tmpdir(), "scrub-sev2-checklist-"),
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
const click = key => evaluate(`(()=>{const text=window.qaText(${JSON.stringify(key)});const button=Array.from(document.querySelectorAll('button')).find(item=>item.textContent.trim()===text);if(!button)throw Error('Button not found: '+text);button.click()})()`);
const shot = async name => {
  const overflow = await evaluate('document.documentElement.scrollWidth>innerWidth');
  if(overflow) throw Error(`Horizontal overflow: ${name}`);
  const image = await send('Page.captureScreenshot', {format:'png'});
  await writeFile(path.join(artifacts,`${name}.png`),Buffer.from(image.data,'base64'));
};
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  for(const lang of ['en','es']) for(const width of [375,1280]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<600});
    await send('Page.navigate',{url:origin+`/checklist-qa?lang=${lang}&view=property`});
    await wait('!!window.qaPropertyState&&document.body.innerText.includes(window.qaText("propertyStandards.title"))');
    await click('checklists.preview'); await wait('document.body.innerText.includes("Wipe kitchen countertops")');
    await shot(`property-inherited-${lang}-${width}`);
    await click('checklists.customize'); await wait('!!document.querySelector("textarea")');
    if(await evaluate('!!window.qaPropertyState().propertyCopy'))throw Error('Opening editor persisted customization');
    await evaluate(`(()=>{const input=document.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Harbor independent standard');input.dispatchEvent(new Event('input',{bubbles:true}));const task=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(task,'Property task edited');task.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await click('checklists.addTask');
    await evaluate(`(()=>{const task=Array.from(document.querySelectorAll('textarea')).find(item=>item.placeholder===window.qaText('checklists.taskPlaceholder')&&!item.value);Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(task,'Property added task');task.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await shot(`property-editor-${lang}-${width}`);
    await click('checklists.save'); await wait('!!window.qaPropertySaved');
    if((await evaluate('window.qaPropertyState().companyOriginal.sections[0].tasks[0].label'))!=='Wipe kitchen countertops')throw Error('Source company modified');
    await click('checklists.edit');await wait('document.querySelector("input")?.value==="Harbor independent standard"');
    if(!(await evaluate('Array.from(document.querySelectorAll("textarea")).some(item=>item.value==="Property added task")')))throw Error('Saved task not reopened');
    await click('common.cancel');await wait('!document.querySelector("textarea")');
    await shot(`property-saved-${lang}-${width}`);
    await click('propertyStandards.reset');await wait('!!document.querySelector("[role=dialog]")');
    await evaluate(`Array.from(document.querySelectorAll('[role=dialog] button')).find(item=>item.textContent.trim()===window.qaText('propertyStandards.reset')).click()`);await wait('!!window.qaPropertyReset');
    if(await evaluate('!!window.qaPropertyState().propertyCopy'))throw Error('Reset did not restore inheritance');
    await evaluate('document.getElementById("scheduled-requirements").scrollIntoView()');
    await click('jobRequirements.viewSaved');await wait('document.body.innerText.includes("Saved job requirement")');
    await shot(`job-saved-${lang}-${width}`);
    await click('jobRequirements.reviewUpdate');await click('jobRequirements.update');await wait('!!document.querySelector("[role=dialog]")');
    await evaluate(`Array.from(document.querySelectorAll('[role=dialog] button')).find(item=>item.textContent.trim()===window.qaText('jobRequirements.update')).click()`);await wait('!!window.qaRequirementsRefreshed');
    await shot(`job-refreshed-${lang}-${width}`);
    await click('jobRequirements.reviewUpdate');await click('jobRequirements.update');await wait('!!document.querySelector("[role=dialog]")');
    await evaluate('window.qaMakeRefreshStale()');
    await evaluate(`Array.from(document.querySelectorAll('[role=dialog] button')).find(item=>item.textContent.trim()===window.qaText('jobRequirements.update')).click()`);await wait('document.body.innerText.includes(window.qaText("jobRequirements.changed"))');
    await shot(`job-stale-${lang}-${width}`);
    results.push({lang,width,propertyPreview:true,openDoesNotPersist:true,editAddSaveReopen:true,sourceUnchanged:true,resetFallback:true,savedJobPreview:true,eligibleRefresh:true,staleEligibility:true,noHorizontalOverflow:true});
  }
  if(failures.length||blocked.length)throw Error(JSON.stringify({failures,blocked}));
  await writeFile(path.join(artifacts,'results.json'),JSON.stringify({cases:results,failures,blocked,context:'Actual property/editor/job components in isolated Vite/Chrome with synthetic local Convex/auth fixtures. No live backend or production data. Backend contracts are separately tested with convex-test.'},null,2));
  console.log({cases:results.length,artifacts,failures,blocked});
} finally { socket.close(); child.kill(); await server.close(); }

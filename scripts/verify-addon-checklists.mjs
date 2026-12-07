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
  artifacts = process.env.SCRUB_BROWSER_ARTIFACTS ?? path.join(repo, "artifacts/sev2-04-browser");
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
const openTaskReferences=async()=>{await evaluate('(()=>{const outer=Array.from(document.querySelectorAll("details")).find(d=>d.querySelector("summary")?.textContent===window.qaText("checklists.taskSettings"));outer.open=true;const inner=Array.from(outer.querySelectorAll("details")).find(d=>d.querySelector("summary")?.textContent.includes(window.qaText("referencePhotos.optional")));inner.open=true;inner.dispatchEvent(new Event("toggle"));inner.scrollIntoView({block:"center"});})()');await wait('!!document.querySelector("input[type=file]")');};
try{
 await send('Page.enable');await send('Runtime.enable');await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 for(const lang of ['en','es'])for(const width of [375,1280]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<600});
  await send('Page.navigate',{url:origin+'/checklist-qa?addons=1&view=addons&lang='+lang});
  await wait('!!window.qaText&&document.body.innerText.includes("Oven cleaning")');
  await shot('unconfigured-catalog-'+lang+'-'+width);
  await evaluate('(()=>{const d=Array.from(document.querySelectorAll("details")).find(d=>d.querySelector("summary")?.textContent.includes(window.qaText("addonChecklists.optional")));d.open=true;d.dispatchEvent(new Event("toggle"));})()');
  await wait('Array.from(document.querySelectorAll("button")).some(b=>b.textContent===window.qaText("checklists.create"))');
  await click('checklists.create');await wait('!!document.querySelector("textarea")');await click('common.cancel');
  if(await evaluate('!!window.qaMiniSaved'))throw Error('Cancel activated mini checklist');
  await click('checklists.create');await wait('!!document.querySelector("textarea")');
  await evaluate('(()=>{const e=document.querySelector("textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,"Clean oven racks");e.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await openTaskReferences();const {root:dom}=await send('DOM.getDocument',{depth:-1});const {nodeId}=await send('DOM.querySelector',{nodeId:dom.nodeId,selector:'input[type=file]'});
  await send('DOM.setFileInputFiles',{nodeId,files:[path.join(fixture,'reference-a.png')]});await wait('!!window.qaReferenceFinish');
  await shot('mini-editor-reference-'+lang+'-'+width);await click('checklists.save');await wait('!!window.qaMiniSaved');
  if((await evaluate('window.qaMiniSaved.content.purpose'))!=='add_on')throw Error('Wrong checklist purpose');
  await shot('configured-addon-'+lang+'-'+width);await click('checklists.edit');await wait('!!document.querySelector("textarea")');await openTaskReferences();
  await evaluate('Array.from(document.querySelectorAll("button[aria-expanded]")).find(b=>b.textContent.includes(window.qaText("referencePhotos.title").split("(")[0])).click()');
  await wait('window.qaReferenceReads.some(r=>r.context.kind==="configuration"&&!!r.context.revisionId)');await shot('edit-saved-mini-reference-'+lang+'-'+width);await click('common.cancel');
  await send('Page.navigate',{url:origin+'/checklist-qa?addons=1&references=1&view=property&lang='+lang});await wait('!!window.qaSavedAddons');await click('jobRequirements.viewSaved');await wait('document.body.innerText.includes("Clean oven racks")&&document.body.innerText.includes("Clean interior glass")');
  if((await evaluate('window.qaSavedAddons().filter(s=>s.addOn).length'))!==2)throw Error('Expected two captured add-ons');
  await evaluate('document.getElementById("scheduled-requirements").scrollIntoView()');await shot('saved-multiple-addons-'+lang+'-'+width);
  await evaluate('window.qaChangeAddon()');if((await evaluate('window.qaSavedAddons().some(s=>s.tasks.some(t=>t.label==="New catalog task only"))')))throw Error('Catalog edit rewrote saved requirements');
  await click('jobRequirements.reviewUpdate');await evaluate('Array.from(document.getElementById("scheduled-requirements").querySelectorAll("details")).find(d=>d.querySelector("summary")?.textContent===window.qaText("checklists.preview")).open=true');await wait('document.body.innerText.includes("New catalog task only")');await shot('historical-current-addons-'+lang+'-'+width);
  await evaluate('localStorage.removeItem("scrubadub_form_job")');await send('Page.navigate',{url:origin+'/checklist-qa?addons=1&references=1&view=worker&lang='+lang});await wait('!!document.querySelector("[role=switch]")');
  await evaluate('document.querySelector("[role=switch]").click()');
  await wait('Array.from(document.querySelectorAll("h2")).some(h=>h.textContent.includes("Oven cleaning"))');
  await evaluate('(()=>{const h=Array.from(document.querySelectorAll("h2")).find(h=>h.textContent.includes("Oven cleaning"));const b=Array.from(h.parentElement.querySelectorAll("button")).find(b=>b.textContent.includes(window.qaText("fastMode.confirmSection").split("{{section}}")[0]));b.click();h.scrollIntoView({block:"center"});})()');
  await wait('window.qaConfirmed?.sectionKey==="addon:oven:section"');if(await evaluate('!!window.qaReferenceReads||!!document.querySelector("[role=dialog]")'))throw Error('Mini Fast Mode added a mandatory view/tap');
  if(!(await evaluate('document.body.innerText.includes(window.qaText("checklists.photoNeeded"))')))throw Error('Missing add-on photo warning');
  await shot('worker-addon-fast-mode-evidence-'+lang+'-'+width);
  await evaluate('(()=>{const h=Array.from(document.querySelectorAll("h2")).find(h=>h.textContent.includes("Oven cleaning"));Array.from(h.parentElement.querySelectorAll("button[aria-expanded]")).find(b=>b.textContent.includes(window.qaText("referencePhotos.title").split("(")[0])).click();})()');
  await wait('!!document.querySelector("img")');await evaluate('document.querySelector("img").closest("button").click()');await wait('!!document.querySelector("[role=dialog] img")');await shot('worker-addon-reference-'+lang+'-'+width);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});await wait('!document.querySelector("[role=dialog]")');
  results.push({lang,width,cancelDoesNotActivate:true,explicitPublication:true,referenceMembership:true,savedMultipleAddons:true,historyFrozen:true,currentPreviewComposed:true,oneForm:true,miniFastModeOneTap:true,requiredPhotoStillMissing:true,noMandatoryViewing:true,noOverflow:true});
 }
 if(failures.length||blocked.length)throw Error(JSON.stringify({failures,blocked}));await writeFile(path.join(artifacts,'results.json'),JSON.stringify({cases:results,failures,blocked,context:'Actual catalog/editor/preview/worker components, local synthetic auth/Convex/PNG fixtures. No live backend, deployment or production writes. Backend authorization and captures are independently tested with convex-test real handlers.'},null,2));console.log({cases:results.length,artifacts,failures,blocked});
}finally{socket.close();child.kill();await server.close();}

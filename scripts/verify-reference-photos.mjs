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
  artifacts = process.env.SCRUB_BROWSER_ARTIFACTS ?? path.join(repo, "artifacts/sev2-03-browser");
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
const openReferences = async () => {
  await evaluate('(()=>{const outer=Array.from(document.querySelectorAll("details")).find(item=>item.querySelector("summary")?.textContent===window.qaText("checklists.taskSettings"));outer.open=true;const inner=Array.from(outer.querySelectorAll("details")).find(item=>item.querySelector("summary")?.textContent.includes(window.qaText("referencePhotos.optional")));inner.open=true;inner.dispatchEvent(new Event("toggle"));inner.scrollIntoView({block:"center"});})()');
  await wait('!!document.querySelector("input[type=file]")');
};
const openGallery = async (selector='document') => evaluate('(()=>{const scope='+selector+';const button=Array.from(scope.querySelectorAll("button")).find(item=>item.getAttribute("aria-expanded")!==null&&item.textContent.includes(window.qaText("referencePhotos.title",{count:2}).split("(")[0]));if(!button)throw Error("Reference affordance missing");button.click()})()');
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  for (const lang of ['en','es']) for (const width of [375,1280]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<600});
    await send('Page.navigate',{url:origin+'/checklist-qa?references=1&lang='+lang});
    await wait('!!window.qaText&&document.querySelectorAll("h1").length>0');
    await click('checklists.edit'); await wait('!!document.querySelector("textarea")'); await openReferences();
    // The most recent library entry has the same synthetic references; actual device input uploads through real controls.
    const {root:dom}=await send('DOM.getDocument',{depth:-1});
    const {nodeId}=await send('DOM.querySelector',{nodeId:dom.nodeId,selector:'input[type=file]'});
    await send('DOM.setFileInputFiles',{nodeId,files:[path.join(fixture,'reference-a.png')]});
    await wait('!!window.qaReferenceFinish&&document.querySelectorAll("img").length===3');
    await evaluate('document.querySelector("input[type=file]").closest("label").scrollIntoView({block:"center"})');
    await shot('company-reference-controls-'+lang+'-'+width);
    // Remove uploaded association, upload again, then deliberately save.
    await evaluate('Array.from(document.querySelectorAll("button")).filter(item=>item.textContent.trim()===window.qaText("referencePhotos.remove")).at(-1).click()');
    await send('DOM.setFileInputFiles',{nodeId,files:[path.join(fixture,'reference-a.png')]});
    await wait('document.querySelectorAll("img").length===3'); await click('checklists.save'); await wait('!!window.qaSaved');
    if ((await evaluate('window.qaSaved.content.sections[0].tasks[0].referencePhotoIds.length'))!==3) throw Error('Uploaded association not saved');
    await send('Page.navigate',{url:origin+'/checklist-qa?references=1&view=property&lang='+lang});
    await wait('!!window.qaPropertyState'); await click('checklists.customize'); await wait('!!document.querySelector("textarea")'); await openReferences();
    await openGallery(); await wait('document.querySelectorAll("img").length===2');
    await evaluate('Array.from(document.querySelectorAll("button")).find(item=>item.textContent.trim()===window.qaText("referencePhotos.remove")).click()');
    await shot('property-reference-customization-'+lang+'-'+width); await click('checklists.save'); await wait('!!window.qaPropertySaved');
    if ((await evaluate('window.qaPropertyState().companyOriginal.sections[0].tasks[0].referencePhotoIds.length'))!==2) throw Error('Property edit changed company references');
    if ((await evaluate('window.qaPropertyState().propertyCopy.sections[0].tasks[0].referencePhotoIds.length'))!==1) throw Error('Property removal not saved');
    await click('jobRequirements.viewSaved'); await wait('document.body.innerText.includes("Saved job requirement")');
    await openGallery('document.getElementById("scheduled-requirements")'); await wait('window.qaReferenceReads?.some(item=>item.context.kind==="job")');
    await evaluate('document.getElementById("scheduled-requirements").scrollIntoView()'); await shot('saved-job-reference-'+lang+'-'+width);
    await click('jobRequirements.reviewUpdate');
    await evaluate('(()=>{const scope=document.getElementById("scheduled-requirements");const buttons=Array.from(scope.querySelectorAll("button[aria-expanded]"));buttons.at(-1).click()})()');
    await wait('window.qaReferenceReads?.some(item=>item.context.kind==="configuration")');
    if(!(await evaluate('window.qaReferenceReads.some(item=>item.context.kind==="job"&&item.assetIds[0]==="reference-a")&&window.qaReferenceReads.some(item=>item.context.kind==="configuration"&&item.assetIds[0]==="reference-b")')))throw Error('Saved/current references not distinct');
    if(!(await evaluate('window.qaReferenceReads.filter(item=>item.context.kind==="configuration").every(item=>!!item.context.revisionId)')))throw Error('Configuration preview missing revision resource');
    await shot('saved-current-references-'+lang+'-'+width);
    await evaluate('localStorage.removeItem("scrubadub_form_job")');
    await send('Page.navigate',{url:origin+'/checklist-qa?references=1&view=worker&lang='+lang});
    await wait('!!document.querySelector("[role=switch]")');
    if(await evaluate('!!window.qaReferenceReads')) throw Error('Worker loaded references before optional viewing');
    await evaluate('document.querySelector("[role=switch]").click()');
    await wait('Array.from(document.querySelectorAll("button")).some(item=>item.textContent.includes(window.qaText("fastMode.confirmSection").split("{{section}}")[0]))');
    await evaluate('Array.from(document.querySelectorAll("button")).find(item=>item.textContent.includes(window.qaText("fastMode.confirmSection").split("{{section}}")[0])).click()');
    await wait('!!window.qaConfirmed?.sectionKey');
    if(await evaluate('!!window.qaReferenceReads||!!document.querySelector("[role=dialog]")')) throw Error('Fast Mode required image viewing or another tap');
    if(!(await evaluate('document.body.innerText.includes(window.qaText("checklists.photoNeeded"))'))) throw Error('Required evidence feedback missing');
    await shot('fast-mode-references-missing-evidence-'+lang+'-'+width);
    await openGallery(); await wait('document.querySelectorAll("img").length===2');
    await evaluate('document.querySelector("img").closest("button").click()');
    await wait('!!document.querySelector("[role=dialog] img")'); await shot('worker-reference-viewer-'+lang+'-'+width);
    await click('referencePhotos.next');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'}); await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
    await wait('!document.querySelector("[role=dialog]")');
    if(!(await evaluate('window.qaReferenceReads.every(item=>item.context.kind==="form")')))throw Error('Worker reference read lacked form context');
    results.push({lang,width,actualUpload:true,removeSave:true,propertyIndependent:true,savedAndCurrentContexts:true,workerLazyViewer:true,keyboardClose:true,fastModeOneTapWithoutViewing:true,requiredEvidenceStillMissing:true,noOverflow:true});
  }
  if(failures.length||blocked.length)throw Error(JSON.stringify({failures,blocked}));
  await writeFile(path.join(artifacts,'results.json'),JSON.stringify({cases:results,failures,blocked,context:'Actual SCRUB components in isolated local Vite/Chrome with synthetic auth/Convex handlers and local PNG fixtures. No deployed-environment test or production write. Real backend handlers tested independently with convex-test.'},null,2));
  console.log({cases:results.length,artifacts,failures,blocked});
} finally { socket.close();child.kill();await server.close(); }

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
  artifacts = path.join(repo, "artifacts/sev2-01b-browser");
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
    await send('Page.navigate',{url:origin+`/checklist-qa?lang=${lang}&case=${lang}${width}`});
    await wait('document.querySelectorAll("h1").length>0 && !!window.qaText');
    await shot(`library-${lang}-${width}`);
    await click('checklists.tabs.defaults');
    await evaluate(`(()=>{const input=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Harbor team');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await wait(`Array.from(document.querySelectorAll('select')[2].options).some(item=>item.textContent==='Harbor team standard') && !document.querySelectorAll('select')[2].disabled`);
    if(await evaluate('window.qaLoadMore===true')) throw Error('Default search depended on unrelated library pagination');
    await evaluate(`(()=>{const select=document.querySelectorAll('select')[2];select.value=Array.from(select.options).find(item=>item.textContent==='Harbor team standard').value;select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await click('checklists.saveDefault'); await wait('!!window.qaDefault?.definitionId');
    await shot(`default-search-${lang}-${width}`);
    await click('checklists.tabs.company');
    await click('checklists.create');
    await wait('!!document.querySelector("input[maxlength]")');
    await evaluate(`(()=>{const inputs=document.querySelectorAll('input[maxlength]');for(const [index,value] of [[0,'New company checklist'],[1,'Main room']]){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(inputs[index],value);inputs[index].dispatchEvent(new Event('input',{bubbles:true}));}const task=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(task,'Clean the working surfaces');task.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await click('checklists.save'); await wait('!!window.qaCreated');
    await click('checklists.loadMore'); await wait('window.qaLoadMore===true');
    await click('checklists.tabs.starters'); await shot(`starters-${lang}-${width}`);
    await click('checklists.customize');
    await wait('!!document.querySelector("input[maxlength]")');
    await evaluate(`(()=>{const input=document.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Harbor customized standard');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await click('checklists.save'); await wait('!!window.qaSaved');
    await click('checklists.preview'); await wait('!!document.querySelector("h1") && document.body.innerText.includes("Harbor customized standard")');
    await click('checklists.back');
    await click('checklists.archive'); await wait('!!document.querySelector("[role=dialog]")');
    await evaluate(`Array.from(document.querySelectorAll('[role=dialog] button')).find(item=>item.textContent.trim()===window.qaText('checklists.archive')).click()`);
    await wait('!document.querySelector("[role=dialog]")');
    await click('checklists.tabs.archived'); await click('checklists.restore');
    await click('checklists.tabs.company');
    await click('checklists.edit'); await wait('!!document.querySelector("input[maxlength]")');
    await shot(`editor-${lang}-${width}`);
    await evaluate(`(()=>{const details=Array.from(document.querySelectorAll('details')).find(item=>item.querySelector('summary').textContent===window.qaText('checklists.taskSettings'));details.open=true;details.scrollIntoView({block:'center'});const textarea=details.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(textarea,'Clean carefully; leave the surface dry.');textarea.dispatchEvent(new Event('input',{bubbles:true}));details.querySelectorAll('input[type=checkbox]')[1].click();})()`);
    await shot(`task-settings-${lang}-${width}`);
    await evaluate('window.qaConflict=true'); await click('checklists.save');
    await wait(`!!document.querySelector('[role=alert]')`);
    if(!(await evaluate(`Array.from(document.querySelectorAll('textarea')).some(item=>item.value.includes('Clean carefully'))`))) throw Error('Conflict lost draft');
    await click('checklists.inspectLatest');
    await wait(`!!document.querySelector('[aria-label="'+window.qaText('checklists.latestReadOnly')+'"]')`);
    if(!(await evaluate(`document.querySelector('[aria-label="'+window.qaText('checklists.latestReadOnly')+'"]').textContent.includes('Latest from another manager')`)))throw Error('Latest version not shown');
    await evaluate('document.querySelector("aside").scrollIntoView({block:"start"})');
    await shot(`conflict-recovery-${lang}-${width}`);
    await click('checklists.reloadLatest'); await wait('!!document.querySelector("[role=dialog]")');
    await evaluate(`Array.from(document.querySelectorAll('[role=dialog] button')).find(item=>item.textContent.trim()===window.qaText('common.cancel')).click()`);
    if(!(await evaluate(`Array.from(document.querySelectorAll('textarea')).some(item=>item.value.includes('Clean carefully'))`))) throw Error('Cancelled reload lost draft');
    await click('checklists.reloadLatest');
    await evaluate(`Array.from(document.querySelectorAll('[role=dialog] button')).find(item=>item.textContent.trim()===window.qaText('checklists.reloadLatest')).click()`);
    await wait(`document.querySelector('input').value==='Latest from another manager'`);
    await click('common.cancel');
    await click('checklists.tabs.defaults');
    await evaluate(`(()=>{const selects=document.querySelectorAll('select');selects[2].value=selects[2].options[1].value;selects[2].dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await click('checklists.saveDefault'); await wait('!!window.qaDefault?.definitionId');
    await shot(`defaults-${lang}-${width}`);
    await evaluate('localStorage.removeItem("scrubadub_form_job")');
    await send('Page.navigate',{url:origin+`/checklist-qa?lang=${lang}&view=worker`});
    await wait('!!document.querySelector("[role=switch]")');
    await evaluate('document.querySelector("[role=switch]").click()');
    await wait(`Array.from(document.querySelectorAll('button')).some(item=>item.textContent.includes(window.qaText('fastMode.confirmSection').split('{{section}}')[0]))`);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(item=>item.textContent.includes(window.qaText('fastMode.confirmSection').split('{{section}}')[0])).click()`);
    await wait('!!window.qaConfirmed?.sectionKey');
    if(!(await evaluate('document.body.innerText.includes(window.qaText("checklists.photoNeeded"))'))) throw Error('Required photo feedback missing');
    if((await evaluate('Array.from(document.querySelectorAll("h2")).filter(item=>item.textContent==="Kitchen").length'))!==2) throw Error('Duplicate sections merged');
    await shot(`fast-mode-${lang}-${width}`);
    await evaluate('localStorage.removeItem("scrubadub_form_job")');
    await send('Page.navigate',{url:origin+`/checklist-qa?lang=${lang}&view=worker&checklist=system`});
    await wait('!!document.querySelector("[role=switch]")');
    await evaluate('document.querySelector("[role=switch]").click()');
    await wait(`Array.from(document.querySelectorAll('button')).some(item=>item.textContent.includes(window.qaText('fastMode.confirmSection').split('{{section}}')[0]))`);
    const systemState = await evaluate(`(()=>{const buttons=Array.from(document.querySelectorAll('button')).filter(item=>item.textContent.includes(window.qaText('fastMode.confirmSection').split('{{section}}')[0]));return {count:buttons.length,disabled:buttons.filter(item=>item.disabled).length,dialog:!!document.querySelector('[role=dialog]')};})()`);
    if(systemState.count<2||systemState.disabled||systemState.dialog) throw Error('Ordinary system Fast Mode disabled or adds confirmation dialog');
    await evaluate(`Array.from(document.querySelectorAll('button')).find(item=>item.textContent.includes(window.qaText('fastMode.confirmSection').split('{{section}}')[0])).click()`);
    await wait('window.qaConfirmed?.sectionKey==="system-section-0"');
    if((await evaluate('!!document.querySelector("[role=dialog]")'))) throw Error('System Fast Mode requires extra tap');
    if(!(await evaluate(`Array.from(document.querySelectorAll('button')).some(item=>!item.disabled&&item.textContent.includes(window.qaText('fastMode.confirmSection').split('{{section}}')[0]))`))) throw Error('System confirmation affected other sections');
    await shot(`system-fast-mode-${lang}-${width}`);
    results.push({lang,width,library:true,createFromScratch:true,preview:true,archiveRestore:true,starterCustomization:true,pagination:true,editor:true,advancedSettings:true,conflictDraftRetained:true,discardGuard:true,defaultSelection:true,independentDefaultSearch:true,latestInspection:true,confirmedReload:true,draftPreservedOnReloadCancel:true,workerMixedFastMode:true,systemSnapshotFastModeOneTap:true,systemStableKeyPayload:true,otherSystemSectionsRemainPending:true,noHorizontalOverflow:true});
  }
  if(failures.length||blocked.length)throw Error(JSON.stringify({failures,blocked}));
  await writeFile(path.join(artifacts,'results.json'),JSON.stringify({cases:results,failures,blocked,context:'Actual library/editor/worker components in isolated Vite/Chrome with synthetic local Convex/auth fixtures. No live backend or production data. Backend contracts are separately tested with convex-test.'},null,2));
  console.log({cases:results.length,artifacts,failures,blocked});
} finally { socket.close(); child.kill(); await server.close(); }

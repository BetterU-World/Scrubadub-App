// Loopback-only browser validation. No live backend or external requests.
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import loadConfig from "tailwindcss/loadConfig.js";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const repo=process.cwd(), chrome=process.env.SCRUB_QA_CHROME;
if(!chrome) throw Error("Set SCRUB_QA_CHROME to a Chromium executable");
const artifacts=process.env.SCRUB_QA_ARTIFACT_DIR ?? await mkdtemp(path.join(os.tmpdir(),"scrub-request-v2-"));
await mkdir(artifacts,{recursive:true});
const src=path.join(repo,"packages/frontend/src"), fixture=path.join(repo,"scripts/fixtures/service-request-v2");
const tailwindConfig=loadConfig(path.join(repo,"packages/frontend/tailwind.config.js"));
const server=await createServer({configFile:false,root:fixture,plugins:[react()],
 resolve:{alias:[{find:"@/hooks/useAuth",replacement:path.join(fixture,"auth.ts")},{find:"convex/react",replacement:path.join(fixture,"convex.ts")},{find:"@",replacement:src}],dedupe:["react","react-dom"]},
 css:{postcss:{plugins:[tailwindcss({...tailwindConfig,content:[src.replaceAll("\\","/")+"/**/*.{ts,tsx}"]}),autoprefixer()]}},
 server:{host:"127.0.0.1",port:0,fs:{allow:[repo,path.resolve(repo,"../..","node_modules")]}}});
await server.listen();
const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
const profile = await mkdtemp(path.join(os.tmpdir(), "scrub-my-site-v5-chromium-"));
const child = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
const endpoint = await new Promise((resolve, reject) => {
  let output = ""; const timeout = setTimeout(() => reject(new Error("Chromium startup timed out")), 20000);
  child.stderr.on("data", chunk => { output += chunk; const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timeout); resolve(match[1]); } });
  child.on("error", reject);
});
const port = new URL(endpoint).port;
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item => item.type === "page");
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
let serial = 0; const pending = new Map(); const failures = []; const blocked = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++serial; const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
  pending.set(id, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
socket.addEventListener("message", async event => {
  const message = JSON.parse(String(event.data));
  if (message.id) { const task = pending.get(message.id); if (task) { pending.delete(message.id); message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result); } }
  if (message.method === "Runtime.exceptionThrown") failures.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  if (message.method === "Fetch.requestPaused") {
    const { requestId, request } = message.params;
    if (request.url.startsWith(origin) || request.url.startsWith("data:")) await send("Fetch.continueRequest", { requestId });
    else { blocked.push(request.url); await send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }); }
  }
});
const evaluate = async expression => {
  const value = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).catch(error => { if (/navigated|context|closed/.test(error.message)) return { result: {} }; throw error; });
  if (value.exceptionDetails) throw new Error(value.exceptionDetails.text);
  return value.result.value;
};
const wait = async expression => {
  for (let attempt = 0; attempt < 100; attempt++) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error(`Page condition failed: ${expression}; browser: ${JSON.stringify(failures)}; body: ${await evaluate("document.body.innerText.slice(0, 600)")}`);
};
const results=[];
try {
 await send("Page.enable"); await send("Runtime.enable"); await send("Fetch.enable",{patterns:[{urlPattern:"*"}]});
 for(const language of ["en","es"]) for(const width of [390,1440]) for(const mode of ["legacy","configured","empty","retry"]) {
  await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
  await send("Page.navigate",{url:origin+"/r/company-token?lang="+language+"&mode="+mode+"&serviceId=service-b&service=Office%20cleaning"});
  await wait('Boolean(document.querySelector("#quote-servicePrompt"))');
  const facts=await evaluate('({overflow:document.documentElement.scrollWidth>innerWidth, value:document.querySelector("#quote-servicePrompt").value, options:document.querySelector("#quote-servicePrompt").options.length, text:document.body.innerText})');
  if(facts.overflow || /fixture|staging|mock|debug/i.test(facts.text)) throw Error(JSON.stringify({language,width,mode,...facts}));
  if(mode==="configured" && facts.value!=="service-b") throw Error("Stable preselection failed");
  if(mode==="legacy" && facts.options!==7) throw Error("Legacy service choices changed");
  if(mode==="empty" && facts.options!==2) throw Error("Empty service fallback failed");
  if(mode==="retry") {
   await evaluate('for(const [id,value] of [["quote-name","Jordan Lee"],["quote-email","jordan@example.test"],["quote-address","123 Harbor Lane"],["quote-date",document.querySelector("#quote-date").min]]){const input=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);input.dispatchEvent(new Event("input",{bubbles:true}));}');
   await evaluate('document.querySelector("button[type=submit]").click()');
   await wait('Boolean(document.querySelector("fieldset[disabled]"))');
   await evaluate('document.querySelector("button[type=submit]").click()');
   await wait('Boolean(window.submissionReceipt)');
   const receipt=await evaluate('window.submissionReceipt');
   if(receipt.calls!==2 || !receipt.samePayload) throw Error("Recovery failed");
  }
  if(mode==="configured" || mode==="empty") {
   const metrics=await send("Page.getLayoutMetrics");
   const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:0,width,height:metrics.cssContentSize.height,scale:1}});
   await writeFile(path.join(artifacts,language+"-"+width+"-"+mode+".png"),Buffer.from(shot.data,"base64"));
  }
  results.push({language,width,mode,overflow:facts.overflow});
 }
 for(const language of ["en","es"]) for(const width of [390,1440]) {
  await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
  await send("Page.navigate",{url:origin+"/owner/settings/services?lang="+language});
  await wait('Boolean(document.querySelector("section input"))');
  if(await evaluate('document.documentElement.scrollWidth>innerWidth')) throw Error("Owner editor overflow");
  await evaluate('const field=document.querySelector("section input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(field,"Home cleaning");field.dispatchEvent(new Event("input",{bubbles:true}));');
  await evaluate('document.querySelector("button[type=submit]").click()');
  await wait('Boolean(document.querySelector("[role=status]"))');
  const metrics=await send("Page.getLayoutMetrics");
  const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:0,width,height:metrics.cssContentSize.height,scale:1}});
  await writeFile(path.join(artifacts,language+"-"+width+"-services.png"),Buffer.from(shot.data,"base64"));
  results.push({language,width,mode:"owner-services",saved:true});
 }
 if(failures.length) throw Error(failures.join("\n"));
 await writeFile(path.join(artifacts,"results.json"),JSON.stringify({results,runtimeErrors:failures,blockedExternalRequests:blocked.length},null,2));
 console.log(JSON.stringify({passed:results.length,artifacts,runtimeErrors:failures}));
} finally {try{await send("Browser.close");}catch{}socket.close();if(child.exitCode===null)child.kill();await server.close();}

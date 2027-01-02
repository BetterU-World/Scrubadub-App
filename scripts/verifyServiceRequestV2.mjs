// Loopback-only browser validation. No live backend or external requests.
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import loadConfig from "tailwindcss/loadConfig.js";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { readFileSync } from "node:fs";
import os from "node:os";
const repo = process.cwd(),
  chrome = process.env.SCRUB_QA_CHROME;
if (!chrome) throw Error("Set SCRUB_QA_CHROME to a Chromium executable");
const artifacts =
  process.env.SCRUB_QA_ARTIFACT_DIR ??
  (await mkdtemp(path.join(os.tmpdir(), "scrub-request-v2-")));
await mkdir(artifacts, { recursive: true });
const src = path.join(repo, "packages/frontend/src"),
  fixture = path.join(repo, "scripts/fixtures/service-request-v2");
const tailwindConfig = loadConfig(
  path.join(repo, "packages/frontend/tailwind.config.js"),
);
const server = await createServer({
  configFile: false,
  optimizeDeps: {
    noDiscovery: true,
    include: [
      "react",
      "react-dom/client",
      "wouter",
      "i18next",
      "react-i18next",
      "convex/values",
      "convex/server",
      "clsx",
      "lucide-react",
      "@sentry/react",
      "@radix-ui/react-dialog",
    ],
  },
  root: fixture,
  plugins: [react()],
  resolve: {
    alias: [
      { find: "@/hooks/useAuth", replacement: path.join(fixture, "auth.ts") },
      { find: "convex/react", replacement: path.join(fixture, "convex.ts") },
      { find: "@", replacement: src },
    ],
    dedupe: ["react", "react-dom"],
  },
  css: {
    postcss: {
      plugins: [
        tailwindcss({
          ...tailwindConfig,
          content: [src.replaceAll("\\", "/") + "/**/*.{ts,tsx}"],
        }),
        autoprefixer(),
      ],
    },
  },
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: { allow: [repo, path.resolve(repo, "../..", "node_modules")] },
  },
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const profile = await mkdtemp(
  path.join(os.tmpdir(), "scrub-my-site-v5-chromium-"),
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
      await send("Fetch.continueRequest", { requestId }).catch((error) => {
        if (!/Invalid InterceptionId/.test(error.message)) throw error;
      });
    else {
      blocked.push(request.url);
      await send("Fetch.failRequest", {
        requestId,
        errorReason: "BlockedByClient",
      }).catch((error) => {
        if (!/Invalid InterceptionId/.test(error.message)) throw error;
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
  if (value.exceptionDetails) throw new Error(value.exceptionDetails.text);
  return value.result.value;
};
const wait = async (expression) => {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (await evaluate(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `Page condition failed: ${expression}; browser: ${JSON.stringify(failures)}; body: ${await evaluate("document.body.innerText.slice(0, 600)")}`,
  );
};

const copies = Object.fromEntries(
  ["en", "es"].map((l) => [
    l,
    JSON.parse(readFileSync(path.join(src, "i18n", l, "common.json"), "utf8")),
  ]),
);
const results = [];
const accessibilityOnly = process.env.SCRUB_QA_SCOPE === "accessibility";
const set = async (id, value) =>
  evaluate(
    "(()=>{const e=document.getElementById(" +
      JSON.stringify(id) +
      ');if(!e)throw Error("Missing input");const proto=e.tagName==="SELECT"?HTMLSelectElement.prototype:e.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(e,' +
      JSON.stringify(value) +
      ');e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}));})()',
  );
const clickText = async (text) =>
  evaluate(
    '(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===' +
      JSON.stringify(text) +
      ');if(!b)throw Error("Missing button");b.click()})()',
  );
const next = async (n) => {
  await evaluate('document.querySelector("form").requestSubmit()');
  await wait(
    'document.querySelector("[aria-current=step]")?.textContent.trim().startsWith(' +
      JSON.stringify(String(n)) +
      ")",
  );
  if ((await evaluate("document.activeElement.tagName")) !== "H2")
    throw Error("Step focus missing");
};
async function audit(mode, width, language, shot = false) {
  const a = await evaluate(
    '({overflow:document.documentElement.scrollWidth>innerWidth,unlabelled:[...document.querySelectorAll("input:not([type=hidden]),select,textarea")].filter(e=>!e.labels?.length&&!e.getAttribute("aria-label")&&!e.getAttribute("aria-labelledby")).length,banned:/\\b(testing|qa|staging|mock|fixture|debug)\\b/i.test(document.body.innerText),rawKeys:/guided\\.[a-z]|publicQuote\\.[a-z]/.test(document.body.innerText)})',
  );
  if (a.overflow || a.unlabelled || a.banned || a.rawKeys)
    throw Error(JSON.stringify({ mode, width, language, ...a }));
  if (shot) {
    const m = await send("Page.getLayoutMetrics");
    const png = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height: m.cssContentSize.height, scale: 1 },
    });
    await writeFile(
      path.join(artifacts, mode + "-" + language + "-" + width + ".png"),
      Buffer.from(png.data, "base64"),
    );
  }
  results.push({ mode, width, language, ...a });
}
async function navigate(mode, language, width, service) {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 900,
    deviceScaleFactor: 1,
    mobile: width < 600,
  });
  await send("Page.navigate", {
    url:
      origin +
      "/r/company-token?lang=" +
      language +
      "&mode=" +
      mode +
      (service ? "&serviceId=" + service : ""),
  });
}
try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  if (!accessibilityOnly)
    for (const language of ["en", "es"])
      for (const width of [320, 390, 768, 1440])
        for (const category of [
          "home",
          "deep",
          "str",
          "commercial",
          "custom",
        ]) {
          const mode = category === "custom" ? "empty" : "configured";
          await navigate(
            mode,
            language,
            width,
            category === "custom" ? null : "service-" + category,
          );
          await wait('Boolean(document.querySelector("[aria-current=step]"))');
          if (
            category !== "custom" &&
            !(await evaluate(
              'document.querySelector("input[value="+CSS.escape(' +
                JSON.stringify("service-") +
                "+ " +
                JSON.stringify(category) +
                ')+"]")?.checked',
            ))
          )
            throw Error("Service preselection missing");
          for (const [id, value] of [
            ["propertyType", "house"],
            ["facilityType", "office"],
            ["bedrooms", "2"],
            ["bathrooms", "1.5"],
            ["areaSqFt", "1200"],
            ["bedCount", "4"],
            ["scope", "Please focus on the living spaces."],
            ["laundryRequirement", "needed"],
            ["laundryLocation", "on_site"],
          ])
            if (
              await evaluate(
                "Boolean(document.getElementById(" +
                  JSON.stringify("guided-") +
                  "+" +
                  JSON.stringify(id) +
                  "))",
              )
            )
              await set("guided-" + id, value);
          await audit(category + "-service", width, language, width === 390);
          await next(2);
          if (category === "home") {
            await clickText(copies[language].guided.back);
            await wait('Boolean(document.getElementById("guided-bedrooms"))');
            if (
              (await evaluate(
                'document.getElementById("guided-bedrooms").value',
              )) !== "2"
            )
              throw Error("Back navigation lost facts");
            await next(2);
          }
          await evaluate(
            '(()=>{const s=[...document.querySelectorAll("select")].find(s=>[...s.options].some(o=>o.value==="every_four_weeks"));s.value="every_four_weeks";s.dispatchEvent(new Event("change",{bubbles:true}));})()',
          );
          if (category === "str") {
            await evaluate(
              '(()=>{const c=[...document.querySelectorAll("label")].find(l=>l.textContent.includes("Interior windows")).querySelector("input");c.click()})()',
            );
          }
          if (category === "home" && width === 390 && language === "en") {
            await evaluate(
              '(()=>{const s=[...document.querySelectorAll("select")].find(s=>[...s.options].some(o=>o.value==="preferred"));s.value="preferred";s.dispatchEvent(new Event("change",{bubbles:true}));})()',
            );
            await wait('Boolean(document.querySelector("input[type=date]"))');
            await evaluate(
              '(()=>{const e=document.querySelector("input[type=date]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,e.min);e.dispatchEvent(new Event("input",{bubbles:true}));})()',
            );
          }
          await audit(
            category + "-preferences",
            width,
            language,
            width === 390,
          );
          await next(3);
          for (const [id, value] of [
            ["name", "Jordan Lee"],
            ["email", "jordan@example.test"],
            ["city", "Harbor City"],
            ["postalCode", "12345"],
          ])
            await set("guided-" + id, value);
          if (category === "str" && width === 390 && language === "es") {
            await evaluate(
              '(()=>{const s=[...document.querySelectorAll("select")].find(s=>[...s.options].some(o=>o.value==="phone"));s.value="phone";s.dispatchEvent(new Event("change",{bubbles:true}));})()',
            );
            await evaluate('document.querySelector("form").requestSubmit()');
            if (
              await evaluate(
                'document.querySelector("[aria-current=step]").textContent.trim().startsWith("4")',
              )
            )
              throw Error("Phone requirement not enforced");
            await set("guided-phone", "+1 555 010 0101");
          }
          await audit(category + "-contact", width, language, width === 390);
          await next(4);
          await clickText(copies[language].guided.editContact);
          await wait('Boolean(document.getElementById("guided-city"))');
          if (
            (await evaluate('document.getElementById("guided-city").value')) !==
            "Harbor City"
          )
            throw Error("Review correction lost contact");
          await next(4);
          await audit(category + "-review", width, language, width === 390);
          await evaluate('document.querySelector("form").requestSubmit()');
          await wait("Boolean(window.submissionReceipt)");
          const receipt = await evaluate("window.submissionReceipt");
          if (
            receipt.calls !== 1 ||
            receipt.payload.guidedIntake.preferences.frequency !==
              "every_four_weeks"
          )
            throw Error("Submission mismatch");
          if (
            category === "commercial" &&
            receipt.payload.guidedIntake.answers.some((a) =>
              ["bedrooms", "bathrooms", "bedCount", "propertyType"].includes(
                a.questionId,
              ),
            )
          )
            throw Error("Hidden answers submitted");
          await wait('!document.querySelector("form")');
          await audit(category + "-success", width, language, false);
        }
  if (!accessibilityOnly)
    for (const language of ["en", "es"]) {
      await navigate("retry", language, 390, "service-home");
      await wait('Boolean(document.getElementById("guided-propertyType"))');
      await set("guided-propertyType", "house");
      await next(2);
      await next(3);
      for (const [id, value] of [
        ["name", "Jordan Lee"],
        ["email", "jordan@example.test"],
        ["city", "Harbor City"],
        ["postalCode", "12345"],
      ])
        await set("guided-" + id, value);
      await next(4);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait('Boolean(document.querySelector("fieldset[disabled]"))');
      await wait('!document.querySelector("button[type=submit]").disabled');
      await audit("uncertain", 390, language, true);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait("Boolean(window.submissionReceipt)");
      const r = await evaluate("window.submissionReceipt");
      if (r.calls !== 2 || !r.samePayload)
        throw Error("Original payload not recovered");
      results.push({ mode: "lost-response-recovery", language, passed: true });
      await navigate("legacy", language, 390);
      await wait('Boolean(document.getElementById("quote-servicePrompt"))');
      if (
        (await evaluate(
          'document.getElementById("quote-servicePrompt").options.length',
        )) !== 7
      )
        throw Error("Legacy changed");
      await audit("legacy", 390, language);
      for (const route of ["request", "workspace"]) {
        await send("Page.navigate", {
          url: origin + "/owner/" + route + "?lang=" + language,
        });
        await wait(
          "document.body.innerText.includes(" +
            JSON.stringify(copies[language].guided.reported) +
            ")",
        );
        await audit("owner-" + route, 390, language, true);
        if (route === "workspace") {
          await evaluate(
            '(()=>{const l=[...document.querySelectorAll("label")].find(l=>l.textContent.includes(' +
              JSON.stringify(copies[language].guided.facts.bedrooms) +
              ')&&l.querySelector("input[type=checkbox]"));l.querySelector("input").click()})()',
          );
          await clickText(copies[language].guided.applyEstimate);
          await clickText(copies[language].workspace.save);
          await wait("Boolean(window.ownerReceipt)");
          const r = await evaluate("window.ownerReceipt");
          if (
            r.estimate.input.bedrooms !== 2 ||
            r.estimate.input.areaHundredths !== 150000 ||
            (r.observations &&
              r.observations.scopeNotes !== "Owner-entered scope") ||
            r.estimate.customerFactUse.fields.join(",") !== "bedrooms"
          )
            throw Error("Unsafe fact application");
          results.push({
            mode: "explicit-owner-handoff",
            language,
            passed: true,
          });
        }
      }
    }
  if (!accessibilityOnly)
    for (const mode of ["loading", "unavailable"]) {
      await navigate(mode, "en", 320);
      await wait("document.body.innerText.length>20");
      await audit(mode, 320, "en");
    }
  if (!accessibilityOnly)
    for (const language of ["en", "es"]) {
      await navigate("rejected", language, 390, "service-home");
      await wait('Boolean(document.getElementById("guided-propertyType"))');
      await set("guided-propertyType", "house");
      await next(2);
      await next(3);
      for (const [id, value] of [
        ["name", "Jordan Lee"],
        ["email", "jordan@example.test"],
        ["city", "Harbor City"],
        ["postalCode", "12345"],
      ])
        await set("guided-" + id, value);
      await next(4);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait(
        'Boolean(document.querySelector("[role=alert]")) && !document.querySelector("fieldset[disabled]")',
      );
      await clickText(copies[language].guided.editContact);
      await wait('Boolean(document.getElementById("guided-city"))');
      await set("guided-city", "Cedar City");
      await next(4);
      await evaluate('document.querySelector("form").requestSubmit()');
      await wait("Boolean(window.submissionReceipt)");
      const r = await evaluate("window.submissionReceipt");
      if (
        r.calls !== 2 ||
        r.samePayload ||
        r.payload.guidedIntake.contact.city !== "Cedar City"
      )
        throw Error("Confirmed rejection was not editable");
      results.push({
        mode: "confirmed-rejection-correction",
        language,
        passed: true,
      });
    }
  if (accessibilityOnly)
    for (const language of ["en", "es"])
      for (const width of [320, 1440]) {
        await navigate("long", language, width, "service-home");
        await wait('Boolean(document.getElementById("guided-propertyType"))');
        await set("guided-propertyType", "house");
        await set("guided-areaSqFt", "1200");
        await send("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Tab",
          code: "Tab",
          windowsVirtualKeyCode: 9,
        });
        await send("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Tab",
          code: "Tab",
          windowsVirtualKeyCode: 9,
        });
        const keyboard = await evaluate(
          '({tag:document.activeElement.tagName,type:document.activeElement.type,visible:document.activeElement.matches(":focus-visible")})',
        );
        if (
          keyboard.tag !== "INPUT" ||
          keyboard.type !== "radio" ||
          !keyboard.visible
        )
          throw Error("Keyboard service selection focus missing");
        const tree = await send("Accessibility.getFullAXTree");
        const radios = tree.nodes.filter((n) => n.role?.value === "radio");
        if (radios.length !== 5 || radios.some((n) => !n.name?.value))
          throw Error("Unnamed service cards in accessibility tree");
        results.push({
          mode: "keyboard-and-accessibility-tree",
          language,
          width,
          radioNames: radios.length,
          ...keyboard,
        });
        await audit("long-service", width, language, true);
        await next(2);
        await next(3);
        for (const [id, value] of [
          ["name", "Jordan Lee"],
          ["email", "jordan@example.test"],
          ["city", "Harbor City"],
          ["postalCode", "12345"],
        ])
          await set("guided-" + id, value);
        await next(4);
        await audit("review-final", width, language, true);
      }
  if (accessibilityOnly)
    for (const language of ["en", "es"])
      for (const route of ["request", "workspace"]) {
        await send("Emulation.setDeviceMetricsOverride", {
          width: 390,
          height: 900,
          deviceScaleFactor: 1,
          mobile: true,
        });
        await send("Page.navigate", {
          url: origin + "/owner/" + route + "?lang=" + language,
        });
        await wait(
          "document.body.innerText.includes(" +
            JSON.stringify(copies[language].guided.reported) +
            ")",
        );
        await audit("owner-" + route, 390, language, true);
      }
  if (accessibilityOnly)
    for (const language of ["en", "es"]) {
      await navigate("dark", language, 390, "service-home");
      await wait(
        'Boolean(document.querySelector("[data-site-appearance=dark]"))',
      );
      const colors = await evaluate(
        '(()=>{const label=document.querySelector("label:has(input[value=service-commercial])");const style=getComputedStyle(label);return {background:style.backgroundColor,text:style.color}})()',
      );
      if (colors.background === "rgb(255, 255, 255)")
        throw Error("Dark service card has an unthemed background");
      await audit("dark-service", 390, language, true);
    }
  if (failures.length) throw Error(failures.join("\n"));
  await writeFile(
    path.join(
      artifacts,
      accessibilityOnly ? "accessibility-results.json" : "results.json",
    ),
    JSON.stringify(
      {
        results,
        runtimeErrors: failures,
        blockedExternalRequests: blocked.length,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      passed: results.length,
      artifacts,
      runtimeErrors: failures,
    }),
  );
} finally {
  try {
    await send("Browser.close");
  } catch {}
  socket.close();
  if (child.exitCode === null) child.kill();
  await server.close();
  await rm(profile, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 100,
  });
}

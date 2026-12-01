// Test-only execution harness: run the real entry point and registration helper,
// while replacing service/UI boundaries so no real backend or telemetry is used.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { vi } from "vitest";
import { shouldRenderDemoApp } from "./demoRoute";
import { resolvePublicDiscoveryRoute } from "../marketing/publicDiscoveryRoutes";

export async function runEntryPoint(pathname: string, { production = true, demo = "true", supported = true, rejectRegistration = false } = {}) {
  const elements: string[] = [];
  const listeners = new Map<string, () => void>();
  const register = vi.fn(() => rejectRegistration ? Promise.reject(new Error("Registration failed")) : Promise.resolve({}));
  const convex = vi.fn(function () {});
  const sentry = vi.fn();
  const render = vi.fn();
  const environment = { PROD: production, MODE: production ? "production" : "development", VITE_ENABLE_DEMO_MODE: demo, VITE_CONVEX_URL: "https://fictional.convex.cloud", VITE_SENTRY_DSN: "test-dsn" };
  const component = (name: string) => Object.defineProperty(() => null, "name", { value: name });
  const react = { StrictMode: component("StrictMode"), useLayoutEffect: vi.fn(), createElement(type: { name?: string } | string) { elements.push(typeof type === "string" ? type : type.name ?? "unknown"); return {}; } };
  const context = {
    __env: environment,
    window: { location: { pathname }, addEventListener(name: string, callback: () => void) { listeners.set(name, callback); } },
    navigator: supported ? { serviceWorker: { register } } : {},
    document: { getElementById: () => ({ innerHTML: "", remove() {} }) },
    console,
  };
  function evaluate(file: string, require: (id: string) => unknown) {
    const exports = {};
    const source = readFileSync(resolve(process.cwd(), "packages/frontend/src", file), "utf8").replace(/import\.meta\.env/g, "__env");
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
    runInNewContext(js, { ...context, exports, require });
    return exports;
  }
  const registration = evaluate("lib/registerServiceWorker.ts", () => { throw new Error("Unexpected helper import"); });
  const modules: Record<string, unknown> = {
    react: { __esModule: true, default: react, ...react },
    "react-dom/client": { __esModule: true, default: { createRoot: () => ({ render }) } },
    "convex/react": { ConvexProvider: component("ConvexProvider"), ConvexReactClient: convex },
    "@sentry/react": { init: sentry },
    "@vercel/analytics/react": { Analytics: component("Analytics") },
    "./App": { __esModule: true, default: component("App") },
    "./demo/DemoApp": { DemoApp: component("DemoApp") },
    "./demo/demoRoute": { shouldRenderDemoApp },
    "./marketing/publicDiscoveryRoutes": { resolvePublicDiscoveryRoute },
    "./lib/registerServiceWorker": registration,
    "./marketing/PublicDiscoveryPage": { PublicDiscoveryPage: component("PublicDiscoveryPage"), applyPublicDiscoveryMetadata() {} },
    "./pages/demo/ShowcaseEntryPage": { ShowcaseEntryPage: component("ShowcaseEntryPage") },
    "./components/shared/EnvironmentBanner": { EnvironmentBanner: component("EnvironmentBanner") },
    "./components/shared/ErrorBoundary": { ErrorBoundary: component("ErrorBoundary") },
    "./components/shared/StaffSessionRecovery": { StaffSessionRecovery: component("StaffSessionRecovery") },
    "./components/ui/FeedbackProvider": { FeedbackProvider: component("FeedbackProvider") },
    "./index.css": {}, "./i18n": {},
  };
  evaluate("main.tsx", id => { if (!(id in modules)) throw new Error("Unexpected entry import: " + id); return modules[id]; });
  await Promise.resolve(); await Promise.resolve();
  return { elements, listeners, register, convex, sentry, render };
}

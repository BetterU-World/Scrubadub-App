// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@sentry/react", () => ({ captureException: capture }));
afterEach(() => { vi.restoreAllMocks(); capture.mockReset(); });

it.each(["en", "es"])("keeps raw billing/server errors out of the %s fallback and provides accessible recovery", async language => {
  const i18n = createInstance();
  await i18n.init({ lng: language, resources: { en: { translation: en }, es: { translation: es } }, interpolation: { escapeValue: false } });
  const error = new Error("[CONVEX Q(workerCompensation:submissionCandidates)] secret billing evidence; Request ID: private; ../convex/private.ts");
  function Failure(): never { throw error; }
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await act(async () => root.render(createElement(I18nextProvider, { i18n }, createElement(ErrorBoundary, null, createElement(Failure)))));
    const copy = language === "en" ? en.common : es.common;
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(copy.unexpectedError);
    expect(host.textContent).toContain(copy.somethingWentWrong);
    expect(host.textContent).not.toMatch(/CONVEX|secret billing|Request ID|private\.ts|submissionCandidates/);
    expect(host.querySelector("button")?.textContent).toBe(copy.reloadPage);
    expect(host.querySelector("a")?.textContent).toBe(copy.returnToWorkspace);
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/");
    expect(capture).toHaveBeenCalledWith(error, expect.anything());
  } finally { await act(async () => root.unmount()); host.remove(); }
});

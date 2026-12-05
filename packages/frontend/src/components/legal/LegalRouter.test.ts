// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { getFunctionName } from "convex/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { LegalRouter, LegalDocumentScreen } from "./LegalRouter";
import { LegalAcceptance } from "./LegalAcceptance";
import { legalCopy, type LegalView } from "./legalCopy";
import { candidatePreviewAllowed, isLegalRoute } from "../../lib/legalRoutes";
import { legalDocuments } from "../../../../../shared/legal/registry";
import { TermsPage } from "../../pages/public/TermsPage";
import { PrivacyPage } from "../../pages/public/PrivacyPage";
const control = vi.hoisted(() => ({ remote: null as any, user: null as any, accept: vi.fn(), auth: vi.fn(), queries: [] as any[] }));
vi.mock("convex/react", () => ({ useQuery: (fn: any, args: any) => { if (args === "skip") return undefined; control.queries.push({ name: getFunctionName(fn), args }); return control.remote; }, useMutation: () => control.accept }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => { control.auth(); return { user: control.user, sessionToken: control.user ? "synthetic-token" : "" }; } }));
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); control.remote = null; control.user = null; control.queries.splice(0); control.auth.mockClear(); control.accept.mockReset(); control.accept.mockResolvedValue({ acceptedAt: 1, alreadyRecorded: false }); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllEnvs(); });
async function mount(node: any, lang = "en", path = "/terms") {
  const i18n = createInstance(); await i18n.init({ lng: lang, resources: { en: { translation: {} }, es: { translation: {} } } });
  const location = memoryLocation({ path });
  await act(async () => root.render(createElement(I18nextProvider, { i18n }, createElement(Router, { hook: location.hook, children: node }))));
}
const view = (kind: "privacy" | "terms", locale: "en" | "es", stage: "candidate" | "historical_capture" = "candidate"): LegalView => ({ ...legalDocuments.find(d => d.kind === kind && d.locale === locale && d.stage === stage)!, publishedAt: null, effectiveAt: null, acceptanceAvailable: false });
it.each(["privacy", "terms"] as const)("renders complete equivalent %s EN/ES candidates with accessible language links and no acceptance", async kind => {
  for (const locale of ["en", "es"] as const) {
    const doc = view(kind, locale); await mount(createElement(LegalDocumentScreen, { document: doc }), locale);
    expect(host.querySelector("main")?.lang).toBe(locale); expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")?.textContent).toBe(doc.title); expect(host.querySelector("article")?.textContent).toContain("Scrubadub Solutions LLC");
    expect(host.querySelectorAll("article h2").length).toBeGreaterThanOrEqual(kind === "terms" ? 12 : 10);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(legalCopy[locale].preview);
    expect(host.querySelector('nav[aria-label] a[lang="es"]')?.getAttribute("href")).toBe(`/legal/${kind}/${doc.version}/es`);
    expect(host.querySelector('a[aria-current="page"]')?.getAttribute("lang")).toBe(locale);
    expect(host.querySelector("input[type=checkbox]")).toBeNull();
    if (kind === "terms") expect(host.querySelector("#subscriptions")).not.toBeNull();
  }
});
it.each(["privacy", "terms"] as const)("preserves verifiable %s historical words, with no fabricated Spanish archive", async kind => {
  await mount(createElement(kind === "terms" ? TermsPage : PrivacyPage));
  const normal = (s: string) => s.replace(/\s+/g, "");
  const original = [...host.querySelectorAll(".prose h2,.prose h3,.prose p,.prose li")].map(n => normal(n.textContent ?? ""));
  const doc = view(kind, "en", "historical_capture"); await mount(createElement(LegalDocumentScreen, { document: doc }));
  expect([...host.querySelectorAll("article h2,article h3,article p,article li")].map(n => normal(n.textContent ?? ""))).toEqual(original);
  expect(host.querySelector('nav button[lang="es"]')?.hasAttribute("disabled")).toBe(true);
  expect(host.querySelector('nav a[lang="es"]')).toBeNull();
});
it.each(["owner", "manager", "cleaner", "maintenance", "client", "partner", "public"])("leaves current legal text readable for %s without authenticating or changing consent", async role => {
  control.user = role === "public" ? null : { role, companyId: "synthetic-company" };
  await mount(createElement(LegalRouter), "es", "/terms");
  expect(host.textContent).toContain("scrub-recurring-2026-11-11-v1"); expect(host.textContent).toContain(legalCopy.es.englishOnly);
  expect(control.auth).not.toHaveBeenCalled(); expect(control.accept).not.toHaveBeenCalled();
  expect(control.queries).toEqual([{ name: "legalDocuments:current", args: { kind: "terms", locale: "es", refreshKey: expect.any(Number) } }]);
});
it("fails closed on unknown/unpublished versions and never permits candidate previews in a production build", async () => {
  expect(candidatePreviewAllowed(false, "true")).toBe(false); expect(candidatePreviewAllowed(true, undefined)).toBe(false); expect(candidatePreviewAllowed(true, "true")).toBe(true);
  await mount(createElement(LegalRouter), "es", "/legal/terms/candidate-2026-12-05-v1/es");
  expect(host.querySelector('[role="status"]')?.textContent).toBe(legalCopy.es.unavailable); expect(host.querySelector("article")).toBeNull();
  for (const path of ["/billing/recovery", "/financials", "/payments", "/client/billing", "/jobs", "/owner/settings/billing"]) expect(isLegalRoute(path)).toBe(false);
});
it("records only affirmative company-owner acceptance with exact server document references, and reports uncertainty neutrally", async () => {
  control.user = { role: "owner", companyId: "company-test", _id: "owner-test" };
  const doc: LegalView = { ...view("terms", "es"), stage: "final", content: "Published synthetic terms", version: "published-test", publishedAt: 1, effectiveAt: 2, acceptanceAvailable: true };
  await mount(createElement(LegalAcceptance, { document: doc }), "es");
  const button = host.querySelector("button")!; expect(button.disabled).toBe(true); expect(control.accept).not.toHaveBeenCalled();
  await act(async () => (host.querySelector("input") as HTMLInputElement).click());
  control.accept.mockRejectedValueOnce(new Error("secret server/provider failure"));
  await act(async () => button.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(legalCopy.es.failed); expect(host.textContent).not.toContain("secret");
  await act(async () => button.click());
  expect(control.accept).toHaveBeenLastCalledWith({ sessionToken: "synthetic-token", companyId: "company-test", purpose: "company_terms", affirmative: true, version: doc.version, locale: "es", payloadSha256: doc.sha256 });
  expect(host.querySelector('[role="status"]')?.textContent).toBe(legalCopy.es.recorded);
});
it.each(["manager", "cleaner", "client", "partner"])("shows no company acceptance control to %s", async role => {
  control.user = { role, companyId: "company-test" };
  await mount(createElement(LegalAcceptance, { document: { ...view("terms", "en"), acceptanceAvailable: true } }));
  expect(host.querySelector("input")).toBeNull(); expect(control.accept).not.toHaveBeenCalled();
});

it("does not carry an earlier owner's affirmation or recorded state into another tenant's session", async () => {
  const doc = { ...view("terms", "en"), acceptanceAvailable: true };
  control.user = { role: "owner", _id: "owner-one", companyId: "company-one" };
  await mount(createElement(LegalAcceptance, { document: doc }));
  await act(async () => (host.querySelector("input") as HTMLInputElement).click());
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  control.user = { role: "owner", _id: "owner-two", companyId: "company-two" };
  await mount(createElement(LegalAcceptance, { document: doc }));
  expect((host.querySelector("input") as HTMLInputElement).checked).toBe(false);
  expect(host.querySelector("button")!.disabled).toBe(true);
  expect(host.querySelector('[role="status"]')).toBeNull(); expect(control.accept).toHaveBeenCalledTimes(1);
});

it("preserves the exact old Checkout fragment even when a newer legal alias is published", async () => {
  control.remote = { ...view("terms", "es"), stage: "final", title: "New final Terms", content: "New final legal text", publishedAt: 1, effectiveAt: 2, acceptanceAvailable: true };
  window.history.replaceState({}, "", "/terms#subscriptions");
  try {
    await mount(createElement(LegalRouter), "es", "/terms");
    expect(host.textContent).toContain("scrub-recurring-2026-11-11-v1");
    expect(host.textContent).not.toContain("New final legal text");
    expect(control.queries).toEqual([]); expect(control.accept).not.toHaveBeenCalled();
  } finally { window.history.replaceState({}, "", "/"); }
});

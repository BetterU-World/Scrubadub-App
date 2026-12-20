// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
const state = vi.hoisted(() => ({ role: "owner", rows: [] as any[], calls: [] as any[] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "owner", role: state.role, canManageInvoices: true }, sessionToken: "synthetic" }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string) => key.split(".").reduce((o: any, k) => o?.[k], en) ?? key }) }));
vi.mock("convex/react", () => ({
  usePaginatedQuery: (ref: any, args: any) => { state.calls.push([getFunctionName(ref), args]); return { results: args === "skip" ? [] :
    getFunctionName(ref).endsWith(":accounts") ? [{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }] : state.rows,
    status: "Exhausted", loadMore: vi.fn() }; },
  useQuery: (ref: any, args: any) => { state.calls.push([getFunctionName(ref), args]); return args !== "skip" && getFunctionName(ref).endsWith(":get") ?
    { jobId: args.jobId, date: "2026-01-15", location: "Selected home", client: "Alex", reason: "ready", amountCents: 15000 } : undefined; },
  useMutation: () => vi.fn(),
}));
vi.mock("@/components/owner/CommercialInvoiceCard", () => ({ CommercialInvoiceCard: ({ commercialAccountId }: any) => createElement("p", { "data-commercial": true }, commercialAccountId) }));
vi.mock("@/components/owner/ResidentialInvoicePanel", () => ({ ResidentialInvoicePanel: () => createElement("p", { "data-residential": true }, "Canonical draft controls") }));
vi.mock("@/components/owner/ServicePricingPanel", () => ({ ServicePricingPanel: () => null }));
import { CreateInvoicePage } from "./CreateInvoicePage";
let host: HTMLDivElement, root: Root;
const render = () => act(async () => root.render(createElement(CreateInvoicePage)));
const go = (url: string) => act(async () => { window.history.pushState(null, "", url); });
const click = (commercial: boolean) => act(async () => {
  [...host.querySelectorAll("nav a")].find(a => a.textContent === (commercial ? en.invoiceCreation.commercial : en.invoiceCreation.residential))!.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
});
const historyGo = (n: number) => act(async () => {
  await new Promise<void>(resolve => { window.addEventListener("popstate", () => resolve(), { once: true }); window.history.go(n); });
});
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; state.role = "owner"; state.rows = []; state.calls = [];
  window.history.replaceState(null, "", "/invoices/new");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it.each(["owner", "manager"])("switches repeatedly without stale selection overriding explicit mode (%s)", async role => {
  state.role = role; await go("/invoices/new?job=cleaning"); await render();
  expect(host.querySelector("[data-residential]")).not.toBeNull();
  for (let i = 0; i < 3; i++) {
    await click(true); expect(window.location.search).toBe("?billing=commercial");
    expect(host.querySelector("select")).not.toBeNull(); expect(host.querySelector("[data-residential]")).toBeNull();
    await click(false); expect(window.location.search).toBe("?billing=individual");
    expect(host.querySelector("select")).toBeNull(); expect(host.querySelector("[data-residential]")).toBeNull();
    expect(host.textContent).toContain(en.invoiceCreation.chooseCleaning);
  }
  expect(window.location.search).not.toMatch(/job|account/);
});
it("restores commercial account selection through query changes, history and remount/refresh", async () => {
  await go("/invoices/new?billing=commercial&account=alpha"); await render();
  expect(host.querySelector("select")?.value).toBe("alpha");
  await act(async () => { const s = host.querySelector("select")!; s.value = "beta"; s.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(window.location.search).toBe("?billing=commercial&account=beta");
  expect(host.querySelector("[data-commercial]")?.textContent).toBe("beta");
  await historyGo(-1); expect(host.querySelector("select")?.value).toBe("alpha");
  await historyGo(1); expect(host.querySelector("select")?.value).toBe("beta");
  await act(async () => root.unmount()); root = createRoot(host); await render();
  expect(host.querySelector("select")?.value).toBe("beta");
});
it("restores a selected cleaning on back and clears it on explicit mode switches", async () => {
  await go("/invoices/new?job=cleaning"); await render(); await click(true); await click(false);
  await historyGo(-1); expect(host.querySelector("select")).not.toBeNull();
  await historyGo(-1); expect(host.querySelector("[data-residential]")).not.toBeNull();
  expect(window.location.search).toBe("?job=cleaning");
  await historyGo(1); expect(host.querySelector("select")).not.toBeNull();
});
it.each(["/invoices/new", "/invoices/new?billing=individual&account=alpha", "/invoices/new?billing=commercial&job=cleaning&account=beta"])("uses the URL mode on direct entry: %s", async url => {
  await go(url); await render();
  expect(host.querySelector("select") !== null).toBe(url.includes("billing=commercial"));
  if (url.includes("billing=commercial")) expect(host.querySelector("[data-residential]")).toBeNull();
});


it("brings the selected review panel into its scroll container and focuses it after an explicit selection", async () => {
  const frames: FrameRequestCallback[] = [], scrolled = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
  HTMLElement.prototype.scrollIntoView = function () { scrolled(this); };
  try {
    state.rows = [{ jobId: "later-cleaning", date: "2026-01-15", location: "Later home", client: "Alex", reason: "ready", amountCents: 15000 }];
    await render();
    const row = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Later home"))!;
    await act(async () => row.click());
    await act(async () => frames.forEach(frame => frame(0)));
    const panel = host.querySelector('section[aria-label="' + en.invoiceCreation.selected + '"]');
    expect(window.location.search).toBe("?job=later-cleaning");
    expect(scrolled).toHaveBeenCalledWith(panel);
    expect(document.activeElement).toBe(panel);
    expect(panel?.querySelector("[data-residential]")).not.toBeNull();
  } finally {
    HTMLElement.prototype.scrollIntoView = original; vi.unstubAllGlobals();
  }
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";

const state = vi.hoisted(() => ({
  user: { _id: "owner", role: "owner", canManageInvoices: true } as any,
  search: "", rows: [] as any[], selected: null as any, status: "Exhausted",
  navigate: vi.fn(), more: vi.fn(), create: vi.fn(), calls: [] as any[], associated: null as null | (() => void),
}));
vi.mock("wouter", () => ({
  useSearch: () => state.search, useLocation: () => ["/invoices/new", state.navigate],
  Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, sessionToken: "synthetic" }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, args: any = {}) => {
  const text = key.split(".").reduce((o: any, k) => o?.[k], en as any);
  return typeof text === "string" ? text.replace(/{{(\w+)}}/g, (_, k) => args[k] ?? "") : args.defaultValue ?? key;
} }) }));
vi.mock("convex/react", () => ({
  usePaginatedQuery: (ref: any, args: any) => {
    state.calls.push([getFunctionName(ref), args]);
    return { results: args === "skip" ? [] : getFunctionName(ref).endsWith(":accounts") ? [{ id: "account", name: "Account" }] : state.rows, status: state.status, loadMore: state.more };
  },
  useQuery: (ref: any, args: any) => {
    if (args === "skip") return;
    const name = getFunctionName(ref);
    state.calls.push([name, args]);
    if (name.endsWith(":listByCompany")) return [];
    if (name.endsWith(":get")) return state.selected;
    if (name.endsWith(":getForResidentialJob")) return {
      kind: "job", canManage: true, guestEnabled: true, activeInvoice: state.selected?.existing ? {
        _id: state.selected.existing.id, invoiceNumber: "INV-1", status: state.selected.existing.status,
      } : null, voidInvoices: [], readiness: { ok: state.selected?.reason === "ready", reason: "price_pending" },
    };
  },
  useMutation: () => state.create,
}));
vi.mock("@/components/owner/ServicePricingPanel", () => ({ ServicePricingPanel: () => createElement("p", {}, "Existing pricing controls") }));
vi.mock("@/components/owner/CommercialInvoiceCard", () => ({ CommercialInvoiceCard: ({ commercialAccountId }: any) => createElement("p", {}, "Commercial " + commercialAccountId) }));
vi.mock("@/components/owner/HistoricalClientAssociation", () => ({ HistoricalClientAssociation: ({ onAssociated }: any) => { state.associated = onAssociated; return createElement("p", {}, "Historical owner association"); } }));
import { CreateInvoicePage } from "./CreateInvoicePage";
import { CommercialInvoiceListPage } from "./CommercialInvoiceListPage";

let host: HTMLDivElement, root: Root;
const ready = { jobId: "job", date: "2030-01-15", location: "Oak House", client: "Sarah", reason: "ready", amountCents: 15000 };
const render = async (Page = CreateInvoicePage) => act(async () => root.render(createElement(Page)));
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  state.user = { _id: "owner", role: "owner", canManageInvoices: true };
  state.search = ""; state.rows = [ready]; state.selected = null; state.status = "Exhausted";
  state.calls = []; state.create.mockReset().mockResolvedValue("draft"); state.navigate.mockReset(); state.more.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const clickText = async (text: string) => act(async () => {
  const button = [...host.querySelectorAll("button")].find(b => b.textContent?.includes(text));
  expect(button).toBeDefined(); button!.click();
});

it("offers ready work by default and includes incomplete work in Needs attention", async () => {
  state.rows = [ready, { ...ready, jobId: "pending", location: "Pine", reason: "price_pending", amountCents: null }];
  await render();
  expect(host.textContent).toContain("Oak House"); expect(host.textContent).not.toContain("Pine");
  await clickText(en.invoiceCreation.attention);
  expect(host.textContent).toContain("Pine"); expect(host.textContent).not.toContain("Oak House");
});

it("creates the canonical draft from the selected cleaning and continues to its detail", async () => {
  state.search = "?job=job"; state.selected = ready;
  await render(); await clickText(en.invoices.createJobDraft);
  expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ jobId: "job", paymentDueDays: 30, sessionToken: "synthetic" }));
  expect(state.navigate).toHaveBeenCalledWith("/invoices/draft");
});

it.each(["draft", "issued", "paid"])("opens an existing %s invoice without creating another", async status => {
  state.search = "?job=job"; state.selected = { ...ready, reason: "existing", existing: { id: "invoice", number: "INV-1", status } };
  await render();
  expect(host.querySelector('a[href="/invoices/invoice"]')).not.toBeNull();
  expect(host.textContent).not.toContain(en.invoices.createJobDraft);
  expect(state.create).not.toHaveBeenCalled();
});

it("retains the selected job in prerequisite return navigation and includes the historical association entry", async () => {
  state.search = "?job=job"; state.selected = { ...ready, reason: "not_approved" };
  await render();
  expect(host.querySelector('a[href="/jobs/job?invoiceReturn=1"]')).not.toBeNull();
  state.selected = { ...ready, reason: "missing_relationship" }; await render();
  expect(host.textContent).toContain("Historical owner association");
  expect(host.textContent).not.toContain(en.invoices.createJobDraft);
});

it("denies read-only managers before candidate queries", async () => {
  state.user = { _id: "reader", role: "manager", canViewFinancials: true };
  await render();
  expect(host.textContent).toContain(en.invoiceCreation.denied);
  expect(state.calls.every(([, args]) => args === "skip")).toBe(true);
});

it("offers bounded pagination and honest empty/loading states", async () => {
  state.rows = []; state.status = "LoadingFirstPage"; await render();
  expect(host.querySelector('[role="status"]')).not.toBeNull();
  state.status = "CanLoadMore"; await render();
  expect(host.textContent).toContain(en.invoiceCreation.empty);
  await clickText(en.invoiceCreation.more); expect(state.more).toHaveBeenCalledWith(20);
});

it("hands commercial accounts to the existing billing component", async () => {
  state.search = "?billing=commercial"; await render();
  const select = host.querySelector("select")!;
  await act(async () => { select.value = "account"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(state.navigate).toHaveBeenCalledWith("/invoices/new?billing=commercial&account=account");
  state.search = "?billing=commercial&account=account"; await render();
  expect(host.textContent).toContain("Commercial account");
  expect(state.calls.find(([name]) => name.endsWith(":list"))[1]).toBe("skip");
});

it("keeps invoice creation labels translated", () => {
  expect(Object.keys(en.invoiceCreation).sort()).toEqual(Object.keys(es.invoiceCreation).sort());
  expect(Object.keys(en.invoiceCreation.reasons).sort()).toEqual(Object.keys(es.invoiceCreation.reasons).sort());
});

it("makes the empty invoice workspace actionable and starts with all statuses", async () => {
  await render(CommercialInvoiceListPage);
  expect(host.querySelectorAll('a[href="/invoices/new"]').length).toBe(2);
  expect(state.calls.find(([name]) => name.endsWith(":listByCompany"))[1].status).toBeUndefined();
  state.user = { _id: "reader", role: "manager", canViewFinancials: true };
  await render(CommercialInvoiceListPage);
  expect(host.querySelector('a[href="/invoices/new"]')).toBeNull();
});

it.each([false, true])("keeps invoice-only managers out of pricing controls with financial viewing %s", async canViewFinancials => {
  state.user = { _id: "manager", role: "manager", canManageInvoices: true, canViewFinancials };
  state.search = "?job=job";
  for (const reason of ["price_pending", "consent_pending", "add_ons_unconfirmed", "legacy_unverified", "invalid_snapshot"]) {
    state.selected = { ...ready, reason };
    await render();
    expect(host.textContent).toContain(en.invoiceCreation.askPricing);
    expect(host.textContent).not.toContain("Existing pricing controls");
  }
  expect(state.calls.some(([name, args]) => name.endsWith(":list") && args !== "skip")).toBe(true);
  state.selected = ready; await render();
  await clickText(en.invoices.createJobDraft);
  expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ jobId: "job" }));
  expect(state.navigate).toHaveBeenCalledWith("/invoices/draft");
});

it("shows pricing controls for a manager with the existing pricing capability", async () => {
  state.user = { _id: "manager", role: "manager", canManageInvoices: true, canManageSalesAndCommercial: true };
  state.search = "?job=job"; state.selected = { ...ready, reason: "price_pending" };
  await render();
  expect(host.textContent).toContain("Existing pricing controls");
  expect(host.textContent).not.toContain(en.invoiceCreation.askPricing);
});

it("refreshes the selected cleaning into pricing without duplicating controls", async () => {
  state.search = "?job=job"; state.selected = { ...ready, client: null, reason: "missing_relationship" };
  await render();
  const done = state.associated!;
  state.selected = { ...ready, client: "Alex Customer", reason: "price_pending", amountCents: null };
  await render();
  await act(async () => done());
  expect(host.textContent).toContain(en.historicalClient.success);
  expect([...host.querySelectorAll("p")].filter(p => p.textContent === "Existing pricing controls")).toHaveLength(1);
  expect(host.textContent).not.toContain(en.invoices.createJobDraft);
});

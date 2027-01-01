// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { RecurringInvoiceDocument } from "../RecurringInvoiceDocument";
const state = vi.hoisted(() => ({ locale: "en", perform: vi.fn(), commit: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, args?: any) => {
  const value = key.split(".").reduce((o: any, k) => o?.[k], state.locale === "es" ? es : en);
  return typeof value === "string" ? value.replace(/\{\{(\w+)\}\}/g, (_, k) => String(args?.[k] ?? "")) : key;
} }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "owner" } }) }));
vi.mock("wouter", () => ({ Link: ({ href, children }: any) => createElement("a", { href }, children) }));
vi.mock("./ServiceAgreementCard", () => ({ ServiceAgreementCard: () => null }));
vi.mock("convex/react", () => ({ useMutation: (ref: any) => getFunctionName(ref) === "proposalActivation:commit" ? state.commit : state.perform,
  useQuery: (ref: any, args: any) => args === "skip" ? undefined : getFunctionName(ref) === "recurringFinancialOperations:operationStatus" ? null : getFunctionName(ref) === "recurringFinancialOperations:workspace" ? {
    digest: "review", state: "active", obligations: [], history: [], lifecycle: [], invoices: [], limited: false, jobs: [{ id: "job1", date: "2099-01-01", state: "approved" }], amendments: []
  } : { issueId: "issue", revision: 1, digest: "accepted", customerName: "Customer", address: "1 Main", publicScope: "Accepted scope", basis: "per_service", amountCents: 16500,
    timezone: "America/New_York", frequency: "weekly", jobTypes: [], properties: [{ id: "property", name: "Site", address: "1 Main" }], canCreateProperty: false,
    recurringSchedules: [], recurringAccounts: [], financialContract: contract, actions: [{ intent: "recurring", allowed: true, reason: "", result: null }] } }));
import { ProposalActivationPanel } from "./ProposalActivationPanel";
import { RecurringFinancialPanel } from "./RecurringFinancialPanel";
const contract = { version: 1, currency: "usd", basis: "per_service", frequency: "weekly", timezone: "America/New_York", serviceInvoiceTiming: "after_approval",
  monthlyInvoiceTiming: "calendar_month_arrears", periodDefinition: "half_open_local_calendar_month", firstPartialPeriod: "full", finalPartialPeriod: "omit", pause: "suspend_future_months",
  lines: [{ lineId: "base", name: "Service", amountCents: 15000, period: "per_service" }, { lineId: "extra", name: "Extra", amountCents: 1500, period: "per_service" },
    { lineId: "initial", name: "Initial", amountCents: 5000, period: "initial" }, { lineId: "monthly", name: "Monthly", amountCents: 2500, period: "monthly" }] };
const auth = { userId: "owner" as any, sessionToken: "isolated" };
beforeEach(() => { state.locale = "en"; state.perform.mockReset(); state.commit.mockReset(); });
describe("recurring completion UI and public invoice document", () => {
  it.each(["en", "es"])("reviews the same exact accepted billing terms in %s without creating records", locale => {
    state.locale = locale;
    const html = renderToStaticMarkup(createElement(ProposalActivationPanel, { auth, proposalId: "proposal" as any }));
    expect(html).toMatch(/215[.,]00/); expect(html).toMatch(/165[.,]00/); expect(html).toMatch(/25[.,]00/);
    expect(html).toContain("America/New_York"); expect(html).toContain("Accepted scope");
    expect(state.commit).not.toHaveBeenCalled(); expect(state.perform).not.toHaveBeenCalled();
    expect(html).not.toContain("recurringOperations.");
  });
  it.each(["en", "es"])("prints only frozen customer invoice fields in %s, with no artificial job", locale => {
    state.locale = locale;
    const html = renderToStaticMarkup(createElement(RecurringInvoiceDocument, { number: "INV-1", customer: "Customer", totalCents: 2500,
      summary: { kind: "monthly", scope: "Accepted public scope", address: "1 Main", timezone: "America/New_York", periodStart: "2099-01-01", periodEndExclusive: "2099-02-01", lines: [{ name: "Monthly", cents: 2500 }], privateNote: "PRIVATE CREDENTIALS" } as any }));
    expect(html).toContain("2099-01-31"); expect(html).toContain("25.00"); expect(html).not.toMatch(/PRIVATE|CREDENTIALS|jobId|contextId|Phase 04/);
    expect(html).not.toContain("recurringOperations.");
  });
  it("requires confirmation and reuses the exact same operation after an uncertain response", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    state.perform.mockRejectedValueOnce(Error("lost response")).mockResolvedValueOnce({ status: "completed" });
    const host = document.createElement("div"), root = createRoot(host);
    await act(async () => root.render(createElement(RecurringFinancialPanel, { auth, contextId: "context" as any })));
    const button = host.querySelector<HTMLButtonElement>('button.btn-primary')!;
    expect(button.disabled).toBe(true);
    const textarea = host.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Reviewed accepted charges"); textarea.dispatchEvent(new Event("input", { bubbles: true })); });
    const job = host.querySelectorAll<HTMLSelectElement>("select")[1];
    await act(async () => { job.value = "job1"; job.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await act(async () => button.click());
    await act(async () => button.click());
    expect(state.perform).toHaveBeenCalledTimes(2);
    expect(state.perform.mock.calls[0][0]).toEqual(state.perform.mock.calls[1][0]);
    await act(async () => root.unmount()); vi.unstubAllGlobals();
  });
});

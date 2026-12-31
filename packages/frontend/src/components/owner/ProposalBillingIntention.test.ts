// @vitest-environment jsdom
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { ProposalBillingIntention, FinancialContractSummary } from "./ProposalBillingIntention";
import { ProposalContentView } from "../ProposalContentView";
import { proposalFormFromRecord } from "./proposalEditorModel";
import { workspaceContent } from "./proposalWorkspaceState";
import type { RecurringFinancialContract } from "../../../../../convex/lib/recurringFinancialContract";
const language = vi.hoisted(() => ({ current: "en" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: language.current }, t: (key: string, args?: any) => {
  const v = key.split(".").reduce((o: any, k) => o?.[k], (args?.lng ?? language.current) === "es" ? es : en);
  return typeof v === "string" ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(args?.[k] ?? "")) : key;
} }) }));
const contract: RecurringFinancialContract = { version: 1, currency: "usd", basis: "per_service", frequency: "weekly", timezone: "America/New_York",
  serviceInvoiceTiming: "after_approval", monthlyInvoiceTiming: "calendar_month_arrears", periodDefinition: "half_open_local_calendar_month",
  firstPartialPeriod: "full", finalPartialPeriod: "omit", pause: "suspend_future_months",
  lines: [{ lineId: "base", name: "Service", period: "per_service", amountCents: 15000 }, { lineId: "extra", name: "Extra", period: "per_service", amountCents: 1500 },
    { lineId: "initial", name: "Initial", period: "initial", amountCents: 5000 }, { lineId: "monthly", name: "Monthly", period: "monthly", amountCents: 2500 }] };
describe("billing intention authoring and shared customer document", () => {
  it.each(["en", "es"])("shows all exact obligations and invoice policies in %s", locale => {
    language.current = locale;
    const html = renderToStaticMarkup(createElement(FinancialContractSummary, { contract, locale }));
    for (const amount of [215, 165, 25]) expect(html).toContain(amount.toFixed(2).replace(".", locale === "es" ? "," : "."));
    expect(html).toContain("America/New_York");
    expect(html).toContain(locale === "es" ? "mes activo no tiene servicios" : "active month has no services");
    expect(html).not.toContain("recurringBilling.");
  });
  it.each(["en", "es"])("uses the same financial summary in private preview and issued/print %s content", locale => {
    language.current = locale;
    const content = { company: { companyName: "Company" }, clientName: "Client", presentation: { locale: locale as "en" | "es" }, financialContract: contract,
      proposal: { title: "Service", scopeOfWork: "Public scope", oneTimePriceLabel: "$999.00", totals: { oneTimeTotalLabel: "$999.00" } } };
    for (const draft of [true, false]) {
      const html = renderToStaticMarkup(createElement(ProposalContentView, { content, draft, issueNumber: draft ? undefined : 1 }));
      expect(html).toContain(locale === "es" ? "215,00" : "215.00"); expect(html).not.toContain("999.00"); expect(html).toContain("Public scope");
      expect(html).not.toMatch(/PRIVATE|fixture|Phase 04|debug/);
    }
  });
  it("does not require recurring questions for simple one-time preparation", () => {
    const html = renderToStaticMarkup(createElement(ProposalBillingIntention, { value: "", onChange: () => {}, lines: [], frequency: "one_time" }));
    expect(html).not.toContain('type="checkbox"'); expect(html).not.toContain('type="number"');
  });
  it("keeps incomplete answers and valid per-service amounts through draft serialization", () => {
    const billingIntention = { version: 1, basis: "per_service", baseCents: 15000, extras: [] };
    const form = proposalFormFromRecord({ billingIntention });
    expect(workspaceContent(form, [], false).billingIntention).toEqual(billingIntention);
    expect(workspaceContent(form, [], false).monthlyPriceCents).toBeUndefined();
    expect(workspaceContent(form, [], false).oneTimePriceCents).toBeUndefined();
  });
  it("requires explicit timing confirmation through labeled touch-sized controls", async () => {
    language.current = "en"; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div"), root = createRoot(host), onChange = vi.fn();
    await act(async () => root.render(createElement(ProposalBillingIntention, { value: JSON.stringify({ version: 1, basis: "per_service", baseCents: 15000, extras: [] }), onChange, lines: [], frequency: "weekly" })));
    const checkbox = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(false); expect(checkbox.closest("label")?.className).toContain("min-h-11");
    await act(async () => checkbox.click());
    expect(JSON.parse(onChange.mock.calls[0][0]).serviceInvoiceTiming).toBe("after_approval");
    expect(host.querySelector('[role="status"]')).toBeTruthy();
    await act(async () => root.unmount()); vi.unstubAllGlobals();
  });
});

import { v, type Infer } from "convex/values";
import { proposalAddOnLineAmount, type ProposalAddOnLine } from "./proposalAddOnLineItems";

export const financialPeriod = v.union(v.literal("per_service"), v.literal("initial"), v.literal("monthly"));
const partial = v.union(v.literal("full"), v.literal("omit"));
/** Optional answers are intentional: private preparation is not customer consent. */
export const billingIntention = v.object({
  version: v.literal(1), basis: v.literal("per_service"), baseCents: v.optional(v.number()),
  timezone: v.optional(v.string()),
  serviceInvoiceTiming: v.optional(v.literal("after_approval")),
  monthlyInvoiceTiming: v.optional(v.literal("calendar_month_arrears")),
  firstPartialPeriod: v.optional(partial), finalPartialPeriod: v.optional(partial),
  pause: v.optional(v.literal("suspend_future_months")),
  extras: v.array(v.object({ lineId: v.string(), period: financialPeriod })),
});
export const recurringFinancialContract = v.object({
  version: v.literal(1), currency: v.literal("usd"), basis: v.literal("per_service"),
  frequency: v.union(v.literal("weekly"), v.literal("biweekly"), v.literal("monthly")),
  timezone: v.string(), serviceInvoiceTiming: v.literal("after_approval"),
  monthlyInvoiceTiming: v.literal("calendar_month_arrears"),
  periodDefinition: v.literal("half_open_local_calendar_month"),
  firstPartialPeriod: partial, finalPartialPeriod: partial,
  pause: v.literal("suspend_future_months"),
  lines: v.array(v.object({ lineId: v.string(), name: v.string(), amountCents: v.number(), period: financialPeriod })),
});
export type BillingIntention = Infer<typeof billingIntention>;
export type RecurringFinancialContract = Infer<typeof recurringFinancialContract>;
export function checkedRecurringCents(n: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 100_000_000) throw Error("Invalid recurring amount");
  return n;
}
export function validateRecurringContract(c: RecurringFinancialContract) {
  if (c.version !== 1 || c.currency !== "usd" || c.basis !== "per_service" ||
      !["weekly", "biweekly", "monthly"].includes(c.frequency) ||
      c.serviceInvoiceTiming !== "after_approval" || c.monthlyInvoiceTiming !== "calendar_month_arrears" ||
      c.periodDefinition !== "half_open_local_calendar_month" || c.pause !== "suspend_future_months" ||
      !["full", "omit"].includes(c.firstPartialPeriod) || !["full", "omit"].includes(c.finalPartialPeriod)) throw Error("Unsupported recurring contract");
  new Intl.DateTimeFormat("en", { timeZone: c.timezone }).format(0);
  if (!c.lines.length || c.lines.length > 21 || c.lines[0].lineId !== "base" || c.lines[0].period !== "per_service") throw Error("Invalid recurring lines");
  const ids = new Set<string>();
  for (const l of c.lines) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(l.lineId) || ids.has(l.lineId) || !l.name.trim() || l.name.length > 200 ||
        !["per_service", "initial", "monthly"].includes(l.period)) throw Error("Invalid recurring line identity");
    ids.add(l.lineId); checkedRecurringCents(l.amountCents);
  }
  const totals = recurringBreakdown(c);
  if (totals.subsequent <= 0) throw Error("Service price must be positive");
  return c;
}
export function recurringBreakdown(c: RecurringFinancialContract) {
  const sum = (p: string) => c.lines.filter(l => l.period === p).reduce((a, l) => checkedRecurringCents(a + checkedRecurringCents(l.amountCents)), 0);
  const subsequent = sum("per_service"), initial = sum("initial"), monthly = sum("monthly");
  return { subsequent, initial, first: checkedRecurringCents(subsequent + initial), monthly };
}
/** All source line IDs and prices come from the saved selections, never a live catalog. */
export function prepareRecurringContract(p: { billingIntention?: BillingIntention; serviceFrequency?: string; addOnLineItems?: ProposalAddOnLine[] }) {
  const b = p.billingIntention;
  if (!b) return { missing: [] as string[], contract: undefined };
  if (b.version !== 1 || b.basis !== "per_service") return { missing: ["invalid"], contract: undefined };
  const missing: string[] = [];
  if (b.baseCents === undefined) missing.push("base");
  if (!b.timezone) missing.push("timezone");
  if (!b.serviceInvoiceTiming) missing.push("serviceTiming");
  if (!["weekly", "biweekly", "monthly"].includes(p.serviceFrequency ?? "")) missing.push("frequency");
  const source = p.addOnLineItems ?? [], ids = new Set(source.map(l => l.lineItemId));
  if (b.extras.length !== source.length || new Set(b.extras.map(l => l.lineId)).size !== b.extras.length || b.extras.some(l => !ids.has(l.lineId))) missing.push("periods");
  const monthly = b.extras.some(l => l.period === "monthly");
  if (monthly && (!b.monthlyInvoiceTiming || !b.firstPartialPeriod || !b.finalPartialPeriod || !b.pause)) missing.push("monthlyTerms");
  const lines: RecurringFinancialContract["lines"] = [{ lineId: "base", name: "Service", amountCents: b.baseCents ?? 0, period: "per_service" }];
  for (const line of source) {
    const period = b.extras.find(l => l.lineId === line.lineItemId)?.period;
    const amount = proposalAddOnLineAmount(line);
    if (!period || amount === null) { missing.push("finalize"); continue; }
    // The old monthly/once selection cannot silently be converted.
    if ((period === "monthly") !== (line.billingCadence === "monthly")) missing.push("cadence");
    lines.push({ lineId: line.lineItemId, name: line.name, amountCents: amount, period });
  }
  if (missing.length) return { missing, contract: undefined };
  const contract: RecurringFinancialContract = { version: 1, currency: "usd", basis: "per_service",
    frequency: p.serviceFrequency as RecurringFinancialContract["frequency"], timezone: b.timezone!,
    serviceInvoiceTiming: "after_approval", monthlyInvoiceTiming: "calendar_month_arrears",
    periodDefinition: "half_open_local_calendar_month", firstPartialPeriod: b.firstPartialPeriod ?? "omit",
    finalPartialPeriod: b.finalPartialPeriod ?? "omit", pause: "suspend_future_months", lines };
  try { validateRecurringContract(contract); } catch { return { missing: ["invalid"], contract: undefined }; }
  return { missing, contract };
}

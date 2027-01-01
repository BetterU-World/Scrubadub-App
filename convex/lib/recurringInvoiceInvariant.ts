import { calculateInvoiceTotals } from "./invoiceAddOnLineItems";
import { civilDate } from "./residentialDates";
function invalid(reason: string): never { throw Error(`Recurring review required: ${reason}`); }
export function assertRecurringInvoice(i: any) {
  const s = i.recurringSource;
  if (i.invoiceType !== "recurring" || !i.companyId || !i.clientRelationshipId || !i.billToSnapshot ||
      i.commercialAccountId || i.sourceJobId || i.jobPricingSnapshot || !s || !["service", "monthly"].includes(s.kind) ||
      !s.billingTimezone || !s.publicScope || !s.propertyAddress ||
      (s.kind === "monthly" ? !s.periodStart || !s.periodEndExclusive || !!s.serviceDate : !s.serviceDate || !!s.periodStart || !!s.periodEndExclusive) ||
      !s.lines?.length || s.lines.length > 21 || s.obligationIds?.length !== s.lines.length || new Set(s.obligationIds).size !== s.lines.length ||
      s.lines.some((l: any, n: number) => l.obligationId !== s.obligationIds[n] || !l.issueId || !l.versionId || !l.lineId || !l.name || !Number.isSafeInteger(l.amountCents) || l.amountCents < 0) ||
      !Array.isArray(i.jobIds) || (s.kind === "monthly" ? i.jobIds.length !== 0 : i.jobIds.length !== 1)) invalid("invalid recurring invoice provenance");
  new Intl.DateTimeFormat("en", { timeZone: s.billingTimezone }).format(0);
  if (s.kind === "monthly") {
    const start = civilDate(s.periodStart); start.setUTCMonth(start.getUTCMonth() + 1);
    if (!s.periodStart.endsWith("-01") || start.toISOString().slice(0, 10) !== s.periodEndExclusive) invalid("invalid billing month");
  } else civilDate(s.serviceDate);
  if (!Number.isSafeInteger(i.paymentDueDays) || i.paymentDueDays < 0 || i.paymentDueDays > 365 || (["issued", "paid"].includes(i.status) && (!i.issueDate || !i.dueDate))) invalid("invalid invoice dates");
  const t = calculateInvoiceTotals(s.lines.filter((l: any) => l.lineId === "base").reduce((a: number, l: any) => a + l.amountCents, 0), s.lines.filter((l: any) => l.lineId !== "base").map((l: any) => ({ lineTotalCents: l.amountCents })), 0);
  if (t.totalCents <= 0 || ["subtotalCents", "baseSubtotalCents", "addOnSubtotalCents", "taxCents", "totalCents"].some(k => i[k] !== t[k as keyof typeof t])) invalid("invalid recurring invoice totals");
}

import { stablePricingFingerprint } from "./estimateProposalTransfer";
import type { QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { assertRecurringInvoice } from "./recurringInvoiceInvariant";
import { validateRecurringContract } from "./recurringFinancialContract";
/** Shared owner/client/document/payment boundary; structured origin validity alone is insufficient. */
export async function assertRecurringInvoiceProvenance(ctx: Pick<QueryCtx, "db">, invoice: Doc<"invoices">) {
  if (invoice.invoiceType !== "recurring") return;
  assertRecurringInvoice(invoice);
  const s = invoice.recurringSource!, c = await ctx.db.get(s.contextId);
  if (!c || c.companyId !== invoice.companyId || c.clientRelationshipId !== invoice.clientRelationshipId || c.timezone !== s.billingTimezone) throw Error("Invalid recurring invoice context");
  if (invoice.status === "void") return; // Frozen history remains readable; released allocations are not payable.
  const allocations = await ctx.db.query("recurringInvoiceAllocations").withIndex("by_invoiceId", q => q.eq("invoiceId", invoice._id)).take(22);
  if (allocations.length !== s.obligationIds.length) throw Error("Recurring allocation requires review");
  for (const line of s.lines) {
    const o = await ctx.db.get(line.obligationId), v = await ctx.db.get(line.versionId), issue = await ctx.db.get(line.issueId);
    if (!o || !v || !issue || o.companyId !== invoice.companyId || v.companyId !== invoice.companyId || issue.companyId !== invoice.companyId ||
        o.contextId !== c._id || v.contextId !== c._id || o.versionId !== v._id || o.issueId !== issue._id || v.issueId !== issue._id ||
        o.activeInvoiceId !== invoice._id || o.amountCents !== line.amountCents || o.name !== line.name || o.lineId !== line.lineId ||
        (invoice.status !== "paid" && (o.state !== "allocated" || c.status === "review_required")) ||
        allocations.filter(a => a.companyId === invoice.companyId && a.obligationId === o._id && a.state === "active").length !== 1) throw Error("Recurring allocation requires review");
    validateRecurringContract(v.contract);
    const acceptedLine = v.contract.lines.find(l => l.lineId === o.lineId);
    if (!acceptedLine || acceptedLine.amountCents !== o.amountCents || acceptedLine.period !== o.period ||
        v.publicScope !== s.publicScope || issue.content.proposal.propertyAddress !== s.propertyAddress ||
        stablePricingFingerprint(issue.content.financialContract) !== stablePricingFingerprint(v.contract)) throw Error("Invalid accepted invoice source");
    if (s.kind === "monthly") {
      if (o.period !== "monthly" || o.jobId || o.periodStart !== s.periodStart || o.periodEndExclusive !== s.periodEndExclusive) throw Error("Invalid monthly invoice source");
    } else {
      const job = o.jobId ? await ctx.db.get(o.jobId) : null;
      if (!job || job.companyId !== invoice.companyId || job.clientRelationshipId !== invoice.clientRelationshipId || job.propertyId !== c.propertyId ||
          job._id !== invoice.jobIds[0] || job.recurringFinancialSource?.contextId !== c._id || job.recurringFinancialSource.versionId !== v._id ||
          o.period === "monthly" || o.serviceDate !== s.serviceDate || (invoice.status !== "paid" && job.status !== "approved")) throw Error("Invalid service invoice source");
    }
  }
  const attempts = await ctx.db.query("invoicePaymentAttempts").withIndex("by_invoiceId", q => q.eq("invoiceId", invoice._id)).take(101);
  if (attempts.length > 100 || attempts.some(a => a.companyId !== invoice.companyId || a.clientRelationshipId !== invoice.clientRelationshipId ||
      a.invoiceType !== "recurring" || a.amountCents !== invoice.totalCents || a.currency !== "usd")) throw Error("Recurring payment provenance requires review");
}

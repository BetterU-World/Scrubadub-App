import type { Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { invoiceEvidence } from "./subscriptionReliabilityModel";

export async function applyInvoiceEvidence(ctx: MutationCtx, company: Doc<"companies">, evidence: Infer<typeof invoiceEvidence>) {
  if (evidence.customerId !== company.stripeCustomerId) throw new Error("Invoice customer mismatch");
  const old = await ctx.db.query("subscriptionPaymentEvidence").withIndex("by_invoiceId", q => q.eq("invoiceId", evidence.invoiceId)).unique();
  if (old && (old.companyId !== company._id || old.customerId !== evidence.customerId || old.subscriptionId !== evidence.subscriptionId)) throw new Error("Invoice identity conflict");
  const verifiedFirst = evidence.firstAttempt && evidence.failedAt !== undefined ? evidence.failedAt : undefined;
  const firstFailureAt = old?.firstFailureAt === undefined ? verifiedFirst : verifiedFirst === undefined ? old.firstFailureAt : Math.min(old.firstFailureAt, verifiedFirst);
  // A paid invoice is a durable tombstone: delayed failure snapshots cannot reopen it.
  const recoveredAt = old?.recoveredAt === undefined ? evidence.paidAt : evidence.paidAt === undefined ? old.recoveredAt : Math.min(old.recoveredAt, evidence.paidAt);
  const failureTimes = [old?.lastFailureAt, evidence.failedAt].filter((at): at is number => at !== undefined);
  const lastFailureAt = failureTimes.length ? Math.max(...failureTimes) : undefined;
  // An invoice cannot legitimately fail after it was paid. Preserve both facts
  // as uncertainty rather than granting access or inventing another episode.
  const conflicting = !!old?.conflicting || (recoveredAt !== undefined && lastFailureAt !== undefined && lastFailureAt > recoveredAt);
  const established = company.subscriptionEntitlementEstablishedAt;
  const graceEligible = !!old?.graceEligible || (firstFailureAt !== undefined && established !== undefined && established <= firstFailureAt);
  const next = { companyId: company._id, customerId: evidence.customerId, subscriptionId: evidence.subscriptionId,
    invoiceId: evidence.invoiceId, firstFailureAt, lastFailureAt, recoveredAt, conflicting,
    unresolved: recoveredAt === undefined || conflicting, graceEligible };
  const provenance = verifiedFirst !== undefined && (old?.firstFailureAt === undefined || verifiedFirst < old.firstFailureAt)
    ? evidence.failureEventId : old?.failureEventId;
  const nextWithProvenance = { ...next, failureEventId: provenance };
  if (!old) await ctx.db.insert("subscriptionPaymentEvidence", nextWithProvenance);
  else if (Object.entries(nextWithProvenance).some(([key, value]) => old[key as keyof typeof old] !== value)) await ctx.db.patch(old._id, nextWithProvenance);
  if (evidence.establishesEntitlement && evidence.paidAt !== undefined &&
      (company.subscriptionPriorPaidAt === undefined || evidence.paidAt < company.subscriptionPriorPaidAt))
    await ctx.db.patch(company._id, { subscriptionPriorPaidAt: evidence.paidAt, billingRevision: (company.billingRevision ?? 0) + 1 });
  if (evidence.establishesEntitlement && evidence.paidAt !== undefined && company.stripeSubscriptionId === evidence.subscriptionId &&
      (established === undefined || evidence.paidAt < established)) {
    await ctx.db.patch(company._id, { subscriptionEntitlementEstablishedAt: evidence.paidAt });
  }
}

/** Keep the episode's earliest start until every known obligation has recovered. */
export async function delinquencyPatch(ctx: MutationCtx, company: Doc<"companies">, subscriptionId: string) {
  const pending = await ctx.db.query("subscriptionPaymentEvidence")
    .withIndex("by_companyId_subscriptionId_unresolved", q => q.eq("companyId", company._id).eq("subscriptionId", subscriptionId).eq("unresolved", true)).take(101);
  if (pending.length === 0) return { subscriptionDelinquencyStartedAt: undefined, subscriptionDelinquencyUncertain: false };
  const starts = pending.flatMap(row => row.firstFailureAt === undefined ? [] : [row.firstFailureAt]);
  if (company.stripeSubscriptionId === subscriptionId && company.subscriptionDelinquencyStartedAt !== undefined) starts.push(company.subscriptionDelinquencyStartedAt);
  return {
    subscriptionDelinquencyStartedAt: starts.length ? Math.min(...starts) : undefined,
    subscriptionDelinquencyUncertain: pending.length > 100 || pending.some(row => row.conflicting || row.firstFailureAt === undefined || !row.graceEligible),
  };
}

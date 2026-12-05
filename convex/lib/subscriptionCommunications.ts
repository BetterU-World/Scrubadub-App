import { storedSubscriptionPeriodEndMs } from "./stripeSubscriptionCompatibility";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Infer } from "convex/values";
import { internal } from "../_generated/api";
import { lifecycleSignal } from "./subscriptionNoticeModel";
import { companySubscriptionEligibility } from "./subscriptionGating";
import { DAY, type BillingSnapshot, type NoticePlan } from "./subscriptionPolicy";
export type LifecycleSignal = Infer<typeof lifecycleSignal>;
export const customerNoticesEnabled = () => process.env.SCRUB_ENABLE_SUBSCRIPTION_NOTICES === "true" && process.env.SCRUB_SUBSCRIPTION_EMAIL_OWNER === "scrub";
const end = (c: Doc<"companies">) => c.subscriptionCancelAt ?? (c.cancelAtPeriodEnd ? storedSubscriptionPeriodEndMs(c.currentPeriodEnd) : undefined);
/** Retain live replacement evidence before an independent reconciliation can erase the old boundary.
 * This is a handoff, not entitlement: outbox reconciliation still requires the replacement's verified identity. */
export async function retainLiveReactivation(ctx: MutationCtx, company: Doc<"companies">, replacementId: string, liveAt?: number) {
  if (!customerNoticesEnabled() || liveAt === undefined || liveAt > Date.now() + 60000 || Date.now() - liveAt >= DAY ||
      !company.stripeSubscriptionId || company.stripeSubscriptionId === replacementId || company.subscriptionIdentityState !== "verified") return;
  const previous = await companySubscriptionEligibility(ctx, company);
  if (previous.allowsOperations || previous.restrictionAt === null || previous.restrictionAt >= liveAt) return;
  const signal: LifecycleSignal = { kind: "reactivated", targetAt: liveAt, occurredAt: liveAt,
    semanticKey: `${company._id}:${replacementId}:reactivated:${company.stripeSubscriptionId}:${replacementId}` };
  const pending = company.pendingSubscriptionNoticeSignals ?? [];
  if (pending.some(item => item.semanticKey === signal.semanticKey)) return; // Never restart the live window.
  await ctx.db.patch(company._id, { pendingSubscriptionNoticeSignals: [...pending.filter(item => item.kind !== "reactivated"), signal] });
}
/** Called in the canonical write transaction ONLY for a live signed event or authenticated provider verification.
 * Background reconciliation deliberately omits liveAt, so repairs never become lifecycle mail producers. */
export async function stageSubscriptionCommunications(ctx: MutationCtx, before: Doc<"companies">, after: Doc<"companies">, liveAt?: number) {
  if (!customerNoticesEnabled() || liveAt === undefined || liveAt > Date.now() + 60000 || Date.now() - liveAt >= DAY || !after.stripeSubscriptionId || !after.stripeCustomerId) return;
  const previous = await companySubscriptionEligibility(ctx, before), current = await companySubscriptionEligibility(ctx, after);
  if (after.subscriptionIdentityState !== "verified" || current.state === "unresolved") return;
  const signals: LifecycleSignal[] = [];
  function push(kind: LifecycleSignal["kind"], targetAt: number, episode = String(targetAt)) { signals.push({ kind, targetAt, occurredAt: liveAt!, semanticKey: `${after._id}:${after.stripeSubscriptionId}:${kind}:${episode}` }); }
  if (after.subscriptionDelinquencyStartedAt !== undefined && (after.subscriptionDelinquencyStartedAt !== before.subscriptionDelinquencyStartedAt || before.subscriptionStatus !== after.subscriptionStatus) && !after.subscriptionDelinquencyUncertain)
    push("payment_failed", after.subscriptionDelinquencyStartedAt);
  if (before.subscriptionDelinquencyStartedAt !== undefined && after.subscriptionDelinquencyStartedAt === undefined && current.allowsOperations && before.stripeSubscriptionId === after.stripeSubscriptionId)
    push("payment_recovered", before.subscriptionDelinquencyStartedAt);
  if (before.stripeSubscriptionId && before.stripeSubscriptionId !== after.stripeSubscriptionId && !previous.allowsOperations && current.allowsOperations)
    push("reactivated", liveAt, `${before.stripeSubscriptionId}:${after.stripeSubscriptionId}`);
  // Invoice-paid and subscription-active can arrive in either order. Reuse the durable paid tombstone, never infer recovery from a redirect.
  if (before.subscriptionStatus === "past_due" && after.subscriptionStatus === "active" && after.subscriptionDelinquencyStartedAt === undefined && current.allowsOperations) {
    const recovered = await ctx.db.query("subscriptionPaymentEvidence").withIndex("by_companyId_subscriptionId_unresolved", q => q.eq("companyId", after._id).eq("subscriptionId", after.stripeSubscriptionId!).eq("unresolved", false)).order("desc").take(100);
    const row = recovered.find(r => r.firstFailureAt !== undefined && r.recoveredAt !== undefined && liveAt! >= r.recoveredAt && liveAt! - r.recoveredAt < DAY && !r.conflicting);
    if (row) push("payment_recovered", row.firstFailureAt!);
  }
  const oldEnd = end(before), newEnd = end(after);
  if (newEnd !== undefined && newEnd !== oldEnd && newEnd > liveAt) push("cancellation_scheduled", newEnd, `${newEnd}:${liveAt}`);
  if (oldEnd !== undefined && newEnd === undefined && current.allowsOperations && ["active", "trialing"].includes(after.subscriptionStatus ?? "")) push("cancellation_reversed", oldEnd, `${oldEnd}:${liveAt}`);
  if (current.enforced && !current.allowsOperations && current.restrictionAt !== null && previous.allowsOperations && after.subscriptionStatus === "canceled") push("access_ended", current.restrictionAt);
  if (signals.length) {
    // Durable handoff in the canonical transaction; the existing scan can recover a failed/interrupted provider refresh.
    const pending = new Map((after.pendingSubscriptionNoticeSignals ?? []).map(signal => [signal.kind, signal]));
    for (const signal of signals) pending.set(signal.kind, signal);
    await ctx.db.patch(after._id, { pendingSubscriptionNoticeSignals: [...pending.values()] });
  }
  for (const signal of signals) await ctx.scheduler.runAfter(0, internal.actions.subscriptionNotices.refresh, { subscriptionId: after.stripeSubscriptionId, customerId: after.stripeCustomerId, signal });
}
export function lifecyclePlans(signal: LifecycleSignal): Array<NoticePlan & { signal: LifecycleSignal; eventKey: string }> {
  const make = (kind: LifecycleSignal["kind"], dueAt: number, expiresAt: number) => ({ kind, targetAt: signal.targetAt, dueAt, expiresAt, signal: { ...signal, kind }, eventKey: `${signal.semanticKey}:${kind}` });
  if (signal.kind === "payment_failed") return [make("payment_failed", signal.targetAt, signal.targetAt + 12 * 3600000), make("grace_reminder", signal.targetAt + 2 * DAY, signal.targetAt + 3 * DAY), make("restricted", signal.targetAt + 3 * DAY, signal.targetAt + 4 * DAY)];
  if (signal.kind === "cancellation_scheduled") return [make("cancellation_scheduled", signal.occurredAt, signal.occurredAt + DAY), ...(signal.occurredAt <= signal.targetAt - 3 * DAY ? [make("cancellation_reminder", signal.targetAt - 3 * DAY, signal.targetAt - 2 * DAY)] : []), make("access_ended", signal.targetAt, signal.targetAt + DAY)];
  if (signal.kind === "access_ended") return [make(signal.kind, signal.targetAt, signal.targetAt + DAY)];
  return [make(signal.kind, signal.occurredAt, signal.occurredAt + DAY)];
}
/** Re-evaluate against current canonical facts in claim AND final send admission. */
export async function lifecycleNoticeApplicable(ctx: Pick<QueryCtx, "db">, company: Doc<"companies"> | null, snapshot: BillingSnapshot, signal: LifecycleSignal, sending = false) {
  if (!company || company.stripeSubscriptionId !== snapshot.subscriptionId || company.subscriptionIdentityState !== "verified") return false;
  const eligibility = await companySubscriptionEligibility(ctx, company);
  if (eligibility.state === "unresolved" || !["active", "trialing", "past_due", "canceled", "unpaid"].includes(snapshot.status)) return false;
  const episode = company.subscriptionDelinquencyStartedAt;
  switch (signal.kind) {
    case "payment_failed": case "grace_reminder": return ["active", "past_due"].includes(snapshot.status) && episode === signal.targetAt && !company.subscriptionDelinquencyUncertain && Date.now() < signal.targetAt + 3 * DAY && eligibility.source !== "complimentary";
    case "restricted": return ["active", "past_due", "unpaid"].includes(snapshot.status) && eligibility.enforced && episode === signal.targetAt && eligibility.source !== "complimentary" && (Date.now() < signal.targetAt + 3 * DAY ? !sending : !eligibility.allowsOperations && eligibility.restrictionAt === signal.targetAt + 3 * DAY);
    case "cancellation_scheduled": case "cancellation_reminder": return end(company) === signal.targetAt && !snapshot.renewing && eligibility.allowsOperations && (signal.kind !== "cancellation_reminder" || eligibility.source !== "complimentary");
    case "access_ended": return eligibility.source !== "complimentary" && eligibility.enforced && (Date.now() < signal.targetAt ? !sending && end(company) === signal.targetAt : !eligibility.allowsOperations && eligibility.restrictionAt === signal.targetAt);
    case "cancellation_reversed": return end(company) === undefined && snapshot.renewing && eligibility.allowsOperations;
    case "payment_recovered": return ["active", "trialing"].includes(snapshot.status) && episode === undefined && eligibility.allowsOperations;
    case "reactivated": return ["active", "trialing"].includes(snapshot.status) && eligibility.allowsOperations;
  }
}

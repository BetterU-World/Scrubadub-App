import { v, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { companySubscriptionEligibility } from "./subscriptionGating";
import { storedSubscriptionPeriodEndMs } from "./stripeSubscriptionCompatibility";
const nullableTime = v.union(v.number(), v.null());
export const ownerGuidance = v.object({
  kind: v.union(v.literal("none"), v.literal("grace"), v.literal("approaching"), v.literal("restricted"), v.literal("scheduled"), v.literal("ended"), v.literal("unresolved"), v.literal("unavailable")),
  deadlineAt: nullableTime, nextEvaluationAt: nullableTime, timezone: v.string(), enforced: v.boolean(),
  operationsAvailable: v.boolean(), verifiedAvailable: v.boolean(), complimentary: v.boolean(),
});
export type OwnerGuidance = Infer<typeof ownerGuidance>;
/** Presentation only: every decision is composed from the existing canonical/effective projection. */
export function subscriptionGuidance(company: Doc<"companies">, eligibility: Awaited<ReturnType<typeof companySubscriptionEligibility>>): OwnerGuidance {
  const now = eligibility.serverNow;
  const end = company.subscriptionCancelAt ?? (company.cancelAtPeriodEnd ? storedSubscriptionPeriodEndMs(company.currentPeriodEnd) : undefined);
  const trialEnd = company.subscriptionStatus === "trialing"
    ? company.subscriptionTrialEnd ?? storedSubscriptionPeriodEndMs(company.currentPeriodEnd) : undefined;
  // Missing rollout verification is an admin concern, not a request to purchase again.
  // Keep canonical eligibility unchanged and retain every established action/review condition.
  const legacyVerificationOnly = eligibility.state === "unresolved" && eligibility.reason === "billing_evidence_required" &&
    company.subscriptionIdentityState === undefined && !!company.stripeCustomerId && !!company.stripeSubscriptionId &&
    ["active", "trialing"].includes(company.subscriptionStatus ?? "") && !eligibility.enforced &&
    eligibility.effectiveAllowsOperations && eligibility.workspaceAccessAllowed &&
    eligibility.delinquencyStartedAt === null && !company.subscriptionDelinquencyUncertain &&
    eligibility.restrictionAt === null && !eligibility.cancellationScheduled &&
    (trialEnd === undefined || trialEnd > now);
  let kind: OwnerGuidance["kind"] = "none", deadlineAt: number | null = null, nextEvaluationAt = eligibility.nextEvaluationAt;
  if (eligibility.state === "unresolved") {
    kind = legacyVerificationOnly ? "none" : "unresolved";
    // Reuse the existing deadline refresh; quiet presentation must not outlive a known trial boundary.
    if (legacyVerificationOnly && trialEnd !== undefined) nextEvaluationAt = Math.min(nextEvaluationAt ?? Infinity, trialEnd);
  }
  else if (eligibility.enforced && !eligibility.allowsOperations) {
    kind = eligibility.restrictionAt !== null && ["scheduled_subscription_ended", "stripe_canceled"].includes(eligibility.reason) ? "ended" : "restricted";
    deadlineAt = eligibility.restrictionAt;
  } else if (eligibility.state === "grace" && eligibility.graceExpiresAt !== null) {
    deadlineAt = eligibility.graceExpiresAt;
    const approachingAt = deadlineAt - 24 * 3600000;
    kind = now >= approachingAt ? "approaching" : "grace";
    if (approachingAt > now) nextEvaluationAt = Math.min(nextEvaluationAt ?? Infinity, approachingAt);
  } else if (eligibility.cancellationScheduled && end !== undefined && end > now) { kind = "scheduled"; deadlineAt = end; }
  else if (!eligibility.effectiveAllowsOperations || !eligibility.workspaceAccessAllowed) kind = "unavailable";
  return { kind, deadlineAt, nextEvaluationAt, timezone: company.timezone, enforced: eligibility.enforced,
    operationsAvailable: eligibility.effectiveAllowsOperations, verifiedAvailable: eligibility.state === "full" && eligibility.effectiveAllowsOperations && eligibility.workspaceAccessAllowed,
    complimentary: eligibility.source === "complimentary" };
}
const evaluation = v.object({
  enforced: v.boolean(), allowsOperations: v.boolean(), effectiveAllowsOperations: v.boolean(), workspaceAccessAllowed: v.boolean(),
  serverNow: v.number(), nextEvaluationAt: nullableTime,
  state: v.optional(v.union(v.literal("full"), v.literal("grace"), v.literal("restricted"), v.literal("unresolved"))),
  rawStatus: v.optional(v.union(v.string(), v.null())), cancellationScheduled: v.optional(v.boolean()),
  delinquencyStartedAt: v.optional(nullableTime), graceExpiresAt: v.optional(nullableTime), restrictionAt: v.optional(nullableTime),
  reason: v.optional(v.string()), source: v.optional(v.union(v.literal("stripe"), v.literal("complimentary"), v.literal("none"))),
});
export const subscriptionProjection = v.object({
  subscriptionStatus: v.optional(v.string()), tier: v.optional(v.string()), currentPeriodEnd: v.optional(v.number()),
  cancelAtPeriodEnd: v.optional(v.boolean()), subscriptionCancelAt: v.optional(v.number()), subscriptionBecameInactiveAt: v.optional(v.number()),
  stripeCustomerId: v.optional(v.string()), companyBypassed: v.boolean(), planName: v.optional(v.string()), planPrice: v.optional(v.string()), scrubPlan: v.optional(v.string()),
  eligibility: v.union(v.null(), evaluation), ownerGuidance: v.union(v.null(), ownerGuidance),
});

/** Pure SCRUB policy. Raw Stripe status is never replaced by an application status. */
export const PAYMENT_FAILURE_GRACE_MS = 72 * 60 * 60 * 1000;
export type SubscriptionFacts = {
  subscriptionStatus?: string;
  subscriptionIdentityState?: "verified" | "conflict" | "unresolved";
  subscriptionDelinquencyStartedAt?: number;
  subscriptionDelinquencyUncertain?: boolean;
  subscriptionRestrictionAt?: number;
  cancelAtPeriodEnd?: boolean;
  subscriptionCancelAt?: number;
  currentPeriodEnd?: number;
  subscriptionTrialEnd?: number;
};

export function subscriptionEligibility(facts: SubscriptionFacts, complimentary: boolean, now = Date.now()) {
  const base = {
    rawStatus: facts.subscriptionStatus ?? null,
    cancellationScheduled: !!(facts.cancelAtPeriodEnd || facts.subscriptionCancelAt),
    delinquencyStartedAt: facts.subscriptionDelinquencyStartedAt ?? null,
    graceExpiresAt: facts.subscriptionDelinquencyStartedAt === undefined ? null : facts.subscriptionDelinquencyStartedAt + PAYMENT_FAILURE_GRACE_MS,
    restrictionAt: facts.subscriptionRestrictionAt ?? null,
  };
  const result = (state: "full" | "grace" | "restricted" | "unresolved", reason: string, source: "stripe" | "complimentary" | "none", restrictionAt = base.restrictionAt) =>
    ({ ...base, state, reason, source, restrictionAt, allowsOperations: state === "full" || state === "grace" });
  if (complimentary) return result("full", "complimentary", "complimentary", null);
  if (facts.subscriptionIdentityState === "conflict") return result("unresolved", "subscription_identity_conflict", "none");
  if (!facts.subscriptionStatus || facts.subscriptionIdentityState !== "verified") return result("unresolved", "billing_evidence_required", "none");
  const status = facts.subscriptionStatus;
  if (!["active", "trialing", "past_due"].includes(status)) return result("restricted", `stripe_${status}`, "stripe");
  const scheduledEnd = facts.subscriptionCancelAt ?? (facts.cancelAtPeriodEnd ? facts.currentPeriodEnd : undefined);
  if (scheduledEnd !== undefined && now >= scheduledEnd) return result("restricted", "scheduled_subscription_ended", "stripe", scheduledEnd);
  if (facts.subscriptionDelinquencyUncertain) return result("unresolved", "failure_evidence_required", "stripe");
  if (base.graceExpiresAt !== null) {
    return now < base.graceExpiresAt
      ? result("grace", "verified_payment_failure", "stripe", null)
      : result("restricted", "payment_failure_grace_expired", "stripe", base.graceExpiresAt);
  }
  if (status === "past_due") return result("unresolved", "failure_evidence_required", "stripe");
  if (status === "trialing" && (facts.subscriptionTrialEnd === undefined || now >= facts.subscriptionTrialEnd))
    return result("unresolved", "trial_conversion_evidence_required", "stripe");
  return result("full", status === "trialing" ? "stripe_trial_or_promotion" : "stripe_active", "stripe", null);
}

export function reliabilityEnforced() {
  return process.env.SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1 === "true";
}

/** UI can request re-evaluation, but never supplies a trusted clock or deadline. */
export function nextEligibilityEvaluation(eligibility: ReturnType<typeof subscriptionEligibility>, now: number, facts: SubscriptionFacts = {}) {
  if (!eligibility.allowsOperations || eligibility.source === "complimentary") return null;
  const dates = [eligibility.state === "grace" ? eligibility.graceExpiresAt : null,
    facts.subscriptionCancelAt ?? (facts.cancelAtPeriodEnd ? facts.currentPeriodEnd : null),
    eligibility.state === "full" && facts.subscriptionStatus === "trialing" ? facts.subscriptionTrialEnd : null]
    .filter((date): date is number => typeof date === "number" && date > now);
  return dates.length ? Math.min(...dates) : null;
}

import { defineTable } from "convex/server";
import { v } from "convex/values";

export const subscriptionIdentityState = v.union(v.literal("verified"), v.literal("conflict"), v.literal("unresolved"));
export const subscriptionReliabilityFields = {
  billingRevision: v.optional(v.number()),
  subscriptionIdentityState: v.optional(subscriptionIdentityState),
  subscriptionVerifiedAt: v.optional(v.number()),
  subscriptionRestrictionAt: v.optional(v.number()),
  subscriptionEntitlementEstablishedAt: v.optional(v.number()),
  subscriptionDelinquencyStartedAt: v.optional(v.number()),
  subscriptionDelinquencyUncertain: v.optional(v.boolean()),
  subscriptionTrialEnd: v.optional(v.number()),
};

export const invoiceEvidence = v.object({
  invoiceId: v.string(), customerId: v.string(), subscriptionId: v.string(),
  failedAt: v.optional(v.number()), firstAttempt: v.optional(v.boolean()),
  failureEventId: v.optional(v.string()),
  paidAt: v.optional(v.number()), establishesEntitlement: v.optional(v.boolean()),
});
export const canonicalSubscription = v.object({
  id: v.string(), customerId: v.string(), status: v.string(), priceId: v.string(),
  currentPeriodEnd: v.optional(v.number()), cancelAtPeriodEnd: v.boolean(),
  cancelAt: v.optional(v.number()), endedAt: v.optional(v.number()), trialStart: v.optional(v.number()),
  companyMetadata: v.optional(v.string()), trialEnd: v.optional(v.number()),
});
export const subscriptionReliabilityTables = {
  subscriptionPaymentEvidence: defineTable({
    companyId: v.id("companies"), customerId: v.string(), subscriptionId: v.string(), invoiceId: v.string(),
    firstFailureAt: v.optional(v.number()), recoveredAt: v.optional(v.number()),
    lastFailureAt: v.optional(v.number()), conflicting: v.optional(v.boolean()),
    failureEventId: v.optional(v.string()),
    unresolved: v.boolean(), graceEligible: v.boolean(),
  }).index("by_invoiceId", ["invoiceId"])
    .index("by_companyId_subscriptionId_unresolved", ["companyId", "subscriptionId", "unresolved"]),
};

import { defineTable } from "convex/server";
import { v } from "convex/values";
import type { ScrubPlan } from "./plans";
import { checkoutLegalReferences } from "./legalModel";

export const checkoutPlan = v.union(v.literal("solo"), v.literal("team"), v.literal("pro"));
export const checkoutState = v.union(v.literal("reserved"), v.literal("creating"), v.literal("open"), v.literal("completed"), v.literal("expired"), v.literal("unknown"));
export const trialHistory = v.union(v.literal("unused"), v.literal("consumed"), v.literal("prior_paid"), v.literal("unknown"));
export const checkoutFields = {
  companyId: v.id("companies"), ownerId: v.id("users"), ownerEmail: v.string(), plan: checkoutPlan,
  priceId: v.string(), fingerprint: v.string(), termsVersion: v.string(), status: checkoutState,
  createdAt: v.number(), leaseUntil: v.number(), leaseToken: v.string(),
  customerId: v.optional(v.string()), sessionId: v.optional(v.string()), url: v.optional(v.string()),
  providerExpiresAt: v.optional(v.number()), requestStartedAt: v.optional(v.number()),
  customerRequestStartedAt: v.optional(v.number()),
  trialDays: v.optional(v.number()), disclosure: v.optional(v.string()), consentText: v.optional(v.string()),
  subscriptionId: v.optional(v.string()),
  consentVerifiedAt: v.optional(v.number()),
  legalReferences: v.optional(checkoutLegalReferences),
};
export const checkoutDocument = v.object({ ...checkoutFields, _id: v.id("subscriptionCheckoutAttempts"), _creationTime: v.number() });
export const recoveryCompanyFields = {
  subscriptionCheckoutAttemptId: v.optional(v.id("subscriptionCheckoutAttempts")),
  standardTrialUnusedVerifiedAt: v.optional(v.number()),
  standardTrialUsedAt: v.optional(v.number()),
  subscriptionPriorPaidAt: v.optional(v.number()),
};
export const recoveryTables = {
  subscriptionCheckoutAttempts: defineTable(checkoutFields).index("by_companyId", ["companyId"]).index("by_sessionId", ["sessionId"]),
};
export const LEASE_MS = 120_000;
export const IDEMPOTENCY_RETRY_MS = 23 * 3600_000;

export type RecoveryKind = "complimentary" | "manage" | "scheduled" | "past_due" | "unpaid" | "checkout" | "incomplete" | "pending" | "verify" | "support";
export const recoveryView = v.object({
  kind: v.union(...["complimentary", "manage", "scheduled", "past_due", "unpaid", "checkout", "incomplete", "pending", "verify", "support"].map(value => v.literal(value as RecoveryKind))),
  companyName: v.string(), trial: trialHistory, trialDays: v.number(), graceExpiresAt: v.union(v.number(), v.null()),
  endsAt: v.union(v.number(), v.null()), restored: v.boolean(), restricted: v.boolean(), canManage: v.boolean(), canResume: v.boolean(),
  canCheckout: v.boolean(), canCloseCheckout: v.boolean(), pendingPlan: v.union(checkoutPlan, v.null()),
  plans: v.array(v.object({ plan: checkoutPlan, amount: v.number(), currency: v.string(), allowed: v.boolean() })),
});
export function recoveryKind(input: { complimentary: boolean; conflict: boolean; status?: string; scheduled: boolean; canPurchase: boolean; pending: boolean }): RecoveryKind {
  if (input.complimentary) return "complimentary";
  if (input.conflict) return "verify";
  if (input.status === "past_due") return "past_due";
  if (input.status === "unpaid") return "unpaid";
  if (["active", "trialing"].includes(input.status ?? "")) return input.scheduled ? "scheduled" : "manage";
  if (input.status === "incomplete") return "incomplete";
  if (input.pending) return "pending";
  return input.canPurchase ? "checkout" : "support";
}
export function allowedPlan(plan: ScrubPlan, cleaners: number) {
  return plan === "pro" || cleaners <= (plan === "solo" ? 1 : 5);
}

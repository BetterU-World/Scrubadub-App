import { v } from "convex/values";
import { defineTable } from "convex/server";

export function subscriptionLifecycleLaunchAt(): number | null {
  const value = process.env.SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT?.trim();
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value))
    return null;
  const at = Date.parse(value);
  return Number.isFinite(at) &&
    new Date(at).toISOString().replace(".000Z", "Z") === value
    ? at
    : null;
}

export const feedbackReasons = [
  "too_expensive",
  "not_ready",
  "too_complex",
  "missing_features",
  "technical_issues",
  "business_fit",
  "switched_service",
  "unused",
  "business_changed",
  "other",
  "prefer_not_to_say",
] as const;
export const scrubFeedback = v.object({
  reason: v.optional(
    v.union(...feedbackReasons.map((reason) => v.literal(reason))),
  ),
  comment: v.optional(v.string()),
});
export const lifecycleSnapshot = v.object({
  subscriptionId: v.string(),
  customerId: v.string(),
  status: v.string(),
  plan: v.string(),
  startedAt: v.optional(v.number()),
  trialEnd: v.optional(v.number()),
  awardedUntil: v.optional(v.number()),
  scheduled: v.boolean(),
  requestedAt: v.optional(v.number()),
  endsAt: v.optional(v.number()),
  endedAt: v.optional(v.number()),
  stripeReason: v.optional(v.string()),
  stripeFeedback: v.optional(v.string()),
  stripeComment: v.optional(v.string()),
});
export const lifecycleTables = {
  subscriptionLifecycleAccounts: defineTable({
    companyId: v.id("companies"),
    snapshot: lifecycleSnapshot,
    eventCreated: v.number(),
    currentEpisodeId: v.optional(v.id("subscriptionCancellationEpisodes")),
  })
    .index("by_subscription", ["snapshot.subscriptionId"])
    .index("by_company", ["companyId"]),
  subscriptionCancellationEpisodes: defineTable({
    companyId: v.id("companies"),
    subscriptionId: v.string(),
    key: v.string(),
    requestedAt: v.optional(v.number()),
    observedAt: v.number(),
    endsAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    reversedAt: v.optional(v.number()),
    plan: v.string(),
    terminated: v.optional(v.boolean()),
    context: v.string(),
    terminationReason: v.optional(v.string()),
    historical: v.optional(v.boolean()),
    stateObservedAt: v.optional(v.number()),
    requestEventId: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_company", ["companyId"])
    .index("by_subscription", ["subscriptionId"])
    .index("by_subscription_request", ["subscriptionId", "requestedAt"])
    .index("by_observedAt", ["observedAt"]),
  subscriptionCancellationFeedback: defineTable({
    companyId: v.id("companies"),
    subscriptionId: v.string(),
    ownerId: v.optional(v.id("users")),
    episodeId: v.optional(v.id("subscriptionCancellationEpisodes")),
    source: v.union(v.literal("scrub"), v.literal("stripe")),
    reason: v.optional(v.string()),
    comment: v.optional(v.string()),
    createdAt: v.number(),
    fingerprint: v.string(),
    // A pre-cancellation response is correlated only by the action that received it.
    intentId: v.optional(v.string()),
    notificationHandled: v.optional(v.boolean()),
  })
    .index("by_subscription", ["subscriptionId"])
    .index("by_episode", ["episodeId"])
    .index("by_company", ["companyId"])
    .index("by_fingerprint", ["fingerprint"]),
  subscriptionLifecycleEvents: defineTable({
    companyId: v.id("companies"),
    subscriptionId: v.string(),
    key: v.string(),
    kind: v.string(),
    at: v.number(),
    plan: v.string(),
    context: v.string(),
    stripeEventId: v.optional(v.string()),
    episodeId: v.optional(v.id("subscriptionCancellationEpisodes")),
  })
    .index("by_key", ["key"])
    .index("by_company", ["companyId"])
    .index("by_stripeEventId", ["stripeEventId"]),
};

export function cancellationRecorded(company: {
  cancelAtPeriodEnd?: boolean;
  subscriptionCancelAt?: number;
  subscriptionStatus?: string;
}) {
  return (
    !!company.cancelAtPeriodEnd ||
    !!company.subscriptionCancelAt ||
    company.subscriptionStatus === "canceled"
  );
}
export function subscriptionDisplayStatus(company: {
  stripeSubscriptionId?: string;
  subscriptionStatus?: string;
  cancelAtPeriodEnd?: boolean;
  subscriptionCancelAt?: number;
}) {
  if (company.subscriptionStatus === "canceled") return "Cancelled";
  if (company.cancelAtPeriodEnd || company.subscriptionCancelAt)
    return "Cancellation scheduled";
  if (!company.subscriptionStatus)
    return company.stripeSubscriptionId ? "Unknown" : "No subscription";
  return (
    (
      {
        active: "Active",
        trialing: "Trialing",
        past_due: "Past due",
        unpaid: "Unpaid",
        incomplete: "Incomplete",
        incomplete_expired: "Incomplete expired",
        paused: "Paused",
      } as Record<string, string>
    )[company.subscriptionStatus] ?? company.subscriptionStatus
  );
}

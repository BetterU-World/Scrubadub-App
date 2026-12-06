import { invitationPayload } from "./reviewInvitationModel";
import { defineTable } from "convex/server";
import { v } from "convex/values";
export const requestStatus = v.union(
  v.literal("claimed"),
  v.literal("accepted"),
  v.literal("delivered"),
  v.literal("unknown"),
  v.literal("suppressed"),
  v.literal("scheduled"),
  v.literal("failed"),
  v.literal("cancelled"),
);
export const requestLanguage = v.union(v.literal("en"), v.literal("es"));
export const requestDelay = v.union(v.literal(0), v.literal(24), v.literal(48));
// Legacy Phase 3A rows stay blocked. Only explicit new activation and customer
// permission can enter the separately gated Phase 3B transport.
export const REVIEW_DELIVERY_BLOCKER =
  "communication_foundation_required" as const;
export const DAY = 86_400_000;
export const COOLDOWN = 90 * DAY;
export const requestTables = {
  reviewRequestSettings: defineTable({
    companyId: v.id("companies"),
    enabled: v.boolean(),
    delayHours: requestDelay,
    generation: v.number(),
    enabledAt: v.number(),
    deliveryActivation: v.optional(v.string()),
    operationalEpoch: v.optional(v.string()),
    activatedAt: v.optional(v.number()),
    reviewReplyTo: v.optional(v.string()),
    replyToConfirmedBy: v.optional(v.id("users")),
    replyToConfirmedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_company", ["companyId"]),
  reviewRequests: defineTable({
    companyId: v.id("companies"),
    clientRelationshipId: v.id("clientRelationships"),
    clientUserId: v.optional(v.id("clientUsers")),
    jobId: v.optional(v.id("jobs")),
    key: v.string(),
    source: v.union(v.literal("manual"), v.literal("automatic")),
    recipientEmail: v.string(),
    language: requestLanguage,
    destination: v.string(),
    companyName: v.string(),
    requestedAt: v.number(),
    scheduledAt: v.number(),
    status: requestStatus,
    failureReason: v.optional(v.string()),
    generation: v.optional(v.number()),
    providerIdempotencyKey: v.string(),
    deliveryActivation: v.optional(v.string()),
    operationalEpoch: v.optional(v.string()),
    frozen: v.optional(invitationPayload),
    permissionRevision: v.optional(v.string()),
    senderConfigHash: v.optional(v.string()),
    unsubscribeHash: v.optional(v.string()),
    claim: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    firstAttemptAt: v.optional(v.number()),
    attempts: v.optional(v.number()),
    inFlightAt: v.optional(v.number()),
    cancelRequested: v.optional(v.boolean()),
    deliveredAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    providerMessageId: v.optional(v.string()),
    feedbackId: v.optional(v.id("clientFeedback")),
    completedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_provider_message", ["providerMessageId"])
    .index("by_unsubscribe", ["unsubscribeHash"])
    .index("by_status_lease", ["status", "leaseUntil"])
    .index("by_company_created", ["companyId", "requestedAt"])
    .index("by_company_key", ["companyId", "key"])
    .index("by_company_job", ["companyId", "jobId"])
    .index("by_company_client_source", [
      "companyId",
      "clientUserId",
      "source",
      "requestedAt",
    ])
    .index("by_company_email_source", [
      "companyId",
      "recipientEmail",
      "source",
      "requestedAt",
    ])
    .index("by_company_source_status", ["companyId", "source", "status"]),
};

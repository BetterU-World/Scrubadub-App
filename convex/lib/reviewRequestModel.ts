import { defineTable } from "convex/server";
import { v } from "convex/values";
export const requestStatus = v.union(
  v.literal("scheduled"),
  v.literal("failed"),
  v.literal("cancelled"),
);
export const requestLanguage = v.union(v.literal("en"), v.literal("es"));
export const requestDelay = v.union(v.literal(0), v.literal(24), v.literal(48));
// No live provider path until invitation-specific permission, unsubscribe and
// suppression handling is implemented and verified. Environment flags cannot bypass this.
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
    sentAt: v.optional(v.number()),
    providerMessageId: v.optional(v.string()),
    feedbackId: v.optional(v.id("clientFeedback")),
    completedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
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

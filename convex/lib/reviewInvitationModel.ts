import { defineTable } from "convex/server";
import { v } from "convex/values";
export const invitationPayload = v.object({
  from: v.string(),
  to: v.string(),
  replyTo: v.string(),
  subject: v.string(),
  text: v.string(),
  unsubscribeUrl: v.string(),
});
export const invitationTables = {
  reviewInvitationOperations: defineTable({
    key: v.literal("review-invitations-v1"),
    epoch: v.string(),
    cutoff: v.number(),
    mode: v.union(
      v.literal("pilot"),
      v.literal("general"),
      v.literal("disabled"),
    ),
    pilotCompanyId: v.optional(v.id("companies")),
    pilotEmail: v.optional(v.string()),
    generalAvailabilityConfirmed: v.optional(v.boolean()),
    recordedAt: v.number(),
  }).index("by_key_cutoff", ["key", "cutoff"]),
  reviewInvitationPreferences: defineTable({
    companyId: v.id("companies"),
    email: v.string(),
    clientUserId: v.optional(v.id("clientUsers")),
    granted: v.boolean(),
    revision: v.string(),
    version: v.literal("review-invitations-v1"),
    updatedAt: v.number(),
  }).index("by_company_email", ["companyId", "email"]),
  reviewInvitationPreferenceEvents: defineTable({
    companyId: v.id("companies"),
    email: v.string(),
    clientUserId: v.optional(v.id("clientUsers")),
    granted: v.boolean(),
    source: v.union(v.literal("portal"), v.literal("unsubscribe")),
    revision: v.string(),
    version: v.literal("review-invitations-v1"),
    occurredAt: v.number(),
  }).index("by_company_email", ["companyId", "email"]),
  reviewInvitationSuppressions: defineTable({
    email: v.string(),
    reason: v.string(),
    occurredAt: v.number(),
  }).index("by_email", ["email"]),
  reviewInvitationEvents: defineTable({
    eventId: v.string(),
    kind: v.string(),
    messageId: v.optional(v.string()),
    requestId: v.optional(v.id("reviewRequests")),
    occurredAt: v.number(),
    receivedAt: v.number(),
  })
    .index("by_event", ["eventId"])
    .index("by_message", ["messageId"]),
};

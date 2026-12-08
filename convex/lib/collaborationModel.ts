import { defineTable } from "convex/server";
import { v } from "convex/values";
export const completionConfirmation = v.object({
  method: v.union(v.literal("individual"), v.literal("section")),
  confirmedById: v.id("users"),
  confirmedByName: v.optional(v.string()),
  confirmedAt: v.number(),
});
export const contributionState = v.object({
  completed: v.optional(v.boolean()),
  confirmation: v.optional(completionConfirmation),
  note: v.optional(v.string()),
  photoStorageId: v.optional(v.id("_storage")),
  isRedFlag: v.optional(v.boolean()),
});
export const contributionKind = v.union(v.literal("note"), v.literal("photo"));
export const eventKind = v.union(
  contributionKind,
  v.literal("completion"),
  v.literal("legacyNote"),
  v.literal("legacyPhoto"),
  v.literal("flag"),
  v.literal("section"),
);
export const collaborationTables = {
  taskContributions: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    formId: v.id("forms"),
    itemId: v.id("formItems"),
    kind: contributionKind,
    authorId: v.id("users"),
    authorName: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    updatedById: v.optional(v.id("users")),
    updatedByName: v.optional(v.string()),
    revision: v.number(),
    note: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
  }).index("by_itemId", ["itemId"]),
  taskContributionEvents: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    formId: v.id("forms"),
    itemId: v.id("formItems"),
    contributionId: v.optional(v.id("taskContributions")),
    actorId: v.id("users"),
    actorName: v.string(),
    at: v.number(),
    reworkCount: v.number(),
    kind: eventKind,
    reason: v.optional(v.string()),
    before: contributionState,
    after: contributionState,
    operationId: v.string(),
    fingerprint: v.string(),
  })
    .index("by_itemId", ["itemId"])
    .index("by_actor_operationId", ["actorId", "operationId"]),
};

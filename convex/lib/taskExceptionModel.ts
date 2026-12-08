import { defineTable } from "convex/server";
import { v } from "convex/values";
export const exceptionReason = v.union(
  v.literal("no_access"),
  v.literal("supplies"),
  v.literal("unsafe"),
  v.literal("equipment"),
  v.literal("client_restriction"),
  v.literal("other"),
);
export const exceptionState = v.union(
  v.literal("open"),
  v.literal("acknowledged"),
  v.literal("followup"),
  v.literal("resolved"),
  v.literal("withdrawn"),
);
export const exceptionSnapshot = v.object({
  reason: exceptionReason,
  note: v.string(),
  state: exceptionState,
  active: v.boolean(),
  revision: v.number(),
  evidence: v.array(
    v.object({
      storageId: v.id("_storage"),
      uploaderId: v.id("users"),
      at: v.number(),
    }),
  ),
});
export const endedInterval = v.object({
  startedAt: v.number(),
  endedAt: v.number(),
  activeMs: v.number(),
  pausedMs: v.number(),
  previousCompletedAt: v.optional(v.number()),
});
export const exceptionTables = {
  taskExceptions: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    formId: v.id("forms"),
    itemId: v.id("formItems"),
    reporterId: v.id("users"),
    reporterName: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    reason: exceptionReason,
    note: v.string(),
    state: exceptionState,
    active: v.boolean(),
    revision: v.number(),
    evidence: v.array(
      v.object({
        storageId: v.id("_storage"),
        uploaderId: v.id("users"),
        at: v.number(),
      }),
    ),
  })
    .index("by_jobId", ["jobId"])
    .index("by_itemId_active", ["itemId", "active"]),
  taskExceptionEvents: defineTable({
    companyId: v.id("companies"),
    jobId: v.id("jobs"),
    exceptionId: v.optional(v.id("taskExceptions")),
    actorId: v.id("users"),
    actorName: v.string(),
    at: v.number(),
    operationId: v.string(),
    fingerprint: v.string(),
    action: v.string(),
    reason: v.string(),
    interval: v.optional(endedInterval),
    before: v.optional(exceptionSnapshot),
    after: v.optional(exceptionSnapshot),
  })
    .index("by_actor_operationId", ["actorId", "operationId"])
    .index("by_jobId", ["jobId"])
    .index("by_exceptionId", ["exceptionId"]),
};

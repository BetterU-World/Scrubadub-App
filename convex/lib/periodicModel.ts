import { defineTable } from "convex/server";
import { v } from "convex/values";
export const cadence = v.union(
  v.literal("nth"),
  v.literal("rotation"),
  v.literal("monthly"),
);
export const periodicSectionContext = v.object({
  name: v.string(),
  slotName: v.string(),
});
export const periodicIdentity = v.object({
  epochId: v.id("residentialEpochs"),
  ordinal: v.number(),
  originalDate: v.string(),
});
export const periodicProvenance = v.object({
  ruleId: v.id("periodicRules"),
  revisionId: v.id("periodicRuleRevisions"),
  slotKey: v.string(),
  sectionKey: v.string(),
  checklistRevisionId: v.id("checklistRevisions"),
  monthly: v.boolean(),
});
export const periodicTables = {
  residentialEpochs: defineTable({
    companyId: v.id("companies"),
    scheduleId: v.id("residentialSchedules"),
    parentRevision: v.number(),
    frequency: v.union(v.literal("weekly"), v.literal("monthly")),
    intervalWeeks: v.number(),
    daysOfWeek: v.array(v.number()),
    startDate: v.string(),
    configuredEndDate: v.optional(v.string()),
    timezone: v.string(),
    cutoff: v.string(),
    firstDate: v.string(),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_scheduleId", ["scheduleId"]),
  periodicRules: defineTable({
    companyId: v.id("companies"),
    scheduleId: v.id("residentialSchedules"),
    key: v.string(),
    enabled: v.boolean(),
    currentRevisionId: v.union(v.id("periodicRuleRevisions"), v.null()),
    createdAt: v.number(),
    createdBy: v.id("users"),
  }).index("by_scheduleId_enabled", ["scheduleId", "enabled"]),
  periodicRuleRevisions: defineTable({
    companyId: v.id("companies"),
    ruleId: v.id("periodicRules"),
    parentRevisionId: v.optional(v.id("periodicRuleRevisions")),
    name: v.string(),
    enabled: v.boolean(),
    cadence,
    every: v.number(),
    effectiveDate: v.string(),
    slots: v.array(
      v.object({
        key: v.string(),
        name: v.string(),
        checklistRevisionId: v.id("checklistRevisions"),
      }),
    ),
    createdAt: v.number(),
    createdBy: v.id("users"),
  }),
  periodicMonthClaims: defineTable({
    companyId: v.id("companies"),
    scheduleId: v.id("residentialSchedules"),
    ruleId: v.id("periodicRules"),
    month: v.string(),
    originalDate: v.string(),
    jobId: v.id("jobs"),
    revisionId: v.id("periodicRuleRevisions"),
    createdAt: v.number(),
  }).index("by_ruleId_month", ["ruleId", "month"]),
};

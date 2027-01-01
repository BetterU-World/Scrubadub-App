import { jobScheduleWindow } from "./jobScheduleModel";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { checklistJobType } from "./checklistDefinitionModel";

export const residentialSettings = {
  propertyId: v.id("properties"),
  type: checklistJobType,
  frequency: v.union(v.literal("weekly"), v.literal("monthly")),
  intervalWeeks: v.number(),
  daysOfWeek: v.array(v.number()),
  startDate: v.string(),
  endDate: v.optional(v.string()),
  startTime: v.string(),
  durationMinutes: v.number(),
  cleanerIds: v.array(v.id("users")),
  assignedTeamId: v.optional(v.id("teams")),
  assignedManagerId: v.optional(v.id("users")),
  notes: v.optional(v.string()),
  addOns: v.array(
    v.object({ addOnId: v.id("companyAddOns"), quantity: v.number() }),
  ),
};
export const residentialStatus = v.union(
  v.literal("active"),
  v.literal("paused"),
  v.literal("ended"),
);
export const residentialTables = {
  residentialSchedules: defineTable({
    recurringServiceContextId: v.optional(v.id("recurringServiceContexts")),
    ...residentialSettings,
    currentEpochId: v.optional(v.id("residentialEpochs")),
    companyId: v.id("companies"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
    timezone: v.string(),
    status: residentialStatus,
    revision: v.number(),
    createdBy: v.id("users"),
    updatedBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
    nextGenerationAt: v.number(),
    lastGeneratedAt: v.optional(v.number()),
    lastGeneratedThrough: v.optional(v.string()),
    generationError: v.optional(v.literal("generationFailed")),
  })
    .index("by_companyId", ["companyId"])
    .index("by_companyId_propertyId", ["companyId", "propertyId"])
    .index("by_status_nextGenerationAt", ["status", "nextGenerationAt"]),
  residentialOccurrenceChanges: defineTable({
    companyId: v.id("companies"),
    occurrenceId: v.id("residentialOccurrences"),
    jobId: v.id("jobs"),
    before: jobScheduleWindow,
    after: jobScheduleWindow,
    changedBy: v.id("users"),
    changedAt: v.number(),
  }).index("by_occurrenceId", ["occurrenceId"]),
  residentialOccurrences: defineTable({
    companyId: v.id("companies"),
    scheduleId: v.id("residentialSchedules"),
    originalDate: v.string(),
    epochId: v.optional(v.id("residentialEpochs")),
    slot: v.optional(v.number()),
    originalStartTime: v.string(),
    originalDurationMinutes: v.number(),
    timezone: v.string(),
    scheduleRevision: v.number(),
    jobId: v.optional(v.id("jobs")),
    status: v.union(v.literal("generated"), v.literal("cancelled")),
    generatedAt: v.number(),
    cancelledAt: v.optional(v.number()),
  }).index("by_scheduleId_originalDate", ["scheduleId", "originalDate"]).index("by_jobId", ["jobId"]),
};

import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
  checklistJobType,
  checklistPropertyType,
} from "./checklistDefinitionModel";

export const criterionOutcome = v.union(
  v.literal("pass"),
  v.literal("fail"),
  v.literal("not_applicable"),
);
export const qualityOutcome = v.union(
  v.literal("passed"),
  v.literal("failed"),
  v.literal("not_applicable"),
);
export const qualityResult = v.object({
  criterionKey: v.string(),
  outcome: criterionOutcome,
  note: v.string(),
  photos: v.array(
    v.object({
      storageId: v.id("_storage"),
      actorId: v.id("users"),
      actorName: v.string(),
      at: v.number(),
    }),
  ),
  actorId: v.id("users"),
  actorName: v.string(),
  at: v.number(),
});
export const formalInspection = v.object({
  definitionId: v.id("checklistDefinitions"),
  revisionId: v.id("checklistRevisions"),
  standardName: v.string(),
  propertyId: v.optional(v.id("properties")),
  propertyType: checklistPropertyType,
  jobType: checklistJobType,
  executionSnapshotId: v.optional(v.id("jobExecutionSnapshots")),
  executionSequence: v.optional(v.number()),
  state: v.union(
    v.literal("draft"),
    v.literal("finalized"),
    v.literal("withdrawn"),
  ),
  version: v.number(),
  inspectorName: v.string(),
  results: v.array(qualityResult),
  finalizedAt: v.optional(v.number()),
  finalizedById: v.optional(v.id("users")),
  finalizedByName: v.optional(v.string()),
  outcome: v.optional(qualityOutcome),
  originalOutcome: v.optional(qualityOutcome),
  amendedAt: v.optional(v.number()),
});
export const qualitySummary = v.object({
  inspectionId: v.id("managerInspections"),
  state: v.union(v.literal("draft"), v.literal("withdrawn"), qualityOutcome),
  updatedAt: v.number(),
});
export const qualityTables = {
  qualityInspectionBindings: defineTable({
    companyId: v.id("companies"),
    propertyId: v.optional(v.id("properties")),
    jobType: checklistJobType,
    propertyType: checklistPropertyType,
    definitionId: v.id("checklistDefinitions"),
    updatedAt: v.number(),
    updatedById: v.id("users"),
  }).index("by_companyId_propertyId_jobType_propertyType", [
    "companyId",
    "propertyId",
    "jobType",
    "propertyType",
  ]),
  qualityInspectionEvents: defineTable({
    companyId: v.id("companies"),
    inspectionId: v.id("managerInspections"),
    operationId: v.string(),
    version: v.number(),
    actorId: v.id("users"),
    actorName: v.string(),
    at: v.number(),
    kind: v.union(
      v.literal("begin"),
      v.literal("criterion"),
      v.literal("finalize"),
      v.literal("withdraw"),
    ),
    reason: v.optional(v.string()),
    before: v.optional(qualityResult),
    after: v.optional(qualityResult),
  })
    .index("by_inspectionId_operationId", ["inspectionId", "operationId"])
    .index("by_inspectionId_version", ["inspectionId", "version"]),
};

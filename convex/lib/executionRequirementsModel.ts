import { periodicIdentity, periodicProvenance } from "./periodicModel";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { checklistJobType, checklistPropertyType, checklistSection } from "./checklistDefinitionModel";

export const requirementSource = v.union(v.literal("property"), v.literal("company"), v.literal("system"), v.literal("shared"));
export const executionRequirementsTables = {
  propertyChecklistBindings: defineTable({
    companyId: v.id("companies"), propertyId: v.id("properties"), jobType: checklistJobType,
    definitionId: v.id("checklistDefinitions"), updatedAt: v.number(), updatedByUserId: v.id("users"),
  }).index("by_companyId_propertyId_jobType", ["companyId", "propertyId", "jobType"]),
  // Immutable operational payloads: system bodies are content addressed; shared
  // bodies belong to the receiving tenant and contain no private catalog metadata.
  executionRequirementBodies: defineTable({
    companyId: v.id("companies"), digest: v.string(), sections: v.array(checklistSection), createdAt: v.number(),
  }).index("by_companyId_digest", ["companyId", "digest"]),
  jobExecutionSnapshots: defineTable({
    companyId: v.id("companies"), jobId: v.id("jobs"), source: requirementSource,
    jobType: checklistJobType, propertyType: v.optional(checklistPropertyType),
    requiresPropertyConditionCheck: v.boolean(), capturedAt: v.number(),
    capturedByUserId: v.optional(v.id("users")), previousSnapshotId: v.optional(v.id("jobExecutionSnapshots")),
    definitionId: v.optional(v.id("checklistDefinitions")), revisionId: v.optional(v.id("checklistRevisions")),
    bodyId: v.optional(v.id("executionRequirementBodies")),
    baseRevisionId: v.optional(v.id("checklistRevisions")),
    periodicIdentity: v.optional(periodicIdentity),
    periodicRevisions: v.optional(v.array(periodicProvenance)),
    addOnRevisions: v.optional(v.array(v.object({ sectionKey: v.string(), revisionId: v.id("checklistRevisions") }))),
    sharedSourceSnapshotId: v.optional(v.id("jobExecutionSnapshots")),
    // Per-job retry key, not supplied for creation. History remains immutable.
    refreshRequestId: v.optional(v.string()),
  }).index("by_jobId_refreshRequestId", ["jobId", "refreshRequestId"]),
};

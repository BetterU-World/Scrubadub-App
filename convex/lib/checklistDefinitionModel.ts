import { periodicSectionContext } from "./periodicModel";
import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";
import { referencePhotoIds } from "./referencePhotoModel";

export const checklistPurpose = v.union(v.literal("execution"), v.literal("inspection"), v.literal("add_on"));
export const checklistJobType = v.union(
  v.literal("standard"), v.literal("deep_clean"), v.literal("turnover"),
  v.literal("move_in_out"), v.literal("maintenance"), v.literal("post_construction"),
);
export const checklistPropertyType = v.union(
  v.literal("residential"), v.literal("commercial"), v.literal("vacation_rental"), v.literal("office"),
);
export const checklistApplicability = v.object({
  jobTypes: v.array(checklistJobType),
  propertyTypes: v.array(checklistPropertyType),
  variantKey: v.optional(v.string()),
});
const taskFields = {
  allowNotApplicable: v.optional(v.boolean()),
  referencePhotoIds,
  label: v.string(), instructions: v.optional(v.string()),
  completionRequired: v.boolean(), photoRequired: v.boolean(), notesAllowed: v.boolean(),
};
export const checklistTask = v.object({ key: v.string(), ...taskFields });
export const addOnSectionContext = v.object({ lineKey: v.string(), name: v.string(), quantity: v.optional(v.number()), unitLabel: v.optional(v.string()) });
export const checklistSection = v.object({ periodic: v.optional(periodicSectionContext), addOn: v.optional(addOnSectionContext), key: v.string(), label: v.string(), propertyConditionCheck: v.optional(v.boolean()), tasks: v.array(checklistTask) });
// Array position is the single ordering representation; keys never encode order.
export const checklistContent = {
  name: v.string(), purpose: checklistPurpose, applicability: checklistApplicability,
  sections: v.array(checklistSection),
};
export const checklistEdit = v.object({
  name: v.string(), purpose: checklistPurpose, applicability: checklistApplicability,
  sections: v.array(v.object({
    key: v.union(v.string(), v.null()), label: v.string(), propertyConditionCheck: v.optional(v.boolean()),
    tasks: v.array(v.object({ key: v.union(v.string(), v.null()), ...taskFields })),
  })),
});
export type ChecklistEdit = Infer<typeof checklistEdit>;
export const checklistContentValidator = v.object(checklistContent);
export type ChecklistContent = Infer<typeof checklistContentValidator>;

export const checklistDefinitionFields = {
  scopePropertyId: v.optional(v.id("properties")),
  systemSourceDigest: v.optional(v.string()),
  companyId: v.id("companies"), name: v.string(), purpose: checklistPurpose,
  applicability: checklistApplicability,
  state: v.union(v.literal("active"), v.literal("archived")),
  // Null only while inserting identity + first revision in the same transaction.
  currentRevisionId: v.union(v.id("checklistRevisions"), v.null()),
  starter: v.optional(v.object({ key: v.string(), version: v.number() })),
  source: v.optional(v.object({ definitionId: v.id("checklistDefinitions"), revisionId: v.id("checklistRevisions") })),
  createdByUserId: v.id("users"), createdAt: v.number(),
  updatedByUserId: v.id("users"), updatedAt: v.number(),
  archivedByUserId: v.optional(v.id("users")), archivedAt: v.optional(v.number()),
};
export const checklistRevisionFields = {
  companyId: v.id("companies"), definitionId: v.id("checklistDefinitions"),
  number: v.number(), parentRevisionId: v.optional(v.id("checklistRevisions")),
  ...checklistContent,
  createdByUserId: v.id("users"), createdAt: v.number(),
};
export const checklistDefinitionDocument = v.object({
  _id: v.id("checklistDefinitions"), _creationTime: v.number(), ...checklistDefinitionFields,
});
export const checklistRevisionDocument = v.object({
  _id: v.id("checklistRevisions"), _creationTime: v.number(), ...checklistRevisionFields,
});
export const checklistWriteResult = v.object({ definitionId: v.id("checklistDefinitions"), revisionId: v.id("checklistRevisions") });
export const checklistTables = {
  checklistDefaults: defineTable({
    companyId: v.id("companies"), jobType: checklistJobType, propertyType: checklistPropertyType,
    definitionId: v.id("checklistDefinitions"), updatedByUserId: v.id("users"), updatedAt: v.number(),
  }).index("by_companyId_jobType_propertyType", ["companyId", "jobType", "propertyType"]),
  checklistDefinitions: defineTable(checklistDefinitionFields)
    .index("by_companyId_scopePropertyId_state", ["companyId", "scopePropertyId", "state"])
    .index("by_companyId_scopePropertyId_purpose_state", ["companyId", "scopePropertyId", "purpose", "state"])
    .index("by_companyId_state", ["companyId", "state"])
    .index("by_companyId_purpose_state", ["companyId", "purpose", "state"])
    .index("by_companyId_starter_key", ["companyId", "starter.key"])
    .searchIndex("search_name", { searchField: "name", filterFields: ["companyId", "scopePropertyId", "purpose", "state"] }),
  checklistRevisions: defineTable(checklistRevisionFields)
    .index("by_definitionId_number", ["definitionId", "number"]),
};

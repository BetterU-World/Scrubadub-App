import { v } from "convex/values";
import { estimateBaseValidator, estimateOverrideValidator } from "./smartEstimatePricing";
import type { Doc } from "../_generated/dataModel";

export const estimateProspect = v.object({
  name: v.optional(v.string()), email: v.optional(v.string()), address: v.optional(v.string()),
  leadType: v.optional(v.union(v.literal("residential"), v.literal("str_airbnb"), v.literal("commercial"))),
});
export const privateDraftFields = {
  createdByUserId: v.optional(v.id("users")), updatedByUserId: v.optional(v.id("users")),
  updatedAt: v.optional(v.number()), archivedAt: v.optional(v.number()),
  creationReceipt: v.optional(v.string()), lastOperationReceipt: v.optional(v.string()),
  associationReceipt: v.optional(v.string()), prospect: v.optional(estimateProspect),
};
export const draftSummary = v.object({
  id: v.id("smartEstimates"), draftRevision: v.number(), updatedAt: v.number(), archived: v.boolean(),
  clientRequestId: v.optional(v.id("clientRequests")), prospect: v.optional(estimateProspect),
  displayName: v.optional(v.string()),
});
export const draftDetail = v.object({
  ...draftSummary.fields, input: estimateBaseValidator, override: v.optional(estimateOverrideValidator),
  profileRevisionId: v.optional(v.id("smartPricingProfileRevisions")),
});
export const draftResult = v.object({
  id: v.id("smartEstimates"), draftRevision: v.number(),
  status: v.union(v.literal("saved"), v.literal("recovered"), v.literal("conflict"), v.literal("occupied")),
  clientRequestId: v.optional(v.id("clientRequests")), occupiedEstimateId: v.optional(v.id("smartEstimates")),
});
export function summarizeDraft(row: Doc<"smartEstimates">) {
  return { id: row._id, draftRevision: row.draftRevision, updatedAt: row.updatedAt ?? row._creationTime,
    archived: row.archivedAt !== undefined, clientRequestId: row.clientRequestId, prospect: row.prospect, displayName: row.prospect?.name };
}

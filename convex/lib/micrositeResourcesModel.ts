import { v, type Infer } from "convex/values";
import { PDF_REASONS, PDF_STAGES } from "../../packages/frontend/src/lib/micrositePdfDiagnostics";

export const pdfReason = v.union(...PDF_REASONS.map(reason => v.literal(reason)));
export const pdfDiagnostics = v.object({
  version: v.literal(1), stage: v.union(...PDF_STAGES.map(stage => v.literal(stage))), reason: v.optional(pdfReason),
  durationMs: v.optional(v.number()), inputBytes: v.optional(v.number()), outputBytes: v.optional(v.number()),
  objectCount: v.optional(v.number()), nodeCount: v.optional(v.number()),
});

export { PDF_INSPECTOR, PDF_LIMITS, PDF_POLICY, PDF_POLICY_V2, PDF_POLICY_V3 } from "../../packages/frontend/src/lib/micrositePdfContract";
export const pdfJobStatus = v.union(v.literal("checking"), v.literal("passed"), v.literal("rejected"), v.literal("unavailable"));
export const resourceEntryId = /^[a-zA-Z0-9_-]{1,64}$/;
export const micrositeResources = v.array(v.object({
  id: v.string(), resourceId: v.id("companyResources"), enabled: v.boolean(),
  title: v.string(), description: v.string(), approval: v.optional(v.string()),
}));
export const publicResources = v.array(v.object({
  id: v.string(), title: v.string(), description: v.string(), bytes: v.number(), url: v.optional(v.string()),
}));
export type ResourceEntry = Infer<typeof micrositeResources>[number];
export type PublicResource = Infer<typeof publicResources>[number];

export const publicDesignation = v.object({
  storageId: v.id("_storage"), key: v.string(), changesAt: v.number(),
  policy: v.string(), inspector: v.string(), approval: v.optional(v.string()),
});

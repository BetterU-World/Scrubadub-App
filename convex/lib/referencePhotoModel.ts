import { defineTable } from "convex/server";
import { v } from "convex/values";
export const REFERENCE_LIMITS = { perTask: 4, perChecklist: 100, bytes: 10 * 1024 * 1024, uploadsPerHour: 40, originalAssetsPerCompany: 1000 } as const;
export const REFERENCE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const referencePhotoIds = v.optional(v.array(v.id("referencePhotoAssets")));
export const referenceTables = {
  referencePhotoAssets: defineTable({
    companyId: v.id("companies"), createdByUserId: v.id("users"), createdAt: v.number(),
    state: v.union(v.literal("pending"), v.literal("staged"), v.literal("published")),
    intentId: v.optional(v.id("attachmentUploadIntents")), storageId: v.optional(v.id("_storage")),
    mimeType: v.optional(v.string()), size: v.optional(v.number()), publishedAt: v.optional(v.number()),
    // Recipient-owned operational alias: same immutable bytes, usable only in this job.
    scopeJobId: v.optional(v.id("jobs")), sourceAssetId: v.optional(v.id("referencePhotoAssets")),
  }).index("by_companyId_scopeJobId_createdAt", ["companyId", "scopeJobId", "createdAt"])
    .index("by_companyId_createdByUserId_createdAt", ["companyId", "createdByUserId", "createdAt"]),
};

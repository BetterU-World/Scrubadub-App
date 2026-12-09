import { v, type Infer } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ownedChecklist, ownedChecklistRevision, requireChecklistManager } from "./lib/checklistDefinitions";
import { requireVerifiedStaffSession } from "./lib/sessionAuth";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { issueAttachmentUpload } from "./attachmentUploads";
import { consumeAttachmentUpload } from "./lib/attachmentUploads";
import { REFERENCE_LIMITS } from "./lib/referencePhotoModel";
import { referenceIds, referenceUrls } from "./lib/referencePhotos";
import { hasManagerPermission } from "./lib/auth";
import { isUserAssignedToJob } from "./lib/teams";
import { requireSharedJobAccepted } from "./lib/sharedJobAuthorization";
import { readCapturedRequirements } from "./lib/executionRequirements";
import { authorizeQualityInspection } from "./lib/qualityInspectionAuth";

export const begin = mutation({
  args: { sessionToken: v.string(), mimeType: v.string() },
  returns: v.object({ assetId: v.id("referencePhotoAssets"), intentId: v.id("attachmentUploadIntents"), uploadUrl: v.string(), contentType: v.string(), expiresAt: v.number() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const recent = await ctx.db.query("referencePhotoAssets").withIndex("by_companyId_createdByUserId_createdAt", q => q.eq("companyId", user.companyId).eq("createdByUserId", user._id).gte("createdAt", Date.now() - 3600000)).take(REFERENCE_LIMITS.uploadsPerHour);
    const originals = await ctx.db.query("referencePhotoAssets").withIndex("by_companyId_scopeJobId_createdAt", q => q.eq("companyId", user.companyId).eq("scopeJobId", undefined)).take(REFERENCE_LIMITS.originalAssetsPerCompany);
    if (recent.length >= REFERENCE_LIMITS.uploadsPerHour || originals.length >= REFERENCE_LIMITS.originalAssetsPerCompany) throw new Error("Reference upload limit reached");
    const assetId = await ctx.db.insert("referencePhotoAssets", { companyId: user.companyId, createdByUserId: user._id, createdAt: Date.now(), state: "pending" });
    const upload = await issueAttachmentUpload(ctx, args.sessionToken, { kind: "checklistReference", assetId }, args.mimeType);
    await ctx.db.patch(assetId, { intentId: upload.intentId });
    return { assetId, ...upload };
  },
});

export const finish = mutation({
  args: { sessionToken: v.string(), assetId: v.id("referencePhotoAssets"), intentId: v.id("attachmentUploadIntents"), storageId: v.id("_storage") },
  returns: v.id("referencePhotoAssets"),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const asset = await ctx.db.get(args.assetId);
    if (!asset || asset.companyId !== user.companyId || asset.createdByUserId !== user._id || asset.scopeJobId || asset.intentId !== args.intentId) throw new Error("Reference upload unavailable");
    if (asset.state !== "pending") {
      if (asset.storageId !== args.storageId) throw new Error("Reference assets cannot be replaced");
      return asset._id;
    }
    await consumeAttachmentUpload(ctx, args.sessionToken, { kind: "checklistReference", assetId: asset._id }, args.storageId, args.intentId);
    const stored = (await ctx.db.system.get("_storage", args.storageId))!;
    const intent = (await ctx.db.get(args.intentId))!;
    await ctx.db.patch(asset._id, { storageId: args.storageId, state: "staged", mimeType: intent.mimeType, size: stored.size });
    return asset._id;
  },
});

const context = v.union(v.object({ kind: v.literal("inspection"), inspectionId: v.id("managerInspections") }), v.object({ kind: v.literal("configuration"), revisionId: v.optional(v.id("checklistRevisions")) }), v.object({ kind: v.literal("job"), jobId: v.id("jobs") }), v.object({ kind: v.literal("form"), formId: v.id("forms") }));
export type ReferenceReadContext = Infer<typeof context>;
export const urls = query({
  args: { sessionToken: v.string(), context, assetIds: v.array(v.id("referencePhotoAssets")) },
  returns: v.array(v.object({ assetId: v.id("referencePhotoAssets"), url: v.union(v.string(), v.null()) })),
  handler: async (ctx, args) => {
    if (args.assetIds.length > REFERENCE_LIMITS.perTask || new Set(args.assetIds).size !== args.assetIds.length) throw new Error("Invalid reference photo request");
    if (args.context.kind === "inspection") {
      const { user, formal } = await authorizeQualityInspection(ctx, args.sessionToken, args.context.inspectionId);
      const revision = await ctx.db.get(formal.revisionId);
      const included = new Set(revision ? referenceIds(revision.sections) : []);
      if (args.assetIds.some(id => !included.has(id))) throw Error("Reference is not included in this inspection");
      return referenceUrls(ctx, user.companyId, args.assetIds);
    }
    if (args.context.kind === "configuration") {
      const user = await requireChecklistManager(ctx, args.sessionToken);
      // A revision is an explicit resource, with exactly the existing getRevision read policy.
      const revision = args.context.revisionId ? await ctx.db.get(args.context.revisionId) : null;
      if (args.context.revisionId) {
        if (!revision) throw new Error("Checklist revision not found or access denied");
        const definition = await ownedChecklist(ctx, user.companyId, revision.definitionId);
        await ownedChecklistRevision(ctx, definition, revision._id);
      }
      const included = new Set(revision ? referenceIds(revision.sections) : []);
      for (const id of args.assetIds) {
        const asset = await ctx.db.get(id);
        // Staged previews are uploader-only, even inside another authorized revision.
        if (!asset || asset.companyId !== user.companyId || asset.scopeJobId ||
          !(asset.state === "published" && included.has(id) || asset.state === "staged" && asset.createdByUserId === user._id)) {
          throw new Error("Reference is not included in this configuration context");
        }
      }
      return referenceUrls(ctx, user.companyId, args.assetIds, { uploaderId: user._id });
    }
    const user = await requireVerifiedStaffSession(ctx, args.sessionToken);
    const form = args.context.kind === "form" ? await ctx.db.get(args.context.formId) : null;
    const job = args.context.kind === "job" ? await ctx.db.get(args.context.jobId) : form ? await ctx.db.get(form.jobId) : null;
    if (!job || !user.companyId || job.companyId !== user.companyId || form && form.companyId !== user.companyId) throw new Error("Reference access denied");
    await requireSharedJobAccepted(ctx, job);
    if (user.role !== "owner" && !(user.role === "manager" && (hasManagerPermission(user, "canSeeAllJobs") || job.assignedManagerId === user._id)) &&
      !(["manager", "cleaner", "maintenance"].includes(user.role) && await isUserAssignedToJob(ctx, job, user._id))) throw new Error("Reference access denied");
    let allowed: Set<string>;
    if (form) {
      const items = await ctx.db.query("formItems").withIndex("by_formId", q => q.eq("formId", form._id)).take(2001);
      if (items.length > 2000) throw new Error("Reference requirements need review");
      allowed = new Set(items.flatMap(item => item.referencePhotoIds ?? []));
    } else {
      const captured = await readCapturedRequirements(ctx, job);
      allowed = new Set(captured ? referenceIds(captured.sections.filter(section => captured.snapshot.requiresPropertyConditionCheck || !section.propertyConditionCheck)) : []);
    }
    if (args.assetIds.some(id => !allowed.has(id))) throw new Error("Reference is not included in these requirements");
    return referenceUrls(ctx, user.companyId, args.assetIds, { jobId: job._id });
  },
});

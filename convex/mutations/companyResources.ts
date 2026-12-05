import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { internalMutation, mutation } from "../_generated/server";
import { v } from "convex/values";
import { requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { cleanResourceDescription, cleanResourceTitle, resourceUploadKey } from "../lib/companyResources";

const mime = v.union(v.literal("application/pdf"), v.literal("image/jpeg"), v.literal("image/png"), v.literal("image/webp"));

async function ownedResource(ctx: any, sessionToken: string, resourceId: any) {
  const user = await requireOwnerOrManagerCapability(ctx, sessionToken, undefined, "canManageDocuments");
  const resource = await ctx.db.get(resourceId);
  if (!resource || resource.companyId !== user.companyId) throw new Error("Resource unavailable");
  return { user, resource };
}

/** Called only after the HTTP action has inspected the uploaded bytes. */
export const finalizeUpload = internalMutation({
  args: {
    sessionToken: v.string(), intentId: v.id("resourceUploadIntents"), requestId: v.string(),
    resourceId: v.optional(v.id("companyResources")),
    expectedStorageId: v.optional(v.id("_storage")),
    storageId: v.id("_storage"), title: v.string(), description: v.optional(v.string()),
    originalFileName: v.string(), mimeType: mime, sizeBytes: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireOwnerOrManagerCapability(ctx, args.sessionToken, undefined, "canManageDocuments");
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const intent = await ctx.db.get(args.intentId);
    if (!intent || intent.companyId !== user.companyId || intent.userId !== user._id || intent.requestId !== args.requestId || intent.resourceId !== args.resourceId || intent.expectedStorageId !== args.expectedStorageId || intent.candidateStorageId !== args.storageId) throw new Error("Upload intent mismatch");
    if (intent.status === "completed" && intent.completedResourceId) return { resourceId: intent.completedResourceId, reused: true };
    if (intent.status !== "pending" || intent.expiresAt < Date.now()) throw new Error("Upload intent expired");
    if (intent.title !== args.title || intent.description !== args.description || intent.originalFileName !== args.originalFileName || intent.declaredMimeType !== args.mimeType) throw new Error("Upload metadata mismatch");
    const uploadKey = resourceUploadKey(user._id, args.requestId, args.resourceId);
    const prior = await ctx.db.query("companyResources")
      .withIndex("by_company_upload_request", (q) => q.eq("companyId", user.companyId).eq("lastUploadRequestId", uploadKey)).first();
    if (prior) {
      await ctx.db.patch(intent._id, { status: "completed", completedResourceId: prior._id });
      if (prior.storageId !== args.storageId) await ctx.storage.delete(args.storageId);
      return { resourceId: prior._id, reused: true };
    }
    const stored = await ctx.db.system.get("_storage", args.storageId);
    if (!stored || stored.size !== args.sizeBytes || stored._creationTime < intent.createdAt || stored.contentType !== `${intent.declaredMimeType}; scrub-intent=${intent.nonce}`) throw new Error("Uploaded file metadata is invalid");
    const title = cleanResourceTitle(args.title);
    const description = cleanResourceDescription(args.description);
    const now = Date.now();
    if (args.resourceId) {
      const resource = await ctx.db.get(args.resourceId);
      if (!resource || resource.companyId !== user.companyId) throw new Error("Resource unavailable");
      if (resource.status !== "active") throw new Error("Restore this resource before replacing its file");
      if (resource.storageId !== args.expectedStorageId) throw new Error("Resource file changed. Refresh and try again");
      await ctx.db.patch(resource._id, {
        title, description, storageId: args.storageId, originalFileName: args.originalFileName,
        mimeType: args.mimeType, sizeBytes: args.sizeBytes, updatedAt: now,
        publicDesignation: undefined,
        publicPdfCandidate: undefined,
        updatedByUserId: user._id, lastUploadRequestId: uploadKey,
      });
      await ctx.db.patch(intent._id, { status: "completed", completedResourceId: resource._id });
      await ctx.storage.delete(resource.storageId);
      return { resourceId: resource._id, reused: false };
    }
    if (args.expectedStorageId) throw new Error("Unexpected replacement file state");
    const resourceId = await ctx.db.insert("companyResources", {
      companyId: user.companyId, title, description, storageId: args.storageId,
      originalFileName: args.originalFileName, mimeType: args.mimeType, sizeBytes: args.sizeBytes,
      status: "active", createdAt: now, updatedAt: now,
      createdByUserId: user._id, updatedByUserId: user._id, lastUploadRequestId: uploadKey,
    });
    await ctx.db.patch(intent._id, { status: "completed", completedResourceId: resourceId });
    return { resourceId, reused: false };
  },
});

export const updateDetails = mutation({
  args: { sessionToken: v.string(), resourceId: v.id("companyResources"), title: v.string(), description: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, resource } = await ownedResource(ctx, args.sessionToken, args.resourceId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    await ctx.db.patch(resource._id, {
      title: cleanResourceTitle(args.title), description: cleanResourceDescription(args.description),
      updatedAt: Date.now(), updatedByUserId: user._id,
    });
    return resource._id;
  },
});

export const archive = mutation({
  args: { sessionToken: v.string(), resourceId: v.id("companyResources") },
  handler: async (ctx, args) => {
    const { user, resource } = await ownedResource(ctx, args.sessionToken, args.resourceId);
    if (resource.status !== "active") throw new Error("Resource is already archived");
    await ctx.db.patch(resource._id, { status: "archived", publicDesignation: undefined, publicPdfCandidate: undefined, updatedAt: Date.now(), updatedByUserId: user._id });
    return resource._id;
  },
});

export const restore = mutation({
  args: { sessionToken: v.string(), resourceId: v.id("companyResources") },
  handler: async (ctx, args) => {
    const { user, resource } = await ownedResource(ctx, args.sessionToken, args.resourceId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    if (resource.status !== "archived") throw new Error("Resource is already active");
    await ctx.db.patch(resource._id, { status: "active", updatedAt: Date.now(), updatedByUserId: user._id });
    return resource._id;
  },
});

export const deleteArchived = mutation({
  args: { sessionToken: v.string(), resourceId: v.id("companyResources") },
  handler: async (ctx, args) => {
    const { user, resource } = await ownedResource(ctx, args.sessionToken, args.resourceId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    if (resource.status !== "archived") throw new Error("Archive this resource before deleting it permanently");
    const assignment = await ctx.db.query("clientResourceAssignments")
      .withIndex("by_company_resource_relationship", (q) => q.eq("companyId", resource.companyId).eq("resourceId", resource._id))
      .first();
    if (assignment) throw new Error("Remove client access before deleting this resource permanently");
    const replacementIntents = await ctx.db.query("resourceUploadIntents")
      .withIndex("by_resourceId", q => q.eq("resourceId", resource._id)).collect();
    const completedIntents = await ctx.db.query("resourceUploadIntents")
      .withIndex("by_completedResourceId", q => q.eq("completedResourceId", resource._id)).collect();
    const intents = new Map([...replacementIntents, ...completedIntents].map(intent => [intent._id, intent]));
    for (const intent of intents.values()) {
      if (intent.status === "pending" && intent.candidateStorageId && intent.candidateStorageId !== resource.storageId) await ctx.storage.delete(intent.candidateStorageId);
      await ctx.db.delete(intent._id);
    }
    await ctx.storage.delete(resource.storageId);
    await ctx.db.delete(resource._id);
    return resource._id;
  },
});

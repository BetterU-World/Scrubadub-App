import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { ChecklistContent } from "./checklistDefinitionModel";
import { REFERENCE_LIMITS, REFERENCE_MIME_TYPES } from "./referencePhotoModel";

export function referenceIds(sections: ChecklistContent["sections"]) {
  const ids = [...new Set(sections.flatMap(section => section.tasks.flatMap(task => task.referencePhotoIds ?? [])))];
  if (ids.length > REFERENCE_LIMITS.perChecklist) throw new Error("Too many reference photos");
  return ids;
}

/** Publication and immutable-copy adoption share the same ownership boundary. */
export async function publishReferencePhotos(ctx: MutationCtx, user: { _id: Id<"users">; companyId: Id<"companies"> }, content: ChecklistContent) {
  const assets = await Promise.all(referenceIds(content.sections).map(id => ctx.db.get(id)));
  for (const asset of assets) {
    if (!asset || asset.companyId !== user.companyId || asset.scopeJobId || asset.state === "pending" ||
      asset.state === "staged" && asset.createdByUserId !== user._id || !asset.storageId) throw new Error("Reference photo unavailable or access denied");
    const stored = await ctx.db.system.get("_storage", asset.storageId);
    if (!stored || stored.size !== asset.size || stored.size <= 0 || stored.size > REFERENCE_LIMITS.bytes ||
      !REFERENCE_MIME_TYPES.some(type => type === asset.mimeType)) throw new Error("Reference photo file unavailable");
  }
  for (const asset of assets) if (asset!.state === "staged") await ctx.db.patch(asset!._id, { state: "published", publishedAt: Date.now() });
}

/** A transferred asset cannot be adopted into private configuration or other jobs. */
export async function transferReferencePhotos(ctx: MutationCtx, source: Doc<"jobs">, receiving: Doc<"jobs">, sections: ChecklistContent["sections"], actorId?: Id<"users">) {
  const mapping = new Map<Id<"referencePhotoAssets">, Id<"referencePhotoAssets">>();
  for (const id of referenceIds(sections)) {
    const asset = await ctx.db.get(id);
    if (!asset || asset.companyId !== source.companyId || asset.state !== "published" || !asset.storageId || asset.scopeJobId && asset.scopeJobId !== source._id) throw new Error("Shared reference photo requires review");
    const alias = await ctx.db.insert("referencePhotoAssets", { companyId: receiving.companyId, createdByUserId: actorId ?? asset.createdByUserId,
      createdAt: Date.now(), state: "published", storageId: asset.storageId, mimeType: asset.mimeType, size: asset.size,
      scopeJobId: receiving._id, sourceAssetId: asset._id, publishedAt: Date.now() });
    mapping.set(id, alias);
  }
  return sections.map(section => ({ ...section, tasks: section.tasks.map(task => ({ ...task,
    ...(task.referencePhotoIds?.length ? { referencePhotoIds: task.referencePhotoIds.map(id => mapping.get(id)!) } : {}) })) }));
}

export async function referenceUrls(ctx: QueryCtx, companyId: Id<"companies">, ids: Id<"referencePhotoAssets">[], options: { uploaderId?: Id<"users">; jobId?: Id<"jobs"> } = {}) {
  return Promise.all(ids.map(async id => {
    const asset = await ctx.db.get(id);
    if (!asset || asset.companyId !== companyId || asset.state === "pending" || !asset.storageId ||
      (asset.scopeJobId ? asset.scopeJobId !== options.jobId : asset.state === "staged" && asset.createdByUserId !== options.uploaderId)) return { assetId: id, url: null };
    return { assetId: id, url: await ctx.storage.getUrl(asset.storageId) };
  }));
}

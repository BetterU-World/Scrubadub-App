import { reliabilityEnforced } from "./lib/subscriptionEligibility";
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { AttachmentTarget } from "./lib/attachmentUploads";
import { REFERENCE_MIME_TYPES } from "./lib/referencePhotoModel";
import { mutation } from "./_generated/server";
import { attachmentTarget, attachmentTargetKey, authorizeAttachment } from "./lib/attachmentUploads";
import { requireActiveSubscription } from "./lib/subscriptionGating";

/** Follows Resource upload intents: a fresh unpredictable nonce in immutable storage metadata. */
export const begin = mutation({
  args: { sessionToken: v.string(), target: attachmentTarget, mimeType: v.string() },
  returns: v.object({ intentId: v.id("attachmentUploadIntents"), uploadUrl: v.string(), contentType: v.string(), expiresAt: v.number() }),
  handler: async (ctx, args) => {
    return issueAttachmentUpload(ctx, args.sessionToken, args.target, args.mimeType);
  },
});

export async function issueAttachmentUpload(ctx: MutationCtx, sessionToken: string, target: AttachmentTarget, mimeType: string) {
    const user = await authorizeAttachment(ctx, sessionToken, target);
    if (target.kind === "checklistReference" && (await ctx.db.get(target.assetId))?.intentId) throw new Error("Reference upload already issued");
    if (!user.companyId) throw new Error("Company access required");
    if (!reliabilityEnforced()) await requireActiveSubscription(ctx, user.companyId);
    const allowed = target.kind === "onboardingPdf" ? ["application/pdf"] : target.kind === "checklistReference" ? [...REFERENCE_MIME_TYPES] : ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(mimeType)) throw new Error("Unsupported attachment type");
    const nonce = crypto.randomUUID();
    const createdAt = Date.now();
    const expiresAt = createdAt + 60 * 60 * 1000;
    const intentId = await ctx.db.insert("attachmentUploadIntents", {
      userId: user._id, companyId: user.companyId, targetKey: attachmentTargetKey(target),
      nonce, mimeType: mimeType, status: "pending", createdAt, expiresAt,
    });
    return { intentId, uploadUrl: await ctx.storage.generateUploadUrl(), contentType: `${mimeType}; scrub-attachment=${nonce}`, expiresAt };
}

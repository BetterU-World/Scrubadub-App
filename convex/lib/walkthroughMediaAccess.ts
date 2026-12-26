import { v, type Infer } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireSmartEstimatePreview } from "./smartEstimateAccess";
import { requireSubscriptionOperation } from "./subscriptionOperations";
import {
  mediaAuth,
  PHOTO_TTL,
  type PrivatePhoto,
} from "./walkthroughMediaModel";
export async function mediaActor(
  ctx: MutationCtx | QueryCtx,
  args: Infer<typeof mediaAuthValidator>,
  writing = false,
) {
  const actor = await requireSmartEstimatePreview(ctx, args, "sales");
  if (writing)
    await requireSubscriptionOperation(
      ctx,
      actor.companyId,
      "new_operational_work",
    );
  return actor;
}
const mediaAuthValidator = v.object(mediaAuth);
export async function ownedMedia(
  ctx: MutationCtx | QueryCtx,
  actor: Doc<"users">,
  id: Id<"walkthroughMedia">,
) {
  const row = await ctx.db.get(id);
  if (!row || row.companyId !== actor.companyId)
    throw Error("Photo unavailable");
  return row;
}
export async function canReadMedia(
  ctx: QueryCtx,
  actor: Doc<"users">,
  row: Doc<"walkthroughMedia">,
  now: number,
) {
  if (row.state === "attached" && row.walkthroughId) {
    const w = await ctx.db.get(row.walkthroughId);
    return (
      !!w &&
      w.companyId === actor.companyId &&
      w.privatePhotos?.some((p) => p.mediaId === row._id)
    );
  }
  return (
    row.actorId === actor._id && row.state === "ready" && row.expiresAt > now
  );
}
export async function commitPrivatePhotos(
  ctx: MutationCtx,
  actor: Doc<"users">,
  walkthroughId: Id<"walkthroughs">,
  photos: PrivatePhoto[],
  previous: PrivatePhoto[] = [],
) {
  if (
    photos.length > 30 ||
    new Set(photos.map((p) => p.mediaId)).size !== photos.length
  )
    throw Error("Choose no more than 30 distinct photos");
  const now = Date.now();
  for (const p of photos) {
    if ((p.caption?.length ?? 0) > 1000 || (p.area?.length ?? 0) > 120)
      throw Error("Photo description is too long");
    const row = await ownedMedia(ctx, actor, p.mediaId);
    if (
      !row.storageId ||
      (row.walkthroughId && row.walkthroughId !== walkthroughId) ||
      !(
        (row.state === "attached" && row.walkthroughId === walkthroughId) ||
        (row.state === "ready" &&
          row.actorId === actor._id &&
          row.expiresAt > now)
      )
    )
      throw Error("Photo is not ready for this walkthrough");
    await ctx.db.patch(row._id, {
      state: "attached",
      walkthroughId,
      expiresAt: now + PHOTO_TTL,
    });
  }
  for (const old of previous.filter(
    (p) => !photos.some((n) => n.mediaId === p.mediaId),
  )) {
    const row = await ownedMedia(ctx, actor, old.mediaId);
    if (row.walkthroughId === walkthroughId && row.state === "attached")
      await ctx.db.patch(row._id, {
        state: "retired",
        expiresAt: now + PHOTO_TTL,
      });
  }
  await ctx.db.patch(walkthroughId, {
    privatePhotos: photos.map((p) => ({
      ...p,
      caption: p.caption?.trim() || undefined,
      area: p.area?.trim() || undefined,
    })),
  });
}

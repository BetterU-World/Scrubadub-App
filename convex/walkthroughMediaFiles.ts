"use node";
import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { normalizeMedia } from "./micrositeMediaFiles";
import { mediaAuth, photoTag } from "./lib/walkthroughMediaModel";
import { mediaMime } from "./lib/micrositeMediaModel";
const args = { ...mediaAuth, mediaId: v.id("walkthroughMedia") };
export const upload = action({
  args: { ...args, data: v.bytes() },
  returns: v.id("walkthroughMedia"),
  handler: async (ctx, args): Promise<Id<"walkthroughMedia">> => {
    if (args.data.byteLength < 1 || args.data.byteLength > 600000)
      throw Error("Choose a smaller photo");
    const { data: input, ...auth } = args;
    const claim = await ctx.runMutation(internal.walkthroughMedia.claim, auth);
    if (claim.ready) return args.mediaId;
    let candidate: Id<"_storage"> | undefined;
    try {
      const image = await normalizeMedia(
        Buffer.from(input),
        "gallery",
        claim.mime,
      );
      candidate = await ctx.storage.store(
        new Blob([new Uint8Array(image.data)], {
          type: image.mime + photoTag(args.mediaId, claim.lease),
        }),
      );
      return await ctx.runMutation(internal.walkthroughMedia.finish, {
        ...auth,
        lease: claim.lease,
        storageId: candidate,
        mime: image.mime,
        bytes: image.data.length,
        width: image.width,
        height: image.height,
      });
    } catch (error) {
      console.warn(
        "Walkthrough photo upload failed",
        error instanceof Error ? error.message : "unknown",
      );
      await ctx.runMutation(internal.walkthroughMedia.release, {
        ...auth,
        lease: claim.lease,
        candidate,
      });
      throw Error("Photo upload could not finish. Retry this photo");
    }
  },
});
export const read = action({
  args,
  returns: v.union(v.null(), v.object({ data: v.bytes(), mime: mediaMime })),
  handler: async (
    ctx,
    args,
  ): Promise<{
    data: ArrayBuffer;
    mime: "image/jpeg" | "image/png" | "image/webp";
  } | null> => {
    const file = await ctx.runQuery(internal.walkthroughMedia.readFile, {
      ...args,
      now: Date.now(),
    });
    if (!file) return null;
    const blob = await ctx.storage.get(file.storageId);
    if (!blob || blob.size !== file.bytes) return null;
    const data = await blob.arrayBuffer();
    const current = await ctx.runQuery(internal.walkthroughMedia.readFile, {
      ...args,
      now: Date.now(),
    });
    return current?.storageId === file.storageId
      ? { data, mime: file.mime }
      : null;
  },
});

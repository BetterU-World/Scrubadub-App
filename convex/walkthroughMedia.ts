import {
  mediaActor,
  ownedMedia,
  canReadMedia,
} from "./lib/walkthroughMediaAccess";
import { v } from "convex/values";
import {
  mutation,
  query,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { mediaMime } from "./lib/micrositeMediaModel";
import {
  mediaAuth,
  PHOTO_TTL,
  PRIVATE_PHOTO_MARKER,
  photoTag,
  parsePhotoTag,
} from "./lib/walkthroughMediaModel";
const mediaId = v.id("walkthroughMedia");
const authId = { ...mediaAuth, mediaId };
export const begin = mutation({
  args: {
    ...mediaAuth,
    operationKey: v.string(),
    mime: mediaMime,
    walkthroughId: v.optional(v.id("walkthroughs")),
  },
  returns: mediaId,
  handler: async (ctx, args) => {
    const actor = await mediaActor(ctx, args, true),
      now = Date.now();
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(args.operationKey))
      throw Error("Invalid photo operation");
    const prior = await ctx.db
      .query("walkthroughMedia")
      .withIndex("by_company_actor_operation", (q) =>
        q
          .eq("companyId", actor.companyId)
          .eq("actorId", actor._id)
          .eq("operationKey", args.operationKey),
      )
      .unique();
    if (prior) {
      if (
        prior.inputMime !== args.mime ||
        prior.walkthroughId !== args.walkthroughId
      )
        throw Error("Photo operation changed");
      return prior._id;
    }
    if (args.walkthroughId) {
      const w = await ctx.db.get(args.walkthroughId);
      if (
        !w ||
        w.companyId !== actor.companyId ||
        w.status === "archived" ||
        w.appointmentStatus === "cancelled"
      )
        throw Error("Walkthrough unavailable");
    }
    const hourly = await ctx.db
      .query("walkthroughMedia")
      .withIndex("by_actor", (q) =>
        q.eq("actorId", actor._id).gte("_creationTime", now - 3600000),
      )
      .take(61);
    const pending = (
      await Promise.all(
        (["pending", "processing", "ready"] as const).map((state) =>
          ctx.db
            .query("walkthroughMedia")
            .withIndex("by_actor_state_expiry", (q) =>
              q
                .eq("actorId", actor._id)
                .eq("state", state)
                .gt("expiresAt", Date.now()),
            )
            .take(31),
        ),
      )
    )
      .flat()
      .filter((r) => r.expiresAt > now);
    if (hourly.length >= 60 || pending.length >= 30)
      throw Error("Photo upload limit reached. Save or remove pending photos");
    return ctx.db.insert("walkthroughMedia", {
      companyId: actor.companyId,
      actorId: actor._id,
      operationKey: args.operationKey,
      walkthroughId: args.walkthroughId,
      mime: args.mime,
      inputMime: args.mime,
      state: "pending",
      expiresAt: now + PHOTO_TTL,
      attempts: 0,
      leases: [],
    });
  },
});
export const claim = internalMutation({
  args: authId,
  returns: v.object({ ready: v.boolean(), lease: v.string(), mime: mediaMime }),
  handler: async (ctx, args) => {
    const actor = await mediaActor(ctx, args, true),
      row = await ownedMedia(ctx, actor, args.mediaId),
      now = Date.now();
    if (row.actorId !== actor._id) throw Error("Photo uploader required");
    if (
      (row.state === "ready" || row.state === "attached") &&
      row.storageId &&
      (row.state === "attached" || row.expiresAt > now)
    )
      return { ready: true, lease: "", mime: row.mime };
    if (
      row.expiresAt <= now ||
      !["pending", "processing"].includes(row.state) ||
      (row.leaseUntil ?? 0) > now ||
      row.attempts >= 3
    )
      throw Error("Photo upload unavailable. Try again later");
    if (row.walkthroughId) {
      const w = await ctx.db.get(row.walkthroughId);
      if (
        !w ||
        w.companyId !== actor.companyId ||
        w.status === "archived" ||
        w.appointmentStatus === "cancelled"
      )
        throw Error("Walkthrough unavailable");
    }
    const lease = crypto.randomUUID();
    await ctx.db.patch(row._id, {
      state: "processing",
      lease,
      leaseUntil: now + 120000,
      leases: [...row.leases, lease],
      attempts: row.attempts + 1,
    });
    return { ready: false, lease, mime: row.inputMime };
  },
});
export const finish = internalMutation({
  args: {
    ...authId,
    lease: v.string(),
    storageId: v.id("_storage"),
    mime: mediaMime,
    bytes: v.number(),
    width: v.number(),
    height: v.number(),
  },
  returns: mediaId,
  handler: async (ctx, args) => {
    const actor = await mediaActor(ctx, args, true),
      row = await ownedMedia(ctx, actor, args.mediaId);
    if (row.actorId !== actor._id) throw Error("Photo uploader required");
    if (
      (row.state === "ready" || row.state === "attached") &&
      row.storageId === args.storageId
    )
      return row._id;
    if (row.walkthroughId) {
      const w = await ctx.db.get(row.walkthroughId);
      if (
        !w ||
        w.companyId !== actor.companyId ||
        w.status === "archived" ||
        w.appointmentStatus === "cancelled"
      )
        throw Error("Walkthrough unavailable");
    }
    const file = await ctx.db.system.get(args.storageId);
    if (
      row.state !== "processing" ||
      row.lease !== args.lease ||
      (row.leaseUntil ?? 0) <= Date.now() ||
      row.expiresAt <= Date.now() ||
      !file ||
      file.size !== args.bytes ||
      file.contentType !== args.mime + photoTag(row._id, args.lease) ||
      args.bytes < 1 ||
      args.bytes > 600000 ||
      !Number.isInteger(args.width) ||
      !Number.isInteger(args.height) ||
      args.width < 1 ||
      args.height < 1 ||
      args.width > 1600 ||
      args.height > 1600
    )
      throw Error("Photo finalization unavailable");
    await ctx.db.patch(row._id, {
      state: "ready",
      storageId: args.storageId,
      mime: args.mime,
      bytes: args.bytes,
      width: args.width,
      height: args.height,
      leaseUntil: undefined,
    });
    return row._id;
  },
});
export const release = internalMutation({
  args: {
    ...authId,
    lease: v.string(),
    candidate: v.optional(v.id("_storage")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Internal settlement is deliberately independent of a now-revoked session.
    const row = await ctx.db.get(args.mediaId);
    if (args.candidate) {
      const stored = await ctx.db.system.get(args.candidate);
      const used = await ctx.db
        .query("walkthroughMedia")
        .withIndex("by_storageId", (q) => q.eq("storageId", args.candidate!))
        .first();
      if (
        !used &&
        stored?.contentType?.endsWith(photoTag(args.mediaId, args.lease))
      )
        await ctx.storage.delete(args.candidate);
    }
    if (row?.lease === args.lease && row.state === "processing")
      await ctx.db.patch(row._id, {
        state: "pending",
        lease: undefined,
        leaseUntil: undefined,
      });
    return null;
  },
});
export const cancel = mutation({
  args: authId,
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await mediaActor(ctx, args),
      row = await ownedMedia(ctx, actor, args.mediaId);
    if (row.actorId !== actor._id || row.state === "attached")
      throw Error("Remove saved photos through Save");
    if (row.state !== "deleted")
      await ctx.db.patch(row._id, {
        state: "cancelled",
        expiresAt: Math.max(Date.now(), row.leaseUntil ?? 0),
      });
    return null;
  },
});
export const readFile = internalQuery({
  args: { ...authId, now: v.number() },
  returns: v.union(
    v.null(),
    v.object({
      storageId: v.id("_storage"),
      mime: mediaMime,
      bytes: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const actor = await mediaActor(ctx, args),
      row = await ownedMedia(ctx, actor, args.mediaId);
    return row.storageId &&
      row.bytes &&
      (await canReadMedia(ctx, actor, row, args.now))
      ? { storageId: row.storageId, mime: row.mime, bytes: row.bytes }
      : null;
  },
});
export const cleanup = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const now = Date.now();
    let deleted = 0;
    for (const state of [
      "pending",
      "processing",
      "ready",
      "retired",
      "cancelled",
      "attached",
    ] as const) {
      const rows = await ctx.db
        .query("walkthroughMedia")
        .withIndex("by_state_expiry", (q) =>
          q.eq("state", state).lt("expiresAt", now),
        )
        .take(16);
      for (const row of rows) {
        if ((row.leaseUntil ?? 0) > now) continue;
        const w = row.walkthroughId
          ? await ctx.db.get(row.walkthroughId)
          : null;
        if (w?.privatePhotos?.some((p) => p.mediaId === row._id)) {
          await ctx.db.patch(row._id, { expiresAt: now + PHOTO_TTL });
          continue;
        }
        if (row.storageId) await ctx.storage.delete(row.storageId);
        await ctx.db.patch(row._id, {
          state: "deleted",
          storageId: undefined,
          lease: undefined,
          leaseUntil: undefined,
        });
        deleted++;
      }
    }
    // Bounded inventory sweep recovers the crash window between store() and finalization.
    const cursor = await ctx.db
      .query("walkthroughMediaMaintenance")
      .withIndex("by_key", (q) => q.eq("key", "storage"))
      .unique();
    const page = await ctx.db.system
      .query("_storage")
      .paginate({ cursor: cursor?.cursor ?? null, numItems: 50 });
    for (const file of page.page) {
      if (
        file._creationTime + PHOTO_TTL > now ||
        !file.contentType?.includes(PRIVATE_PHOTO_MARKER)
      )
        continue;
      const tag = parsePhotoTag(file.contentType);
      if (!tag) continue;
      const id = ctx.db.normalizeId("walkthroughMedia", tag.id);
      if (!id) continue;
      const row = await ctx.db.get(id);
      if (
        !row ||
        !row.leases.includes(tag.lease) ||
        (row.leaseUntil ?? 0) > now ||
        row.storageId === file._id
      )
        continue;
      const used = await ctx.db
        .query("walkthroughMedia")
        .withIndex("by_storageId", (q) => q.eq("storageId", file._id))
        .first();
      if (!used) {
        await ctx.storage.delete(file._id);
        deleted++;
      }
    }
    const next = page.isDone ? null : page.continueCursor;
    if (cursor) await ctx.db.patch(cursor._id, { cursor: next });
    else
      await ctx.db.insert("walkthroughMediaMaintenance", {
        key: "storage",
        cursor: next,
      });
    return deleted;
  },
});

export const pending = query({
  args: { ...mediaAuth, walkthroughId: v.optional(v.id("walkthroughs")) },
  returns: v.array(
    v.object({
      mediaId,
      expiresAt: v.number(),
      state: v.union(
        v.literal("pending"),
        v.literal("processing"),
        v.literal("ready"),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const actor = await mediaActor(ctx, args);
    const rows = (
      await Promise.all(
        (["pending", "processing", "ready"] as const).map((state) =>
          ctx.db
            .query("walkthroughMedia")
            .withIndex("by_actor_state_expiry", (q) =>
              q.eq("actorId", actor._id).eq("state", state),
            )
            .order("desc")
            .take(31),
        ),
      )
    ).flat();
    return rows
      .filter(
        (r) =>
          r.companyId === actor.companyId &&
          (!r.walkthroughId || r.walkthroughId === args.walkthroughId),
      )
      .map((r) => ({
        mediaId: r._id,
        expiresAt: r.expiresAt,
        state: r.state as "pending" | "processing" | "ready",
      }));
  },
});

import { defineTable } from "convex/server";
import { v, type Infer } from "convex/values";
import { mediaMime } from "./micrositeMediaModel";
export const PHOTO_TTL = 24 * 60 * 60 * 1000;
export const PRIVATE_PHOTO_MARKER = "; scrub-walkthrough-photo=";
export const mediaAuth = { userId: v.id("users"), sessionToken: v.string() };
export const privatePhoto = v.object({
  mediaId: v.id("walkthroughMedia"),
  caption: v.optional(v.string()),
  area: v.optional(v.string()),
});
export type PrivatePhoto = Infer<typeof privatePhoto>;
export const privateMediaTables = {
  walkthroughMedia: defineTable({
    companyId: v.id("companies"),
    actorId: v.id("users"),
    operationKey: v.string(),
    walkthroughId: v.optional(v.id("walkthroughs")),
    state: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("ready"),
      v.literal("attached"),
      v.literal("retired"),
      v.literal("cancelled"),
      v.literal("deleted"),
    ),
    expiresAt: v.number(),
    inputMime: mediaMime,
    mime: mediaMime,
    storageId: v.optional(v.id("_storage")),
    bytes: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    leases: v.array(v.string()),
    lease: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    attempts: v.number(),
  })
    .index("by_company_actor_operation", [
      "companyId",
      "actorId",
      "operationKey",
    ])
    .index("by_actor", ["actorId"])
    .index("by_actor_state_expiry", ["actorId", "state", "expiresAt"])
    .index("by_state_expiry", ["state", "expiresAt"])
    .index("by_storageId", ["storageId"]),
  walkthroughMediaMaintenance: defineTable({
    key: v.string(),
    cursor: v.union(v.string(), v.null()),
  }).index("by_key", ["key"]),
};

// Blob MIME values are ASCII-lowercased; encode opaque IDs without losing case.
export function photoTag(id: string, lease: string) {
  return (
    PRIVATE_PHOTO_MARKER +
    Array.from(id)
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
      .join("") +
    "." +
    lease
  );
}
export function parsePhotoTag(contentType: string) {
  const tag = contentType.split(PRIVATE_PHOTO_MARKER)[1];
  if (!tag) return null;
  const [hex, lease] = tag.split(".");
  if (!/^(?:[0-9a-f]{2})+$/.test(hex) || !lease) return null;
  return {
    id: hex
      .match(/../g)!
      .map((p) => String.fromCharCode(parseInt(p, 16)))
      .join(""),
    lease,
  };
}

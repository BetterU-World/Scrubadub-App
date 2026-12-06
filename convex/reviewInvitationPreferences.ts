import { invitationBusinessReplyTo } from "./lib/reviewInvitationReplyTo";
import { invitationOperationReadiness } from "./lib/reviewInvitationOperations";
import { invitationUnsubscribeDigest } from "./lib/reviewInvitationToken";
import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import {
  requireVerifiedClientSession,
  requireOwnerSession,
} from "./lib/sessionAuth";
import { normalizedEmail } from "./lib/reviewRequestEligibility";
import { hashTokenForLookup } from "./lib/tokenHash";
import { checkRateLimit } from "./lib/rateLimit";
export const preferences = query({
  args: { sessionToken: v.string(), clientUserId: v.id("clientUsers") },
  returns: v.array(
    v.object({
      companyId: v.id("companies"),
      companyName: v.string(),
      granted: v.boolean(),
      suppressed: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const client = await requireVerifiedClientSession(
        ctx,
        args.sessionToken,
        args.clientUserId,
      ),
      email = normalizedEmail(client.email);
    const relationships = await ctx.db
      .query("clientRelationships")
      .withIndex("by_clientUserId", (q) => q.eq("clientUserId", client._id))
      .take(100);
    const result = [];
    for (const id of new Set(
      relationships
        .filter((r) => r.status === "active")
        .map((r) => r.companyId),
    )) {
      const company = await ctx.db.get(id);
      if (!company) continue;
      const p = await ctx.db
        .query("reviewInvitationPreferences")
        .withIndex("by_company_email", (q) =>
          q.eq("companyId", id).eq("email", email),
        )
        .unique();
      const s = await ctx.db
        .query("reviewInvitationSuppressions")
        .withIndex("by_email", (q) => q.eq("email", email))
        .first();
      result.push({
        companyId: id,
        companyName: company.name,
        granted: p?.granted === true && p.clientUserId === client._id,
        suppressed: !!s,
      });
    }
    return result;
  },
});
export const setPreference = mutation({
  args: {
    sessionToken: v.string(),
    clientUserId: v.id("clientUsers"),
    companyId: v.id("companies"),
    granted: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const client = await requireVerifiedClientSession(
        ctx,
        args.sessionToken,
        args.clientUserId,
      ),
      email = normalizedEmail(client.email);
    const relationships = await ctx.db
      .query("clientRelationships")
      .withIndex("by_clientUserId", (q) => q.eq("clientUserId", client._id))
      .take(100);
    if (
      !relationships.some(
        (r) => r.companyId === args.companyId && r.status === "active",
      )
    )
      throw Error("Company unavailable");
    const identities = await ctx.db
      .query("clientUsers")
      .withIndex("by_email", (q) => q.eq("email", client.email))
      .take(2);
    if (args.granted && identities.length !== 1)
      throw Error("Ambiguous recipient identity");
    await checkRateLimit(ctx, {
      key: "review-preference:" + client._id,
      limit: 30,
      windowMs: 3600000,
    });
    const old = await ctx.db
      .query("reviewInvitationPreferences")
      .withIndex("by_company_email", (q) =>
        q.eq("companyId", args.companyId).eq("email", email),
      )
      .unique();
    if (args.granted && old?.clientUserId && old.clientUserId !== client._id)
      throw Error("Ambiguous shared mailbox");
    if (old?.granted === args.granted && old.clientUserId === client._id)
      return null;
    const revision = Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const fields = {
      revision,
      companyId: args.companyId,
      email,
      clientUserId: client._id,
      granted: args.granted,
      version: "review-invitations-v1" as const,
      updatedAt: Date.now(),
    };
    if (old) await ctx.db.patch(old._id, fields);
    else await ctx.db.insert("reviewInvitationPreferences", fields);
    await ctx.db.insert("reviewInvitationPreferenceEvents", {
      companyId: args.companyId,
      email,
      clientUserId: client._id,
      granted: args.granted,
      version: "review-invitations-v1",
      source: "portal",
      revision,
      occurredAt: Date.now(),
    });
    return null;
  },
});
export const activate = mutation({
  args: {
    sessionToken: v.string(),
    confirmed: v.boolean(),
    expectedReplyTo: v.optional(v.string()),
    replyToConfirmed: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    if (!args.confirmed) throw Error("Activation confirmation required");
    const operational = await invitationOperationReadiness(
      ctx,
      owner.companyId,
    );
    if (operational.reason || !operational.operation)
      throw Error(operational.reason ?? "operational_activation_required");
    const businessReplyTo = await invitationBusinessReplyTo(
      ctx,
      owner.companyId,
    );
    if (
      !businessReplyTo ||
      !args.replyToConfirmed ||
      args.expectedReplyTo !== businessReplyTo
    )
      throw Error("Authorized company business Reply-To confirmation required");
    // Owner authorization covers FUTURE requests and this business reply mailbox only.
    const old = await ctx.db
      .query("reviewRequestSettings")
      .withIndex("by_company", (q) => q.eq("companyId", owner.companyId))
      .unique();
    const now = Date.now(),
      activation = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    const fields = {
      companyId: owner.companyId,
      enabled: false,
      delayHours: old?.delayHours ?? 24,
      generation: (old?.generation ?? 0) + 1,
      enabledAt: now,
      deliveryActivation: activation,
      operationalEpoch: operational.operation.epoch,
      reviewReplyTo: businessReplyTo,
      replyToConfirmedBy: owner._id,
      replyToConfirmedAt: now,
      activatedAt: now,
      updatedAt: now,
    };
    if (old) await ctx.db.patch(old._id, fields);
    else await ctx.db.insert("reviewRequestSettings", fields);
    return null;
  },
});
export const unsubscribe = internalMutation({
  args: { token: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!/^[a-f0-9]{64}$/.test(args.token)) return null;
    const hash = await invitationUnsubscribeDigest(args.token);
    const row = await ctx.db
      .query("reviewRequests")
      .withIndex("by_unsubscribe", (q) => q.eq("unsubscribeHash", hash))
      .unique();
    if (!row) return null;
    const old = await ctx.db
      .query("reviewInvitationPreferences")
      .withIndex("by_company_email", (q) =>
        q.eq("companyId", row.companyId).eq("email", row.recipientEmail),
      )
      .unique();
    if (old?.granted === false) return null;
    const fields = {
      revision: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
      companyId: row.companyId,
      email: row.recipientEmail,
      clientUserId: row.clientUserId,
      granted: false,
      version: "review-invitations-v1" as const,
      updatedAt: Date.now(),
    };
    if (old) await ctx.db.patch(old._id, fields);
    else await ctx.db.insert("reviewInvitationPreferences", fields);
    await ctx.db.insert("reviewInvitationPreferenceEvents", {
      companyId: row.companyId,
      email: row.recipientEmail,
      clientUserId: row.clientUserId,
      granted: false,
      version: "review-invitations-v1",
      source: "unsubscribe",
      revision: fields.revision,
      occurredAt: Date.now(),
    });
    return null;
  },
});

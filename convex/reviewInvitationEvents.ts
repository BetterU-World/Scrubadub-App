import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { normalizedEmail } from "./lib/reviewRequestEligibility";
export const receive = internalMutation({
  args: {
    eventId: v.string(),
    kind: v.string(),
    messageId: v.optional(v.string()),
    emails: v.array(v.string()),
    occurredAt: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (
      await ctx.db
        .query("reviewInvitationEvents")
        .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
        .first()
    )
      return null;
    const row = args.messageId
      ? await ctx.db
          .query("reviewRequests")
          .withIndex("by_provider_message", (q) =>
            q.eq("providerMessageId", args.messageId),
          )
          .unique()
      : null;
    await ctx.db.insert("reviewInvitationEvents", {
      eventId: args.eventId,
      kind: args.kind,
      messageId: args.messageId,
      requestId: row?._id,
      occurredAt: args.occurredAt,
      receivedAt: Date.now(),
    });
    const denied = [
      "email.bounced",
      "email.complained",
      "email.suppressed",
      "contact.unsubscribed",
    ].includes(args.kind);
    if (denied)
      for (const raw of args.emails) {
        const email = normalizedEmail(raw);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
          continue;
        if (
          !(await ctx.db
            .query("reviewInvitationSuppressions")
            .withIndex("by_email", (q) => q.eq("email", email))
            .first())
        )
          await ctx.db.insert("reviewInvitationSuppressions", {
            email,
            reason: args.kind,
            occurredAt: Date.now(),
          });
      }
    if (row) {
      if (denied)
        await ctx.db.patch(row._id, {
          status: "suppressed",
          failureReason: args.kind,
          updatedAt: Date.now(),
        });
      else if (args.kind === "email.delivered" && row.status !== "suppressed")
        await ctx.db.patch(row._id, {
          status: "delivered",
          deliveredAt: args.occurredAt,
          updatedAt: Date.now(),
        });
      else if (
        args.kind === "email.failed" &&
        !["suppressed", "delivered"].includes(row.status)
      )
        await ctx.db.patch(row._id, {
          status: "failed",
          failureReason: "provider_failed",
          updatedAt: Date.now(),
        });
    }
    return null;
  },
});

import { invitationOperationReadiness } from "./lib/reviewInvitationOperations";
import { invitationBusinessReplyTo } from "./lib/reviewInvitationReplyTo";
import { invitationUnsubscribeDigest } from "./lib/reviewInvitationToken";
import { v } from "convex/values";
import { internalQuery, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { invitationPayload } from "./lib/reviewInvitationModel";
import { invitationSendEligibility } from "./lib/reviewInvitationPolicy";
import { invitationSenderConfig } from "./lib/reviewInvitationSender";
import { hashTokenForLookup } from "./lib/tokenHash";
import { reviewInvitation } from "./lib/reviewInvitation";
import { sendOutcome } from "./lib/operationalEmailModel";
const id = v.id("reviewRequests");
const WINDOW = 23 * 3600000,
  LEASE = 10 * 60000;
export const context = internalQuery({
  args: { requestId: id },
  returns: v.union(
    v.null(),
    v.object({ email: v.string(), blocker: v.optional(v.string()) }),
  ),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId);
    const op = r
      ? await invitationOperationReadiness(ctx, r.companyId, r.recipientEmail)
      : null;
    const blocker =
      op?.reason ??
      (r &&
      op?.operation &&
      (r.operationalEpoch !== op.operation.epoch ||
        r.requestedAt < op.operation.cutoff)
        ? "old_operational_activation"
        : undefined);
    return r &&
      r.deliveryActivation &&
      ["scheduled", "failed", "unknown", "claimed"].includes(r.status)
      ? { email: r.recipientEmail, ...(blocker ? { blocker } : {}) }
      : null;
  },
});
export const block = internalMutation({
  args: { requestId: id, reason: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId);
    if (
      r &&
      r.deliveryActivation &&
      ["scheduled", "failed", "unknown"].includes(r.status)
    )
      await ctx.db.patch(r._id, {
        status: r.firstAttemptAt
          ? "unknown"
          : args.reason === "provider_suppressed"
            ? "suppressed"
            : "failed",
        failureReason: args.reason,
        updatedAt: Date.now(),
      });
    return null;
  },
});
export const claim = internalMutation({
  args: { requestId: id },
  returns: v.union(
    v.null(),
    v.object({
      claim: v.string(),
      payload: invitationPayload,
      key: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId),
      now = Date.now();
    if (
      !r ||
      !r.deliveryActivation ||
      !["scheduled", "failed", "unknown", "claimed"].includes(r.status) ||
      r.scheduledAt > now ||
      (r.status === "claimed" && (r.leaseUntil ?? Infinity) > now)
    )
      return null;
    const reason = await invitationSendEligibility(ctx, r);
    if (reason) {
      await ctx.db.patch(r._id, {
        status: r.firstAttemptAt ? "unknown" : "suppressed",
        failureReason: reason,
        updatedAt: now,
      });
      return null;
    }
    if (
      (r.attempts ?? 0) >= 4 ||
      (r.firstAttemptAt !== undefined && now - r.firstAttemptAt >= WINDOW)
    ) {
      await ctx.db.patch(r._id, {
        status: "unknown",
        failureReason: "retry_window_expired",
        leaseUntil: undefined,
        updatedAt: now,
      });
      return null;
    }
    let config;
    try {
      config = invitationSenderConfig();
    } catch {
      await ctx.db.patch(r._id, {
        status: r.firstAttemptAt ? "unknown" : "failed",
        failureReason: "sender_setup_required",
        updatedAt: now,
      });
      return null;
    }
    const configHash = await hashTokenForLookup(JSON.stringify(config));
    if (r.senderConfigHash && r.senderConfigHash !== configHash) {
      await ctx.db.patch(r._id, {
        status: "unknown",
        failureReason: "sender_configuration_changed",
        updatedAt: now,
      });
      return null;
    }
    const token = await hashTokenForLookup("review-unsubscribe-v1:" + r._id),
      unsubscribeUrl =
        config.http +
        "/review-invitations/unsubscribe?t=" +
        token +
        "&lang=" +
        r.language;
    const content = reviewInvitation({
      companyName: r.companyName,
      language: r.language,
      destination: r.destination,
    });
    const es = r.language === "es";
    const payload = {
      from: config.from,
      replyTo: (await invitationBusinessReplyTo(ctx, r.companyId))!,
      to: r.recipientEmail,
      subject: content.subject,
      text:
        content.text +
        (es
          ? "\nPara consultas sobre el servicio, responde directamente a la empresa. SCRUB solo entrega esta invitación."
          : "\nFor service questions, reply directly to the cleaning company. SCRUB only delivers this invitation.") +
        "\n\n" +
        config.app +
        content.destination +
        "\n\n" +
        (es
          ? "Invitación promocional opcional enviada por SCRUB en nombre de "
          : "Optional promotional invitation sent by SCRUB on behalf of ") +
        r.companyName +
        ".\n" +
        config.postal +
        "\n\n" +
        (es
          ? "Cancelar estas invitaciones (sin iniciar sesión): "
          : "Unsubscribe from these invitations (no login required): ") +
        unsubscribeUrl,
      unsubscribeUrl,
    };
    if (
      r.frozen &&
      Object.entries(payload).some(
        ([k, value]) => r.frozen![k as keyof typeof payload] !== value,
      )
    ) {
      await ctx.db.patch(r._id, {
        status: "unknown",
        failureReason: "frozen_content_changed",
        updatedAt: now,
      });
      return null;
    }
    const claim = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    await ctx.db.patch(r._id, {
      status: "claimed",
      claim,
      leaseUntil: now + LEASE,
      firstAttemptAt: r.firstAttemptAt ?? now,
      attempts: (r.attempts ?? 0) + 1,
      frozen: r.frozen ?? payload,
      senderConfigHash: configHash,
      unsubscribeHash: await invitationUnsubscribeDigest(token),
      failureReason: undefined,
      updatedAt: now,
    });
    // Durable watchdog for lost action/finish responses, same key and bounded window.
    await ctx.scheduler.runAt(
      now + LEASE,
      internal.reviewInvitationDelivery.recover,
      { requestId: r._id },
    );
    return {
      claim,
      payload: r.frozen ?? payload,
      key: r.providerIdempotencyKey,
    };
  },
});
export const authorize = internalMutation({
  args: { requestId: id, claim: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId);
    if (
      !r ||
      r.status !== "claimed" ||
      r.claim !== args.claim ||
      (r.leaseUntil ?? 0) <= Date.now() ||
      Date.now() - (r.firstAttemptAt ?? 0) >= WINDOW
    )
      return false;
    let reason = await invitationSendEligibility(ctx, r);
    try {
      if (
        (await hashTokenForLookup(JSON.stringify(invitationSenderConfig()))) !==
        r.senderConfigHash
      )
        reason = "sender_configuration_changed";
    } catch {
      reason = "sender_setup_required";
    }
    if (reason) {
      await ctx.db.patch(r._id, {
        status: r.inFlightAt ? "unknown" : "suppressed",
        failureReason: reason,
        leaseUntil: undefined,
        updatedAt: Date.now(),
      });
      return false;
    }
    // This commit is the unavoidable external-side-effect boundary. Cancellation /
    // revocation after it stops future attempts but cannot recall an in-flight call.
    await ctx.db.patch(r._id, {
      inFlightAt: Date.now(),
      updatedAt: Date.now(),
    });
    return true;
  },
});
export const finish = internalMutation({
  args: { requestId: id, claim: v.string(), outcome: sendOutcome },
  returns: v.null(),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId);
    if (!r || r.claim !== args.claim) return null;
    // Webhook evidence wins over later action completion; never downgrade it.
    if (["delivered", "suppressed", "accepted"].includes(r.status)) return null;
    const now = Date.now(),
      o = args.outcome;
    if (
      (o.status === "provider_accepted" || o.status === "unknown") &&
      !r.inFlightAt
    )
      return null;
    if (o.status === "provider_accepted") {
      if (!o.providerMessageId) return null;
      const other = await ctx.db
        .query("reviewRequests")
        .withIndex("by_provider_message", (q) =>
          q.eq("providerMessageId", o.providerMessageId),
        )
        .unique();
      if (other && other._id !== r._id) {
        await ctx.db.patch(r._id, {
          status: "unknown",
          failureReason: "provider_identity_conflict",
          updatedAt: now,
        });
        return null;
      }
      await ctx.db.patch(r._id, {
        status: "accepted",
        providerMessageId: o.providerMessageId,
        sentAt: now,
        leaseUntil: undefined,
        failureReason: undefined,
        updatedAt: now,
      });
      const events = await ctx.db
        .query("reviewInvitationEvents")
        .withIndex("by_message", (q) => q.eq("messageId", o.providerMessageId))
        .take(50);
      for (const e of events) await ctx.db.patch(e._id, { requestId: r._id });
      const denied = events.find((e) =>
          ["email.bounced", "email.complained", "email.suppressed"].includes(
            e.kind,
          ),
        ),
        delivered = events.find((e) => e.kind === "email.delivered");
      if (denied)
        await ctx.db.patch(r._id, {
          status: "suppressed",
          failureReason: denied.kind,
        });
      else if (delivered)
        await ctx.db.patch(r._id, {
          status: "delivered",
          deliveredAt: delivered.occurredAt,
        });
      else if (events.some((e) => e.kind === "email.failed"))
        await ctx.db.patch(r._id, {
          status: "failed",
          failureReason: "provider_failed",
        });
    } else {
      await ctx.db.patch(r._id, {
        status:
          o.status === "unknown"
            ? "unknown"
            : o.status === "skipped"
              ? "suppressed"
              : "failed",
        failureReason: o.category,
        leaseUntil: undefined,
        updatedAt: now,
      });
      if (
        (o.status === "unknown" ||
          (o.status === "failed" && o.category === "rate_limited")) &&
        (r.attempts ?? 0) < 4 &&
        now - (r.firstAttemptAt ?? 0) < WINDOW
      )
        await ctx.scheduler.runAfter(
          60000,
          internal.reviewInvitationActions.send,
          { requestId: r._id },
        );
    }
    return null;
  },
});
export const recover = internalMutation({
  args: { requestId: id },
  returns: v.null(),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId);
    if (r?.status === "claimed" && (r.leaseUntil ?? Infinity) <= Date.now()) {
      await ctx.db.patch(r._id, {
        status: "unknown",
        failureReason: "claim_expired",
        updatedAt: Date.now(),
      });
      await ctx.scheduler.runAfter(
        0,
        internal.reviewInvitationActions.send,
        args,
      );
    }
    return null;
  },
});

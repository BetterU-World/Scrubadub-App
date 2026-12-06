"use node";
import { v } from "convex/values";
import { Resend } from "resend";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { invitationSenderConfig } from "./lib/reviewInvitationSender";
import { deliverReviewInvitation } from "./lib/email";
const requiredEvents = [
  "email.sent",
  "email.delivered",
  "email.bounced",
  "email.complained",
  "email.suppressed",
  "email.failed",
  "contact.updated",
];
async function providerGet(path: string) {
  const r = await fetch("https://api.resend.com" + path, {
    headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY },
    signal: AbortSignal.timeout(15000),
  });
  return { status: r.status, data: await r.json() };
}
export async function verifyInvitationProvider(email: string) {
  const c = invitationSenderConfig();
  const domain = await providerGet(
    "/domains/" + encodeURIComponent(c.domainId),
  );
  if (
    domain.status !== 200 ||
    domain.data.name !== c.domain ||
    domain.data.status !== "verified" ||
    domain.data.capabilities?.sending !== "enabled" ||
    domain.data.open_tracking !== false ||
    domain.data.click_tracking !== false
  )
    throw Error("sender_not_verified");
  const hook = await providerGet(
    "/webhooks/" + encodeURIComponent(c.webhookId),
  );
  if (
    hook.status !== 200 ||
    hook.data.status !== "enabled" ||
    hook.data.endpoint !== c.http + "/review-invitations/events" ||
    hook.data.signing_secret !==
      process.env.SCRUB_REVIEW_RESEND_WEBHOOK_SECRET ||
    requiredEvents.some((e) => !hook.data.events?.includes(e))
  )
    throw Error("webhook_not_verified");
  const suppression = await providerGet(
    "/suppressions/" + encodeURIComponent(email),
  );
  if (suppression.status === 200) return false;
  if (
    suppression.status !== 404 ||
    suppression.data.name !== "not_found" ||
    suppression.data.message !== "Suppression not found"
  )
    throw Error("suppression_unavailable");
  const contact = await providerGet("/contacts/" + encodeURIComponent(email));
  if (contact.status === 200) {
    if (
      contact.data.email?.trim().toLowerCase() !== email ||
      typeof contact.data.unsubscribed !== "boolean"
    )
      throw Error("contact_permission_unavailable");
    if (contact.data.unsubscribed) return false;
  } else if (
    contact.status !== 404 ||
    contact.data.name !== "not_found" ||
    contact.data.message !== "Contact not found"
  )
    throw Error("contact_permission_unavailable");
  return true;
}
export const send = internalAction({
  args: { requestId: v.id("reviewRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const c = await ctx.runQuery(
      internal.reviewInvitationDelivery.context,
      args,
    );
    if (!c) return null;
    if (c.blocker) {
      await ctx.runMutation(internal.reviewInvitationDelivery.block, {
        ...args,
        reason: c.blocker,
      });
      return null;
    }
    try {
      if (!(await verifyInvitationProvider(c.email))) {
        await ctx.runMutation(internal.reviewInvitationDelivery.block, {
          ...args,
          reason: "provider_suppressed",
        });
        return null;
      }
    } catch {
      await ctx.runMutation(internal.reviewInvitationDelivery.block, {
        ...args,
        reason: "sender_or_suppression_setup_required",
      });
      return null;
    }
    const claim = await ctx.runMutation(
      internal.reviewInvitationDelivery.claim,
      args,
    );
    if (!claim) return null;
    // Re-check provider state after claim; final transaction rechecks local authority.
    try {
      if (!(await verifyInvitationProvider(c.email))) {
        await ctx.runMutation(internal.reviewInvitationDelivery.finish, {
          ...args,
          claim: claim.claim,
          outcome: { status: "skipped", category: "ineligible" },
        });
        return null;
      }
    } catch {
      await ctx.runMutation(internal.reviewInvitationDelivery.finish, {
        ...args,
        claim: claim.claim,
        outcome: { status: "failed", category: "pre_send_unavailable" },
      });
      return null;
    }
    if (
      !(await ctx.runMutation(internal.reviewInvitationDelivery.authorize, {
        ...args,
        claim: claim.claim,
      }))
    )
      return null;
    const outcome = await deliverReviewInvitation({
      payload: claim.payload,
      idempotencyKey: claim.key,
    });
    await ctx.runMutation(internal.reviewInvitationDelivery.finish, {
      ...args,
      claim: claim.claim,
      outcome,
    });
    return null;
  },
});
export const webhook = internalAction({
  args: {
    payload: v.string(),
    id: v.string(),
    timestamp: v.string(),
    signature: v.string(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    let event: any;
    try {
      const secret = process.env.SCRUB_REVIEW_RESEND_WEBHOOK_SECRET;
      if (!secret) return false;
      event = new Resend("re_webhook_verification_only").webhooks.verify({
        payload: args.payload,
        headers: {
          id: args.id,
          timestamp: args.timestamp,
          signature: args.signature,
        },
        webhookSecret: secret,
      });
    } catch {
      return false;
    }
    const type = event.type,
      data = event.data,
      occurredAt = Date.parse(event.created_at);
    if (!data || !Number.isFinite(occurredAt)) return false;
    let kind = type;
    let emails: string[] = [];
    if (type === "contact.updated" && data.unsubscribed === true) {
      kind = "contact.unsubscribed";
      if (typeof data.email === "string") emails = [data.email];
    } else if (
      [
        "email.sent",
        "email.delivered",
        "email.failed",
        "email.bounced",
        "email.complained",
        "email.suppressed",
      ].includes(type)
    ) {
      if (typeof data.email_id !== "string" || data.email_id.length > 128)
        return false;
      if (!Array.isArray(data.to) || data.to.length > 50) return false;
      emails = data.to.filter((x: unknown) => typeof x === "string");
    } else return true;
    if (!emails.length) return false;
    await ctx.runMutation(internal.reviewInvitationEvents.receive, {
      eventId: args.id,
      kind,
      messageId: typeof data.email_id === "string" ? data.email_id : undefined,
      emails,
      occurredAt,
    });
    return true;
  },
});

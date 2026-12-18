"use node";
import { requireAppUrl, assertInvoicePaymentsEnabled } from "./lib/environment";
import { generateSecureToken, hashToken } from "./lib/tokens";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { v, type Infer } from "convex/values";
import { requireClientSession, requireOwnerOrManagerCapability } from "./lib/sessions";
import { getStripeClientOrNull } from "./lib/stripe";
import { deliverInvoiceEmail } from "./lib/email";
import { invoiceEmailResponse } from "./lib/invoiceEmailDelivery";
import type { OperationalEmailOutcome } from "./lib/operationalEmailModel";
import { retrieveCompanyMerchantReadiness } from "./lib/companyStripeMerchant";
import { retrieveCheckoutSessionForAttempt, expireCheckoutSessionForAttempt } from "./lib/invoiceStripeContext";
import { invoiceCheckoutParameters } from "./lib/invoiceCheckoutConfig";


export const sendInvoice = action({
  args: { userId: v.id("users"), sessionToken: v.string(), invoiceId: v.id("invoices"),
    confirmedRecipient: v.optional(v.string()), confirmedRevision: v.optional(v.number()), requestKey: v.optional(v.string()), resend: v.optional(v.boolean()), previousAttemptId: v.optional(v.id("transactionalDocumentDeliveryAttempts")) },
  returns: invoiceEmailResponse,
  handler: async (ctx, args): Promise<Infer<typeof invoiceEmailResponse>> => {
    const secret = args.confirmedRecipient ? generateSecureToken() : undefined;
    const prepared = await ctx.runMutation(internal.invoiceDeliveryInternal.prepareEmail, {
      ...args, ...(secret ? { guestHash: hashToken(secret) } : {}),
    });
    if (!prepared.claimed) return prepared.response;
    const attemptId = prepared.response.attemptId;
    let outcome: OperationalEmailOutcome;
    let providerMayHaveStarted = false;
    try {
      const payload = await ctx.runMutation(internal.invoiceDeliveryInternal.authorizeDispatch,
        { attemptId, userId: args.userId, sessionToken: args.sessionToken });
      if (!payload) outcome = { status: "skipped", category: "ineligible" };
      else {
        const viewUrl = secret ? `${requireAppUrl()}/invoice.html#${secret}` : `${requireAppUrl()}/client/billing`;
        // Sender owns the preflight/provider boundary and never labels a network exception unsent.
        providerMayHaveStarted = true;
        outcome = await deliverInvoiceEmail({ ...payload, viewUrl });
      }
    } catch {
      outcome = providerMayHaveStarted ? { status: "unknown", category: "provider_uncertain" }
        : { status: "failed", category: "pre_send_unavailable" };
    }
    try { return await ctx.runMutation(internal.invoiceDeliveryInternal.finishEmail, { attemptId, outcome }); }
    catch {
      // No second provider call. The durable claim watchdog will mark unknown.
      return { attemptId, status: "unknown" as const, sentAt: null };
    }
  },
});

export const createInvoiceCheckout = action({
  args: { clientUserId: v.id("clientUsers"), sessionToken: v.string(), invoiceId: v.id("invoices") },
  handler: async (ctx, args): Promise<{ url: string | null }> => {
    const principal = await requireClientSession(ctx, args.sessionToken);
    assertInvoicePaymentsEnabled();
    if (principal.clientUserId !== args.clientUserId) throw new Error("Session principal does not match client");
    await ctx.runMutation(internal.rateLimitInternal.enforce, { key: `client:${principal.clientUserId}:invoice-checkout`, limit: 3, windowMs: 60_000 });
    return startCheckout(ctx, args.invoiceId, { clientUserId: principal.clientUserId });
  },
});

export const guestCheckout = internalAction({
  args: { proofHash: v.string() },
  handler: async (ctx, { proofHash }): Promise<{ url: string | null }> => {
    const invoiceId = await ctx.runQuery(internal.invoiceDeliveryInternal.guestTarget, { proofHash });
    await ctx.runMutation(internal.rateLimitInternal.enforce, { key: "guest-pay:" + invoiceId, limit: 3, windowMs: 60_000 });
    return startCheckout(ctx, invoiceId, { proofHash });
  },
});

async function startCheckout(ctx: ActionCtx, invoiceId: Id<"invoices">,
    auth: { clientUserId: Id<"clientUsers"> } | { proofHash: string }) {
    assertInvoicePaymentsEnabled();
    const data = await ctx.runQuery(internal.invoicePaymentInternal.inspect, { ...auth, invoiceId });
    const stripe = getStripeClientOrNull(); if (!stripe) throw new Error("Stripe is not configured");
    let readiness;
    try { readiness = await retrieveCompanyMerchantReadiness(data.connectedStripeAccountId); }
    catch { throw new Error("Online payments are temporarily unavailable. Please try again later."); }
    const account = readiness.account;
    await ctx.runMutation((internal as any).mutations.companyStripeConnect.syncCompanyStripeConnectStatus, { stripeConnectAccountId: data.connectedStripeAccountId, observedAt: Date.now(), ...readiness.snapshot });
    if (!readiness.ready) throw new Error("This company cannot accept online payments right now");
    const attemptId: any = await ctx.runMutation((internal as any).invoicePaymentInternal.reserve, { invoiceId: data.invoiceId, ...auth, connectedStripeAccountId: account.id });
    const attempt: any = await ctx.runQuery((internal as any).invoicePaymentInternal.getCreation, { attemptId });
    if (!attempt || attempt.chargeModel !== "direct" || attempt.invoiceId !== data.invoiceId || attempt.companyId !== data.companyId || attempt.amountCents !== data.amountCents || attempt.connectedStripeAccountId !== account.id) throw new Error("Payment attempt changed");
    const release = async (url: string) => {
      assertInvoicePaymentsEnabled();
      await ctx.runQuery(internal.invoicePaymentInternal.verifyRelease, { ...auth, attemptId });
      return { url };
    };
    if (attempt.stripeCheckoutSessionId) {
      const existing = await retrieveCheckoutSessionForAttempt(stripe, attempt, attempt.stripeCheckoutSessionId);
      if (existing.status === "open" && existing.url) return release(existing.url);
      if (existing.status === "complete") throw new Error("Payment is being confirmed. Please refresh Billing.");
      await ctx.runMutation((internal as any).invoicePaymentInternal.markUnavailable, { attemptId, status: "expired" });
      throw new Error("Previous Checkout expired. Please try again.");
    }
    const appUrl = requireAppUrl();
    let session;
    try {
      const checkout = invoiceCheckoutParameters({ ...attempt, _id: attemptId }, data.invoiceNumber, appUrl);
      session = await stripe.checkout.sessions.create(checkout.parameters, checkout.options);
    } catch (error: any) {
      // A network failure can occur after Stripe created the session. Keep the
      // reservation so retrying uses the same Stripe idempotency key.
      if (error?.type === "StripeInvalidRequestError") await ctx.runMutation((internal as any).invoicePaymentInternal.markUnavailable, { attemptId, status: "failed" });
      throw new Error("Checkout could not be started. Please try again.");
    }
    if (!session.url) throw new Error("Checkout session is unavailable");
    await ctx.runMutation((internal as any).invoicePaymentInternal.opened, { attemptId, sessionId: session.id, url: session.url });
    return release(session.url);
}

export const expireInvoiceCheckoutSessions = internalAction({
  args: { invoiceId: v.id("invoices"), attemptId: v.optional(v.id("invoicePaymentAttempts")), retry: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const attempts: any[] = await ctx.runQuery((internal as any).invoicePaymentInternal.getOpenForInvoice, { invoiceId: args.invoiceId });
    const stripe = getStripeClientOrNull();
    for (const attempt of attempts) {
      if (args.attemptId && attempt._id !== args.attemptId) continue;
      // Creation may still be in flight. Never manufacture evidence of Stripe expiration.
      let expired = false;
      if (attempt.stripeCheckoutSessionId && stripe) {
        try {
          expired = (await expireCheckoutSessionForAttempt(stripe, attempt, attempt.stripeCheckoutSessionId)).status === "expired";
        } catch {
          try {
            const session = await retrieveCheckoutSessionForAttempt(stripe, attempt, attempt.stripeCheckoutSessionId);
            if (session.status === "complete") continue;
            expired = session.status === "expired";
          } catch { /* Leave unresolved for retry and reconciliation. */ }
        }
      }
      if (!expired) {
        const retry = args.retry ?? 0;
        if (retry < 5) await ctx.scheduler.runAfter(5000 * 3 ** retry, internal.invoiceActions.expireInvoiceCheckoutSessions,
          { invoiceId: args.invoiceId, attemptId: attempt._id, retry: retry + 1 });
        continue;
      }
      await ctx.runMutation((internal as any).invoicePaymentInternal.markUnavailable, { attemptId: attempt._id, status: "expired" });
    }
  },
});

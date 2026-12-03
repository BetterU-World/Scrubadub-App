"use node";

// Node types for process.env in Convex "use node" runtime
declare const process: { env: Record<string, string | undefined> };

import { winnerAwardEnd, cancellationParameters } from "../lib/winnerBilling";
import { action, internalAction } from "../_generated/server";
import { subscriptionPeriodEndMs, invoiceSubscriptionId } from "../lib/stripeSubscriptionCompatibility";
import { subscriptionInvoiceEvidence } from "../lib/subscriptionInvoiceEvidence";
import { stripeExpectedLivemode } from "../lib/environment";
import type Stripe from "stripe";
import { internal } from "../_generated/api";
import { v } from "convex/values";

import { planToEnvVar, planToTier, type ScrubPlan } from "../lib/plans";
import { requireOwnerSession } from "../lib/sessions";
import { getStripeClientOrNull } from "../lib/stripe";
import { requireAppUrl } from "../lib/environment";
import { subscriptionDisclosure, SUBSCRIPTION_TERMS_VERSION } from "../lib/subscriptionDisclosure";

/**
 * Resolve the Stripe price ID for a given plan.
 * Falls back to STRIPE_PRICE_SCRUB_PRO for the legacy "cleaning_owner" tier arg.
 */
function getPriceIdForPlan(plan: ScrubPlan): string {
  const envVar = planToEnvVar(plan);
  const priceId = process.env[envVar];
  if (!priceId) {
    throw new Error(`${envVar} env var not set`);
  }
  return priceId;
}

function getStripe() {
  return getStripeClientOrNull();
}

export const createCheckoutSession = action({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    tier: v.union(v.literal("cleaning_owner"), v.literal("str_owner")),
    plan: v.optional(v.union(v.literal("solo"), v.literal("team"), v.literal("pro"))),
  },
  handler: async (ctx: any, args: any): Promise<any> => {
    const principal = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const data: any = await ctx.runQuery(
      internal.queries.billing.getCompanyForBilling,
      { userId: principal.userId }
    );
    if (!data) throw new Error("User or company not found");
    if (data.role !== "owner") throw new Error("Only owners can subscribe");

    const stripe: any = getStripe();

    // Create or retrieve Stripe customer
    let customerId: string | undefined = data.stripeCustomerId;

    if (!customerId) {
      const customer: any = await stripe.customers.create({
        email: data.email,
        metadata: { companyId: data.companyId, ownerUserId: principal.userId },
      });

      customerId = customer.id as string;

      // customerId is definitely set here
      await ctx.runMutation(internal.mutations.billing.setStripeCustomerId, {
        companyId: data.companyId,
        stripeCustomerId: customerId,
      });
    }

    const APP_URL = requireAppUrl();

    // Use new plan arg if provided, fallback to "pro" for legacy callers
    const selectedPlan: ScrubPlan = args.plan ?? "pro";
    const priceId = getPriceIdForPlan(selectedPlan);
    const internalTier = planToTier(selectedPlan);
    const disclosure = subscriptionDisclosure(await stripe.prices.retrieve(priceId), selectedPlan, APP_URL);
    const session: any = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      subscription_data: {
        trial_period_days: 14,
        metadata: {
          companyId: data.companyId,
          ownerUserId: principal.userId,
          tier: internalTier,
        },
      },
      allow_promotion_codes: true,
      ...disclosure,
      success_url: `${APP_URL}/billing/success`,
      cancel_url: `${APP_URL}/billing/cancel`,
      metadata: {
        subscriptionTermsVersion: SUBSCRIPTION_TERMS_VERSION,
        companyId: data.companyId,
        ownerUserId: principal.userId,
        tier: internalTier,
      },
    });

    return session.url ?? null;
  },
});

export const createBillingPortalSession = action({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx: any, args: any): Promise<any> => {
    const principal = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const data: any = await ctx.runQuery(
      internal.queries.billing.getCompanyForBilling,
      { userId: principal.userId }
    );
    if (!data) throw new Error("User or company not found");
    if (data.role !== "owner") throw new Error("Only owners can manage billing");
    if (!data.stripeCustomerId) throw new Error("No billing account found");

    const stripe: any = getStripe();
    const APP_URL = requireAppUrl();

    let configuration: string | undefined;
    if (data.stripeSubscriptionId) {
      const sub = await stripe.subscriptions.retrieve(data.stripeSubscriptionId, { expand: ["discounts.source.coupon"] });
      const award = winnerAwardEnd(sub, process.env.SCRUB_WINNER_PROMOTION_CODE_ID);
      if (award && award * 1000 > Date.now()) {
        configuration = process.env.STRIPE_WINNER_PORTAL_CONFIGURATION_ID;
        if (!configuration) throw new Error("Use Cancel automatic renewal below; winner billing portal configuration is not ready");
        const config = await stripe.billingPortal.configurations.retrieve(configuration);
        if (!config.active || config.features.subscription_cancel.enabled || config.features.subscription_update.enabled) {
          throw new Error("Winner portal must preserve awarded access; use Cancel automatic renewal below");
        }
      }
    }
    const session: any = await stripe.billingPortal.sessions.create({
      ...(configuration ? { configuration } : {}),
      customer: data.stripeCustomerId,
      return_url: APP_URL,
    });

    return session.url ?? null;
  },
});

/** One-step authenticated cancellation. A winner cancels at the entire award end, not this month's invoice end. */
export const cancelAutomaticRenewal = action({
  args: { userId: v.id("users"), sessionToken: v.string(), feedbackId: v.optional(v.id("subscriptionCancellationFeedback")) }, returns: v.null(),
  handler: async (ctx, args) => {
    const principal = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const data = await ctx.runQuery(internal.queries.billing.getCompanyForBilling, { userId: principal.userId });
    if (!data?.stripeSubscriptionId || !data.stripeCustomerId) throw new Error("No subscription found");
    const stripe = getStripe();
    const sub = await stripe.subscriptions.retrieve(data.stripeSubscriptionId, { expand: ["discounts.source.coupon"] });
    const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
    if (customerId !== data.stripeCustomerId) throw new Error("Subscription customer mismatch");
    const award = winnerAwardEnd(sub, process.env.SCRUB_WINNER_PROMOTION_CODE_ID);
    const feedback = args.feedbackId ? await ctx.runQuery(internal.subscriptionLifecycle.feedbackForAction, {
      id: args.feedbackId, companyId: data.companyId, subscriptionId: sub.id, ownerId: principal.userId,
    }) : null;
    // Setting the desired cancellation state is idempotent. A permanent request key would
    // incorrectly replay an old result if the owner resumed and canceled again within 24 hours.
    if ((award && sub.cancel_at !== award) || (!sub.cancel_at && !sub.cancel_at_period_end)) {
      await stripe.subscriptions.update(sub.id, { ...cancellationParameters(sub, award),
        ...(feedback ? { metadata: { scrub_cancellation_intent: feedback.intentId } } : {}),
      });
    } else if (feedback) {
      // Already scheduled: update only survey correlation, never the cancellation date.
      await stripe.subscriptions.update(sub.id, { metadata: { scrub_cancellation_intent: feedback.intentId } });
    }
    return null;
  },
});

const reconciliationEnabled = () => process.env.SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 === "true";

/** Bounded provider reads only. Never replay events or modify Stripe/notice/lifecycle state. */
export const reconcileCustomerSubscription = internalAction({
  args: { customerId: v.string(), attempt: v.optional(v.number()), trigger: v.optional(v.literal("webhook")) }, returns: v.null(),
  handler: async (ctx, args) => {
    // Protect replacement without stranding the existing reactivation flow in
    // shadow mode. Only the signed webhook's internal identity-review path opts in.
    if (!reconciliationEnabled() && args.trigger !== "webhook") return null;
    const context = await ctx.runQuery(internal.mutations.billing.subscriptionReconciliationContext, { customerId: args.customerId });
    if (!context) return null;
    try {
      const stripe = getStripe();
      const subscriptionPage = await stripe.subscriptions.list({ customer: args.customerId, status: "all", limit: 100 });
      const subscriptions = subscriptionPage.data.map(s => {
        if (s.livemode !== stripeExpectedLivemode()) throw new Error("Subscription mode mismatch");
        return { id: s.id, customerId: typeof s.customer === "string" ? s.customer : s.customer.id,
          status: s.status, priceId: s.items.data[0]?.price.id ?? "", currentPeriodEnd: subscriptionPeriodEndMs(s),
          cancelAtPeriodEnd: !!(s.cancel_at_period_end || s.cancel_at), cancelAt: s.cancel_at ? s.cancel_at * 1000 : undefined,
          endedAt: s.ended_at ? s.ended_at * 1000 : undefined, trialStart: s.trial_start ? s.trial_start * 1000 : undefined,
          trialEnd: s.trial_end ? s.trial_end * 1000 : undefined,
          companyMetadata: s.metadata.companyId,
        };
      });
      // One customer-wide bounded invoice enumeration includes previous subscriptions.
      // A truncated inventory cannot prove identity or recovery and fails closed.
      const invoices: Stripe.Invoice[] = [];
      let invoiceCursor: string | undefined;
      let complete = !subscriptionPage.has_more;
      for (let page = 0; page < 3; page++) {
        const result = await stripe.invoices.list({ customer: args.customerId, limit: 100, ...(invoiceCursor ? { starting_after: invoiceCursor } : {}) });
        invoices.push(...result.data);
        if (!result.has_more) break;
        invoiceCursor = result.data[result.data.length - 1]?.id;
        if (page === 2 || !invoiceCursor) complete = false;
      }
      const evidence = invoices.flatMap(i => {
        if (i.livemode !== stripeExpectedLivemode()) throw new Error("Invoice mode mismatch");
        const e = subscriptionInvoiceEvidence(i); return e ? [e] : [];
      });
      // Stripe retains Events for only 30 days. Missing first-attempt evidence never
      // manufactures a new grace window; a durable webhook record can fill that gap.
      let cursor: string | undefined;
      for (let page = 0; page < 3; page++) {
        const events = await stripe.events.list({ types: ["invoice.payment_failed"], limit: 100, ...(cursor ? { starting_after: cursor } : {}) });
        for (const event of events.data) {
          if (event.account || event.livemode !== stripeExpectedLivemode()) continue;
          const invoice = event.data.object as Stripe.Invoice;
          const customer = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
          if (customer !== args.customerId || !subscriptions.some(s => s.id === invoiceSubscriptionId(invoice))) continue;
          const e = subscriptionInvoiceEvidence(invoice, event); if (e) evidence.push(e);
        }
        if (!events.has_more) break;
        cursor = events.data[events.data.length - 1]?.id;
        if (!cursor) break;
      }
      const outcome = await ctx.runMutation(internal.mutations.billing.reconcileCanonicalSubscription, {
        customerId: args.customerId, expectedRevision: context.revision, startedAt: context.startedAt,
        subscriptions, invoices: evidence, complete,
      });
      if (outcome === "raced" && (args.attempt ?? 0) < 3) await ctx.scheduler.runAfter(5000,
        internal.actions.billing.reconcileCustomerSubscription, { ...args, attempt: (args.attempt ?? 0) + 1 });
    } catch (error) {
      // No raw provider messages or customer information in diagnostics.
      const attempt = args.attempt ?? 0;
      const retryAfter = Number((error as { headers?: Record<string, string> }).headers?.["retry-after"]);
      if (attempt < 3) await ctx.scheduler.runAfter(Math.max([60_000, 300_000, 900_000][attempt],
        Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 3_600_000) : 0),
      internal.actions.billing.reconcileCustomerSubscription, { ...args, attempt: attempt + 1 });
      console.warn("[subscription-reconciliation] Provider read deferred; bounded retry", { attempt });
    }
    return null;
  },
});

export const reconcileSubscriptions = internalAction({
  args: { cursor: v.optional(v.string()) }, returns: v.null(),
  handler: async (ctx, args) => {
    if (!reconciliationEnabled()) return null;
    const page = await ctx.runQuery(internal.subscriptionNotices.candidates, { cursor: args.cursor ?? null });
    let stagger = 0;
    for (const company of page.page) if (company.stripeCustomerId) await ctx.scheduler.runAfter(stagger++ * 2000,
      internal.actions.billing.reconcileCustomerSubscription, { customerId: company.stripeCustomerId });
    if (!page.isDone) await ctx.scheduler.runAfter(100_000, internal.actions.billing.reconcileSubscriptions, { cursor: page.continueCursor });
    return null;
  },
});

import { retainLiveReactivation, stageSubscriptionCommunications } from "../lib/subscriptionCommunications";
import { internalMutation, internalQuery } from "../_generated/server";
import { v } from "convex/values";
import { canonicalSubscription, invoiceEvidence } from "../lib/subscriptionReliabilityModel";
import { applyInvoiceEvidence, delinquencyPatch } from "../lib/subscriptionReliabilityState";
import { selectCanonicalSubscription } from "../lib/subscriptionIdentity";

/**
 * Maps Stripe price IDs → internal tier.
 *
 * New tiers (2026): scrub_solo, scrub_team, scrub_pro
 * Legacy tiers:     cleaning_owner / str_owner → treated as Pro (unlimited)
 *
 * Env vars:
 *   STRIPE_PRICE_SCRUB_SOLO       → scrub_solo
 *   STRIPE_PRICE_SCRUB_TEAM       → scrub_team
 *   STRIPE_PRICE_SCRUB_PRO        → scrub_pro
 *   STRIPE_PRICE_SCRUB_PRO_LEGACY → cleaning_owner (grandfathered)
 *   STRIPE_PRICE_CLEANING_OWNER   → cleaning_owner (old fallback)
 */
type CompanyTier = "cleaning_owner" | "str_owner" | "scrub_solo" | "scrub_team" | "scrub_pro";

function getPriceToTier(): Record<string, CompanyTier> {
  const solo = process.env.STRIPE_PRICE_SCRUB_SOLO;
  const team = process.env.STRIPE_PRICE_SCRUB_TEAM;
  const pro = process.env.STRIPE_PRICE_SCRUB_PRO;
  const proLegacy = process.env.STRIPE_PRICE_SCRUB_PRO_LEGACY;
  const legacyCleaning = process.env.STRIPE_PRICE_CLEANING_OWNER;
  return {
    // Legacy hardcoded IDs (kept for historical webhook events)
    price_1T1qhM9bHruUzqYi7qMlyhFq: "cleaning_owner",
    price_1T1qhu9bHruUZqYiR0lus6To: "cleaning_owner",
    // Legacy env-driven price IDs
    ...(legacyCleaning ? { [legacyCleaning]: "cleaning_owner" as const } : {}),
    ...(proLegacy ? { [proLegacy]: "cleaning_owner" as const } : {}),
    // New tier price IDs
    ...(solo ? { [solo]: "scrub_solo" as const } : {}),
    ...(team ? { [team]: "scrub_team" as const } : {}),
    ...(pro ? { [pro]: "scrub_pro" as const } : {}),
  };
}

const ACTIVE_STATUSES = ["active", "trialing"];

export const setStripeCustomerId = internalMutation({
  args: {
    companyId: v.id("companies"),
    stripeCustomerId: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.companyId, {
      stripeCustomerId: args.stripeCustomerId,
    });
  },
});

export const syncSubscription = internalMutation({
  args: {
    stripeCustomerId: v.string(),
    stripeSubscriptionId: v.string(),
    stripePriceId: v.string(),
    status: v.string(),
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.boolean(),
    subscriptionCancelAt: v.optional(v.number()),
    eventCreated: v.optional(v.number()),
    trialStart: v.optional(v.number()),
    trialEnd: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    communicationAt: v.optional(v.number()),
  },
  returns: v.union(v.null(), v.literal("identity_review")),
  handler: async (ctx, args) => {
    const company = await ctx.db
      .query("companies")
      .withIndex("by_stripeCustomerId", (q) =>
        q.eq("stripeCustomerId", args.stripeCustomerId)
      )
      .unique();

    if (!company) {
      console.error(
        `No company found for stripeCustomerId: ${args.stripeCustomerId}`
      );
      return null;
    }

    // Trial history is company-level and survives canonical subscription replacement.
    if (args.trialStart !== undefined && args.trialEnd !== undefined && args.trialEnd - args.trialStart === 14 * 86400000 && company.standardTrialUsedAt === undefined)
      await ctx.db.patch(company._id, { standardTrialUsedAt: args.trialStart, billingRevision: (company.billingRevision ?? 0) + 1 });

    if (
      args.eventCreated !== undefined &&
      company.stripeSubscriptionEventCreatedAt !== undefined &&
      args.eventCreated < company.stripeSubscriptionEventCreatedAt
    ) {
      return null;
    }
    if (args.eventCreated === undefined && company.stripeSubscriptionEventCreatedAt !== undefined) return null;

    // Historical subscriptions still reach the independent lifecycle observer.
    // Only a full authoritative customer reconciliation may replace this identity.
    if (company.stripeSubscriptionId && company.stripeSubscriptionId !== args.stripeSubscriptionId) {
      if (["active", "trialing"].includes(args.status)) await retainLiveReactivation(ctx, company, args.stripeSubscriptionId, args.communicationAt);
      return "identity_review" as const;
    }

    const sameSnapshot = company.stripeSubscriptionId === args.stripeSubscriptionId &&
      company.stripePriceId === args.stripePriceId && company.subscriptionStatus === args.status &&
      company.currentPeriodEnd === args.currentPeriodEnd && company.cancelAtPeriodEnd === args.cancelAtPeriodEnd &&
      company.subscriptionCancelAt === args.subscriptionCancelAt && company.subscriptionTrialEnd === args.trialEnd &&
      (args.status !== "canceled" || company.subscriptionRestrictionAt === args.endedAt);
    if (args.eventCreated !== undefined && args.eventCreated === company.stripeSubscriptionEventCreatedAt) {
      if (!sameSnapshot && company.subscriptionIdentityState !== "conflict") await ctx.db.patch(company._id, {
        subscriptionIdentityState: "conflict", billingRevision: (company.billingRevision ?? 0) + 1,
      });
      return sameSnapshot ? null : "identity_review" as const;
    }
    if (sameSnapshot && (args.eventCreated === undefined || args.eventCreated === company.stripeSubscriptionEventCreatedAt)) return null;

    const tier = getPriceToTier()[args.stripePriceId];
    const isActive = ACTIVE_STATUSES.includes(args.status);

    // Track when subscription first becomes inactive
    let subscriptionBecameInactiveAt = company.subscriptionBecameInactiveAt;
    if (isActive) {
      subscriptionBecameInactiveAt = undefined;
    } else if (subscriptionBecameInactiveAt === undefined) {
      subscriptionBecameInactiveAt = Date.now();
    }

    await ctx.db.patch(company._id, {
      stripeSubscriptionId: args.stripeSubscriptionId,
      stripePriceId: args.stripePriceId,
      subscriptionStatus: args.status,
      currentPeriodEnd: args.currentPeriodEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      subscriptionCancelAt: args.subscriptionCancelAt,
      subscriptionBecameInactiveAt,
      ...(args.eventCreated !== undefined
        ? { stripeSubscriptionEventCreatedAt: args.eventCreated }
        : {}),
      ...(tier ? { tier } : {}),
      billingRevision: (company.billingRevision ?? 0) + 1,
      subscriptionIdentityState: company.subscriptionIdentityState ?? "unresolved",
      subscriptionEntitlementEstablishedAt: company.subscriptionEntitlementEstablishedAt ?? args.trialStart ??
        (isActive && args.eventCreated !== undefined ? args.eventCreated * 1000 : undefined),
      subscriptionRestrictionAt: args.status === "canceled" ? args.endedAt : undefined,
      subscriptionTrialEnd: args.trialEnd,
    });
    await stageSubscriptionCommunications(ctx, company, (await ctx.db.get(company._id))!, args.communicationAt);
    return null;
  },
});

/** Both signed webhooks and read-only Stripe reconciliation use the same invoice ledger. */
export const recordSubscriptionInvoice = internalMutation({
  args: { evidence: invoiceEvidence, communicationAt: v.optional(v.number()) }, returns: v.null(),
  handler: async (ctx, { evidence, communicationAt }) => {
    const company = await ctx.db.query("companies").withIndex("by_stripeCustomerId", q => q.eq("stripeCustomerId", evidence.customerId)).unique();
    if (!company) return null; // Account setup/reconciliation recovers pre-provisioning evidence.
      if (evidence.establishesEntitlement && evidence.paidAt !== undefined)
        await retainLiveReactivation(ctx, company, evidence.subscriptionId, communicationAt);
    await applyInvoiceEvidence(ctx, company, evidence);
    if (company.stripeSubscriptionId === evidence.subscriptionId) {
      const patch = await delinquencyPatch(ctx, company, evidence.subscriptionId);
      await ctx.db.patch(company._id, { ...patch, billingRevision: (company.billingRevision ?? 0) + 1 });
    }
    await stageSubscriptionCommunications(ctx, company, (await ctx.db.get(company._id))!, communicationAt);
    return null;
  },
});

export const subscriptionReconciliationContext = internalQuery({
  args: { customerId: v.string() },
  returns: v.union(v.null(), v.object({ companyId: v.id("companies"), revision: v.number(), startedAt: v.number() })),
  handler: async (ctx, { customerId }) => {
    const company = await ctx.db.query("companies").withIndex("by_stripeCustomerId", q => q.eq("stripeCustomerId", customerId)).unique();
    return company ? { companyId: company._id, revision: company.billingRevision ?? 0, startedAt: Date.now() } : null;
  },
});

export const reconcileCanonicalSubscription = internalMutation({
  args: { customerId: v.string(), expectedRevision: v.number(), startedAt: v.number(),
    subscriptions: v.array(canonicalSubscription), invoices: v.array(invoiceEvidence), complete: v.boolean(), communicationAt: v.optional(v.number()) },
  returns: v.union(v.literal("applied"), v.literal("unchanged"), v.literal("raced"), v.literal("unresolved")),
  handler: async (ctx, args) => {
    const company = await ctx.db.query("companies").withIndex("by_stripeCustomerId", q => q.eq("stripeCustomerId", args.customerId)).unique();
    if (!company || (company.billingRevision ?? 0) !== args.expectedRevision) return "raced" as const;
    const selection = args.complete ? selectCanonicalSubscription(company.stripeSubscriptionId, args.customerId, company._id, args.subscriptions) : { state: "unresolved" as const };
    if (!("selected" in selection) || !selection.selected) {
      if (company.subscriptionIdentityState !== selection.state) await ctx.db.patch(company._id, {
        subscriptionIdentityState: selection.state, billingRevision: args.expectedRevision + 1,
      });
      return "unresolved" as const;
    }
    const s = selection.selected;
    const sameSubscription = company.stripeSubscriptionId === s.id;
    const paidBefore = args.invoices.filter(i => i.subscriptionId === s.id && i.establishesEntitlement && i.paidAt !== undefined).map(i => i.paidAt!);
    const entitlementDates = [...paidBefore, ...(s.trialStart === undefined ? [] : [s.trialStart]),
      ...(sameSubscription && company.subscriptionEntitlementEstablishedAt !== undefined ? [company.subscriptionEntitlementEstablishedAt] : [])];
    const establishedAt = entitlementDates.length ? Math.min(...entitlementDates) : undefined;
    const selectedCompany = { ...company, stripeSubscriptionId: s.id, subscriptionEntitlementEstablishedAt: establishedAt,
      subscriptionDelinquencyStartedAt: sameSubscription ? company.subscriptionDelinquencyStartedAt : undefined };
    for (const evidence of args.invoices) {
      if (evidence.customerId !== args.customerId) throw new Error("Reconciliation invoice customer mismatch");
      if (evidence.subscriptionId === s.id) await applyInvoiceEvidence(ctx, selectedCompany, evidence);
    }
    const delinquency = await delinquencyPatch(ctx, selectedCompany, s.id);
    const tier = getPriceToTier()[s.priceId];
    const patch = {
      stripeSubscriptionId: s.id, stripePriceId: s.priceId, subscriptionStatus: s.status,
      currentPeriodEnd: s.currentPeriodEnd, cancelAtPeriodEnd: s.cancelAtPeriodEnd, subscriptionCancelAt: s.cancelAt,
      subscriptionIdentityState: "verified" as const, subscriptionEntitlementEstablishedAt: establishedAt,
      subscriptionRestrictionAt: s.status === "canceled" ? s.endedAt : undefined,
      subscriptionTrialEnd: s.trialEnd,
      subscriptionBecameInactiveAt: ACTIVE_STATUSES.includes(s.status) ? undefined : company.subscriptionBecameInactiveAt ?? args.startedAt,
      ...delinquency, ...(tier ? { tier } : {}),
    };
    if (Object.entries(patch).every(([key, value]) => company[key as keyof typeof company] === value)) return "unchanged" as const;
    await ctx.db.patch(company._id, { ...patch, billingRevision: args.expectedRevision + 1,
      subscriptionVerifiedAt: args.startedAt,
      stripeSubscriptionEventCreatedAt: Math.max(company.stripeSubscriptionEventCreatedAt ?? 0, Math.floor(args.startedAt / 1000)),
    });
    await stageSubscriptionCommunications(ctx, company, (await ctx.db.get(company._id))!, args.communicationAt);
    // Historical observations omit communicationAt and never invoke customer/founder lifecycle producers.
    return "applied" as const;
  },
});

const WEBHOOK_PROCESSING_LEASE_MS = 5 * 60 * 1000;

export const beginStripeWebhookEvent = internalMutation({
  args: {
    stripeEventId: v.string(),
    eventType: v.string(),
    now: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("stripeWebhookEvents")
      .withIndex("by_stripeEventId", (q) => q.eq("stripeEventId", args.stripeEventId))
      .first();
    if (existing?.status === "completed") return "completed" as const;
    if (
      existing?.status === "processing" &&
      args.now - existing.updatedAt < WEBHOOK_PROCESSING_LEASE_MS
    ) {
      return "processing" as const;
    }
    if (existing) {
      await ctx.db.patch(existing._id, {
        eventType: args.eventType,
        status: "processing",
        attempts: existing.attempts + 1,
        updatedAt: args.now,
        completedAt: undefined,
      });
    } else {
      await ctx.db.insert("stripeWebhookEvents", {
        stripeEventId: args.stripeEventId,
        eventType: args.eventType,
        status: "processing",
        attempts: 1,
        createdAt: args.now,
        updatedAt: args.now,
      });
    }
    return "started" as const;
  },
});

export const completeStripeWebhookEvent = internalMutation({
  args: { stripeEventId: v.string(), now: v.number() },
  handler: async (ctx, args) => {
    const event = await ctx.db
      .query("stripeWebhookEvents")
      .withIndex("by_stripeEventId", (q) => q.eq("stripeEventId", args.stripeEventId))
      .first();
    if (!event) throw new Error("Stripe webhook event claim not found");
    await ctx.db.patch(event._id, {
      status: "completed",
      updatedAt: args.now,
      completedAt: args.now,
    });
  },
});

export const failStripeWebhookEvent = internalMutation({
  args: { stripeEventId: v.string(), now: v.number() },
  handler: async (ctx, args) => {
    const event = await ctx.db
      .query("stripeWebhookEvents")
      .withIndex("by_stripeEventId", (q) => q.eq("stripeEventId", args.stripeEventId))
      .first();
    if (event && event.status !== "completed") {
      await ctx.db.patch(event._id, { status: "failed", updatedAt: args.now });
    }
  },
});

/**
 * Record affiliate attribution when a referred user subscribes.
 * Called from Stripe webhook on subscription created events.
 * Idempotent: skips if attribution for this subscription already exists.
 */
export const recordAttribution = internalMutation({
  args: {
    stripeCustomerId: v.string(),
    stripeSubscriptionId: v.string(),
    attributionType: v.optional(
      v.union(v.literal("subscription_created"), v.literal("invoice_paid"))
    ),
    stripeInvoiceId: v.optional(v.string()),
    amountCents: v.optional(v.number()),
    currency: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // 1. Find the company by stripeCustomerId
    const company = await ctx.db
      .query("companies")
      .withIndex("by_stripeCustomerId", (q) =>
        q.eq("stripeCustomerId", args.stripeCustomerId)
      )
      .first();

    if (!company) {
      console.warn("[attribution:mutation] EXIT — no company found for stripeCustomerId:", args.stripeCustomerId);
      return;
    }

    // 2. Find the owner user of the company
    const owner = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", company._id))
      .filter((q) => q.eq(q.field("role"), "owner"))
      .first();

    if (!owner) {
      console.warn("[attribution:mutation] EXIT — no owner found for company:", company._id);
      return;
    }

    // 3. Check if user was referred
    if (!owner.referredByUserId) {
      return;
    }

    // 4. Idempotent dedup
    if (args.attributionType === "invoice_paid" && args.stripeInvoiceId) {
      // Dedup by invoice ID for invoice_paid events
      const existingInvoice = await ctx.db
        .query("affiliateAttributions")
        .withIndex("by_stripeInvoiceId", (q) =>
          q.eq("stripeInvoiceId", args.stripeInvoiceId)
        )
        .first();
      if (existingInvoice) {
        return;
      }
    } else {
      // Dedup by subscription ID for subscription_created events
      const existingSub = await ctx.db
        .query("affiliateAttributions")
        .withIndex("by_stripeSubscriptionId", (q) =>
          q.eq("stripeSubscriptionId", args.stripeSubscriptionId)
        )
        .first();
      if (existingSub) {
        return;
      }
    }

    // 5. Create the attribution record
    await ctx.db.insert("affiliateAttributions", {
      purchaserUserId: owner._id,
      referrerUserId: owner.referredByUserId,
      stripeCustomerId: args.stripeCustomerId,
      stripeSubscriptionId: args.stripeSubscriptionId,
      attributionType: args.attributionType,
      stripeInvoiceId: args.stripeInvoiceId,
      amountCents: args.amountCents,
      currency: args.currency,
      createdAt: Date.now(),
    });
  },
});

/** Only signature-verified platform Checkout events may record acceptance. */
export const recordCheckoutConsent = internalMutation({
  args: {
    checkoutAttemptId: v.optional(v.string()),
    stripeCheckoutSessionId: v.string(), stripeCustomerId: v.string(), stripeSubscriptionId: v.string(),
    termsVersion: v.string(), disclosure: v.string(), consentText: v.string(), stripeEventId: v.string(), completedEventAt: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("subscriptionCheckoutConsents")
      .withIndex("by_session", q => q.eq("stripeCheckoutSessionId", args.stripeCheckoutSessionId)).unique();
    if (!existing) {
      const { checkoutAttemptId, ...evidence } = args;
      const id = checkoutAttemptId ? ctx.db.normalizeId("subscriptionCheckoutAttempts", checkoutAttemptId) : null;
      const attempt = id ? await ctx.db.get(id) : null;
      if (attempt?.legalReferences && (attempt.customerId !== args.stripeCustomerId || attempt.termsVersion !== args.termsVersion ||
          attempt.disclosure !== args.disclosure || attempt.consentText !== args.consentText ||
          attempt.sessionId && attempt.sessionId !== args.stripeCheckoutSessionId)) throw new Error("Frozen legal consent mismatch");
      await ctx.db.insert("subscriptionCheckoutConsents", { ...evidence,
        ...(attempt?.legalReferences ? { legalReferences: attempt.legalReferences } : {}), recordedAt: Date.now() });
    }
    return null;
  },
});

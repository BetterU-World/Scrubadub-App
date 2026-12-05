"use node";
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { ConvexError, v, type Infer } from "convex/values";
import { action, type ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id, Doc } from "../_generated/dataModel";
import { requireOwnerSession } from "../lib/sessions";
import { getStripeClientOrNull } from "../lib/stripe";
import { requireAppUrl, stripeExpectedLivemode } from "../lib/environment";
import { planToEnvVar, planToTier, type ScrubPlan } from "../lib/plans";
import { subscriptionDisclosure } from "../lib/subscriptionDisclosure";
import { checkoutLegalContext, checkoutFingerprint } from "../../shared/legal/checkout";
import { approvedLegalRelease } from "../../shared/legal/release";
import { subscriptionPeriodEndMs } from "../lib/stripeSubscriptionCompatibility";
import { subscriptionInvoiceEvidence } from "../lib/subscriptionInvoiceEvidence";
import { selectCanonicalSubscription } from "../lib/subscriptionIdentity";
import { allowedPlan, checkoutPlan, IDEMPOTENCY_RETRY_MS, recoveryKind, recoveryView } from "../lib/subscriptionRecoveryModel";
import { winnerAwardEnd } from "../lib/winnerBilling";

const R = internal.subscriptionRecovery;
type Attempt = Doc<"subscriptionCheckoutAttempts">;
type View = Infer<typeof recoveryView>;
function stop(message: string): never { throw new ConvexError({ code: "BILLING_REVIEW", message }); }
function providerFailure(error: unknown): never {
  if (error instanceof ConvexError) throw error;
  throw new ConvexError({ code: "BILLING_RETRY", message: "Billing could not be verified. Please retry or contact support." });
}
const customerId = (value: string | { id: string } | null) => typeof value === "string" ? value : value?.id;
function mode(value: { livemode: boolean }) { if (value.livemode !== stripeExpectedLivemode()) stop("Billing verification is required"); }
async function rate(ctx: ActionCtx, ownerId: Id<"users">) {
  await ctx.runMutation(internal.rateLimitInternal.enforce, { key: `subscription-recovery:${ownerId}`, limit: 12, windowMs: 60_000 });
}

/** Only provider GETs. Missing/truncated history never establishes an unused trial. */
async function facts(ctx: ActionCtx, ownerId: Id<"users">, stripe: Stripe) {
  const context = await ctx.runQuery(R.context, { ownerId, checkedAt: Date.now() });
  const subscriptions: Stripe.Subscription[] = [], invoices: Stripe.Invoice[] = [];
  let complete = true;
  let foreignOpen = false;
  if (context.customerId) {
    const customer = await stripe.customers.retrieve(context.customerId);
    if (customer.deleted || customer.metadata.companyId && customer.metadata.companyId !== context.companyId) stop("Billing identity requires support review");
    mode(customer);
    const page = await stripe.subscriptions.list({ customer: context.customerId, status: "all", limit: 100 });
    subscriptions.push(...page.data); complete = !page.has_more;
    const checkouts = await stripe.checkout.sessions.list({ customer: context.customerId, limit: 100 });
    if (checkouts.has_more) complete = false;
    foreignOpen = checkouts.data.some(session => session.status === "open" && session.mode === "subscription" && (!context.attempt || session.metadata?.scrubCheckoutAttempt !== context.attempt._id));
    let cursor: string | undefined;
    for (let i = 0; i < 3; i++) {
      const page = await stripe.invoices.list({ customer: context.customerId, limit: 100, ...(cursor ? { starting_after: cursor } : {}) });
      invoices.push(...page.data);
      if (!page.has_more) break;
      cursor = page.data[page.data.length - 1]?.id;
      if (i === 2 || !cursor) complete = false;
    }
    for (const s of subscriptions) { mode(s); if (customerId(s.customer) !== context.customerId || s.metadata.companyId && s.metadata.companyId !== context.companyId) stop("Billing identity requires support review"); }
    for (const i of invoices) { mode(i); if (customerId(i.customer) !== context.customerId) stop("Billing identity requires support review"); }
  }
  const normalized = subscriptions.map(s => ({ id: s.id, customerId: customerId(s.customer)!, status: s.status, priceId: s.items.data[0]?.price.id ?? "",
    currentPeriodEnd: subscriptionPeriodEndMs(s), cancelAtPeriodEnd: !!(s.cancel_at || s.cancel_at_period_end),
    cancelAt: s.cancel_at ? s.cancel_at * 1000 : undefined, endedAt: s.ended_at ? s.ended_at * 1000 : undefined,
    trialStart: s.trial_start ? s.trial_start * 1000 : undefined, trialEnd: s.trial_end ? s.trial_end * 1000 : undefined, companyMetadata: s.metadata.companyId }));
  const selected = selectCanonicalSubscription(context.subscriptionId, context.customerId ?? "", context.companyId, normalized);
  const candidates = subscriptions.filter(s => !["canceled", "incomplete_expired"].includes(s.status));
  const completedSubscriptionId = context.attempt?.status === "completed" ? context.attempt.subscriptionId : undefined;
  const conflict = foreignOpen || !complete || candidates.length > 1 || !!context.subscriptionId && !subscriptions.some(s => s.id === context.subscriptionId) ||
    context.attempt?.status === "completed" && (!completedSubscriptionId || !subscriptions.some(s => s.id === completedSubscriptionId));
  const outstanding = invoices.some(i => i.amount_remaining > 0 && ["open", "draft", "uncollectible"].includes(i.status ?? ""));
  const canPurchase = !context.complimentary && !conflict && candidates.length === 0 && !outstanding &&
    (!!context.customerId || context.unusedAt !== undefined && !context.subscriptionId);
  const paid = invoices.filter(i => i.status === "paid" && i.amount_paid > 0 && i.status_transitions.paid_at).map(i => i.status_transitions.paid_at! * 1000);
  const trials = subscriptions.flatMap(s => s.trial_start ? [s.trial_start * 1000] : []);
  const trial = context.usedAt !== undefined || trials.length ? "consumed" as const : context.paidAt !== undefined || paid.length ? "prior_paid" as const :
    context.unusedAt !== undefined && complete && subscriptions.every(s => ["incomplete", "incomplete_expired"].includes(s.status) && !s.trial_start)
      ? "unused" as const : "unknown" as const;
  return { context, subscriptions, invoices, normalized, selected, conflict, complete, outstanding, canPurchase, trial,
    trialStart: trials.length ? Math.min(...trials) : undefined, paidAt: paid.length ? Math.min(...paid) : undefined };
}

function verifySession(session: Stripe.Checkout.Session, attempt: Attempt) {
  mode(session);
  if (session.mode !== "subscription" || customerId(session.customer) !== attempt.customerId || session.metadata?.scrubCheckoutAttempt !== attempt._id ||
    session.metadata.scrubCheckoutFingerprint !== attempt.fingerprint || session.metadata.subscriptionTermsVersion !== attempt.termsVersion ||
    session.custom_text?.submit?.message !== attempt.disclosure || session.custom_text?.terms_of_service_acceptance?.message !== attempt.consentText ||
    attempt.sessionId && session.id !== attempt.sessionId) stop("Checkout could not be matched to this account");
}

async function findSession(stripe: Stripe, attempt: Attempt) {
  if (attempt.sessionId) return stripe.checkout.sessions.retrieve(attempt.sessionId);
  if (!attempt.customerId || attempt.requestStartedAt === undefined) return null;
  const page = await stripe.checkout.sessions.list({ customer: attempt.customerId, limit: 100 });
  const matches = page.data.filter(s => s.metadata?.scrubCheckoutAttempt === attempt._id);
  if (page.has_more || matches.length > 1) stop("Pending Checkout requires verification before another purchase");
  return matches[0] ?? null;
}

async function observeSession(ctx: ActionCtx, stripe: Stripe, attempt: Attempt, session: Stripe.Checkout.Session) {
  verifySession(session, attempt);
  if (!session.status) stop("Checkout status is unavailable");
  let trialStart: number | undefined, subscriptionId: string | undefined;
  if (session.status === "complete") {
    if (session.consent?.terms_of_service !== "accepted") stop("Subscription consent requires verification");
    subscriptionId = customerId(session.subscription);
    if (!subscriptionId) stop("Subscription is still being verified");
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    mode(sub);
    if (customerId(sub.customer) !== attempt.customerId || sub.metadata.scrubCheckoutAttempt !== attempt._id || sub.items.data[0]?.price.id !== attempt.priceId)
      stop("Subscription identity requires support review");
    trialStart = sub.trial_start ? sub.trial_start * 1000 : undefined;
    // Repair the existing consent record only from an actual platform Event.
    // A verified Session is retained on the attempt even if Event history is late.
    const page = await stripe.events.list({ types: ["checkout.session.completed"], limit: 100 });
    for (const event of page.data) {
      if (event.account || event.livemode !== stripeExpectedLivemode()) continue;
      const accepted = event.data.object as Stripe.Checkout.Session;
      if (accepted.id !== session.id || accepted.consent?.terms_of_service !== "accepted") continue;
      verifySession(accepted, attempt);
      await ctx.runMutation(internal.mutations.billing.recordCheckoutConsent, {
        checkoutAttemptId: attempt._id,
        stripeCheckoutSessionId: session.id, stripeCustomerId: attempt.customerId!, stripeSubscriptionId: subscriptionId,
        termsVersion: attempt.termsVersion, disclosure: attempt.disclosure!, consentText: attempt.consentText!,
        stripeEventId: event.id, completedEventAt: event.created * 1000,
      });
      break;
    }
  }
  await ctx.runMutation(R.sessionObserved, { attemptId: attempt._id, sessionId: session.id, customerId: attempt.customerId!, fingerprint: attempt.fingerprint,
    status: session.status, url: session.url ?? undefined, expiresAt: session.expires_at * 1000, subscriptionId, trialStart });
}

async function reconcile(ctx: ActionCtx, ownerId: Id<"users">, data: Awaited<ReturnType<typeof facts>>) {
  if (!data.context.customerId) return;
  const outcome = await ctx.runMutation(internal.mutations.billing.reconcileCanonicalSubscription, {
    communicationAt: Date.now(), customerId: data.context.customerId, expectedRevision: data.context.revision, startedAt: data.context.startedAt,
    subscriptions: data.normalized, invoices: data.invoices.flatMap(i => { const e = subscriptionInvoiceEvidence(i); return e ? [e] : []; }), complete: data.complete,
  });
  if (outcome === "raced") stop("Billing changed during verification. Please retry");
  await ctx.runMutation(R.recordHistory, { ownerId, customerId: data.context.customerId, trialStart: data.trialStart, paidAt: data.paidAt });
}

async function plans(stripe: Stripe, cleaners: number) {
  return Promise.all((["solo", "team", "pro"] as const).map(async plan => {
    const id = process.env[planToEnvVar(plan)];
    if (!id) stop("Billing plans are temporarily unavailable");
    const price = await stripe.prices.retrieve(id);
    subscriptionDisclosure(price, plan, requireAppUrl(), 0);
    return { plan, amount: price.unit_amount!, currency: price.currency, allowed: allowedPlan(plan, cleaners) };
  }));
}

export const getBillingRecovery = action({
  args: { userId: v.id("users"), sessionToken: v.string(), sessionId: v.optional(v.string()) }, returns: recoveryView,
  handler: async (ctx, args): Promise<View> => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await rate(ctx, owner.userId);
    try {
      const original = await ctx.runQuery(R.context, { ownerId: owner.userId, checkedAt: Date.now() });
      if (original.complimentary) return { kind: "complimentary", companyName: original.companyName, trial: "unknown", trialDays: 0,
        graceExpiresAt: null, endsAt: null, restored: true, restricted: false, canManage: !!original.customerId, canResume: false, canCheckout: false, canCloseCheckout: false, pendingPlan: null, plans: [] };
      const stripe = getStripeClientOrNull();
      let attempt = original.attempt;
      if (args.sessionId) {
        const session = await stripe.checkout.sessions.retrieve(args.sessionId);
        attempt = await ctx.runQuery(R.attemptForSession, { ownerId: owner.userId, candidate: session.metadata?.scrubCheckoutAttempt ?? "invalid" });
        if (!attempt) stop("Checkout could not be matched to this account");
        await observeSession(ctx, stripe, attempt, session);
      } else if (attempt && attempt.ownerId === owner.userId && !["expired", "completed"].includes(attempt.status)) {
        const session = await findSession(stripe, attempt);
        if (session) await observeSession(ctx, stripe, attempt, session);
      }
      const data = await facts(ctx, owner.userId, stripe);
      await reconcile(ctx, owner.userId, data);
      const context = await ctx.runQuery(R.context, { ownerId: owner.userId, checkedAt: Date.now() });
      const pending = context.attempt && !["completed", "expired"].includes(context.attempt.status) ? context.attempt : null;
      const current = data.subscriptions.find(s => s.id === context.subscriptionId) ?? data.subscriptions.find(s => !["canceled", "incomplete_expired"].includes(s.status));
      const scheduled = !!(current?.cancel_at || current?.cancel_at_period_end);
      const kind = recoveryKind({ complimentary: false, conflict: data.conflict || !!pending && pending.ownerId !== owner.userId,
        status: current?.status, scheduled, canPurchase: data.canPurchase, pending: !!pending });
      return { kind, companyName: context.companyName, trial: data.trial, trialDays: pending?.trialDays ?? (data.trial === "unused" ? 14 : 0),
        graceExpiresAt: context.graceExpiresAt, endsAt: current?.cancel_at ? current.cancel_at * 1000 : current?.cancel_at_period_end ? subscriptionPeriodEndMs(current) ?? null : null,
        restored: context.restored && !data.conflict, restricted: context.state === "restricted", canManage: !!context.customerId && !data.conflict,
        canResume: !data.conflict && scheduled && ["active", "trialing"].includes(current?.status ?? ""), canCheckout: data.canPurchase && !pending,
        canCloseCheckout: !!pending && pending.ownerId === owner.userId, pendingPlan: pending?.ownerId === owner.userId && !data.conflict && !data.outstanding &&
          (pending.trialDays !== 14 || data.trial === "unused") && ["pending", "incomplete"].includes(kind) ? pending.plan : null,
        plans: data.canPurchase ? await plans(stripe, context.cleaners) : [] };
    } catch (error) { return providerFailure(error); }
  },
});

/** Existing authenticated API delegates here; no public path creates subscription objects. */
export async function createSubscriptionCheckout(ctx: ActionCtx, ownerId: Id<"users">, plan: ScrubPlan): Promise<string | null> {
  await rate(ctx, ownerId);
  const stripe = getStripeClientOrNull();
  let held: { attempt: Attempt; token: string } | undefined;
  try {
    const initial = await ctx.runQuery(R.context, { ownerId, checkedAt: Date.now() });
    let completedProof: { verifiedCompletedAttemptId: Id<"subscriptionCheckoutAttempts">; verifiedRevision: number } | undefined;
    if (initial.attempt?.status === "completed") {
      const verified = await facts(ctx, ownerId, stripe);
      const previous = verified.subscriptions.find(s => s.id === initial.attempt!.subscriptionId);
      if (!verified.canPurchase || !previous || !["canceled", "incomplete_expired"].includes(previous.status))
        stop("Verify or recover the completed subscription before another purchase");
      completedProof = { verifiedCompletedAttemptId: initial.attempt._id, verifiedRevision: verified.context.revision };
    }
    if (!allowedPlan(plan, initial.cleaners)) stop("Choose a plan that supports your existing active cleaners");
    if (!initial.customerId && (initial.unusedAt === undefined || initial.subscriptionId || initial.usedAt !== undefined || initial.paidAt !== undefined))
      stop("Existing billing identity requires support verification");
    const priceId = process.env[planToEnvVar(plan)]; if (!priceId) stop("Billing plans are temporarily unavailable");
    const price = await stripe.prices.retrieve(priceId);
    subscriptionDisclosure(price, plan, requireAppUrl(), 0);
    const legal = checkoutLegalContext(approvedLegalRelease, process.env.SCRUB_ENABLE_LEGAL_PUBLICATION === "true");
    const fingerprint = await checkoutFingerprint(JSON.stringify({ plan, priceId, amount: price.unit_amount, currency: price.currency, interval: "month", terms: legal.termsVersion, promotions: "stripe" }), legal.references);
    const token = randomUUID();
    const reservation = await ctx.runMutation(R.reserve, { ownerId, plan, priceId, fingerprint, termsVersion: legal.termsVersion, token,
      ...(legal.references ? { legalReferences: legal.references } : {}), ...completedProof });
    if (!reservation.claimed) stop("Checkout is already being prepared. Please wait and retry");
    let attempt = reservation.attempt; held = { attempt, token };
    if (!attempt.customerId) {
      if (attempt.customerRequestStartedAt === undefined) {
        // A pre-V2 public Checkout can have a customer but no SCRUB company yet.
        // A match is an ambiguity signal, never authority to adopt that customer.
        const possible = await stripe.customers.list({ email: attempt.ownerEmail, limit: 1 });
        if (possible.data.length) stop("Existing billing preparation requires support verification");
      }
      const startedAt = await ctx.runMutation(R.startCustomer, { attemptId: attempt._id, token });
      if (Date.now() - startedAt >= IDEMPOTENCY_RETRY_MS) stop("Previous billing preparation requires support verification");
      const customer = await stripe.customers.create({ email: attempt.ownerEmail, metadata: { companyId: attempt.companyId, ownerUserId: attempt.ownerId, scrubCheckoutAttempt: attempt._id } },
        { idempotencyKey: `scrub-subscription-customer:${attempt._id}` });
      await ctx.runMutation(R.bindCustomer, { attemptId: attempt._id, token, customerId: customer.id });
      attempt = { ...attempt, customerId: customer.id };
    }
    const existing = await findSession(stripe, attempt);
    if (existing) {
      await observeSession(ctx, stripe, attempt, existing);
      if (existing.status === "open" && existing.url) {
        const data = await facts(ctx, ownerId, stripe);
        const current = data.subscriptions.filter(s => !["canceled", "incomplete_expired"].includes(s.status));
        const ownSubscriptionId = customerId(existing.subscription);
        const unrelatedDebt = data.invoices.some(i => i.amount_remaining > 0 && ["open", "draft", "uncollectible"].includes(i.status ?? "") &&
          (!ownSubscriptionId || subscriptionInvoiceEvidence(i)?.subscriptionId !== ownSubscriptionId));
        if (data.conflict || unrelatedDebt || attempt.trialDays === 14 && data.trial !== "unused" ||
          current.some(s => s.status !== "incomplete" || s.id !== ownSubscriptionId))
          stop("Resolve your existing subscription before continuing Checkout");
        return existing.url;
      }
      stop(existing.status === "complete" ? "Checkout completed. Verify your subscription before continuing" : "Checkout expired. Verify billing and try again");
    }
    if (attempt.requestStartedAt !== undefined && Date.now() - attempt.requestStartedAt >= IDEMPOTENCY_RETRY_MS)
      stop("Previous Checkout outcome is uncertain. Contact support before another purchase");
    const data = await facts(ctx, ownerId, stripe);
    if (!data.canPurchase) stop("Resolve or verify your existing subscription before starting another Checkout");
    if (attempt.trialDays === 14 && data.trial !== "unused") stop("Trial eligibility changed. Close and verify the previous Checkout before another purchase");
    if (!allowedPlan(plan, data.context.cleaners)) stop("Choose a plan that supports your existing active cleaners");
    const trialDays = attempt.trialDays ?? (data.trial === "unused" ? 14 : 0);
    const disclosure = subscriptionDisclosure(price, plan, requireAppUrl(), trialDays, attempt.legalReferences);
    attempt = await ctx.runMutation(R.prepare, { attemptId: attempt._id, token, expectedRevision: data.context.revision, trial: data.trial,
      disclosure: disclosure.custom_text.submit.message, consentText: disclosure.custom_text.terms_of_service_acceptance.message });
    const metadata = { companyId: attempt.companyId, ownerUserId: attempt.ownerId, tier: planToTier(plan),
      scrubCheckoutAttempt: attempt._id, scrubCheckoutFingerprint: fingerprint, subscriptionTermsVersion: attempt.termsVersion };
    const session = await stripe.checkout.sessions.create({ customer: attempt.customerId, mode: "subscription", line_items: [{ price: attempt.priceId, quantity: 1 }],
      subscription_data: { ...(attempt.trialDays === 14 ? { trial_period_days: 14 } : {}), metadata },
      allow_promotion_codes: true, ...disclosure, metadata, expires_at: Math.floor(attempt.providerExpiresAt! / 1000),
      success_url: `${requireAppUrl()}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${requireAppUrl()}/billing/cancel`,
    }, { idempotencyKey: `scrub-subscription-checkout:${attempt._id}` });
    await observeSession(ctx, stripe, attempt, session);
    return session.status === "open" ? session.url : null;
  } catch (error) { return providerFailure(error); }
  finally { if (held) await ctx.runMutation(R.release, { attemptId: held.attempt._id, token: held.token }); }
}

export const closePendingCheckout = action({
  args: { userId: v.id("users"), sessionToken: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId); await rate(ctx, owner.userId);
    try {
      const attempt = await ctx.runQuery(R.attemptForSession, { ownerId: owner.userId });
      if (!attempt || ["completed", "expired"].includes(attempt.status)) return null;
      if (attempt.leaseUntil > Date.now()) stop("Checkout is being prepared. Please wait before closing it");
      if (await ctx.runMutation(R.closeUnstarted, { ownerId: owner.userId })) return null;
      const stripe = getStripeClientOrNull(); const session = await findSession(stripe, attempt);
      if (!session) stop("Checkout outcome must be verified before it can be closed");
      verifySession(session, attempt);
      const latest = session.status === "open" ? await stripe.checkout.sessions.expire(session.id, {}, { idempotencyKey: `scrub-subscription-close:${attempt._id}` }) : session;
      await observeSession(ctx, stripe, attempt, latest); return null;
    } catch (error) { return providerFailure(error); }
  },
});

export const resumeAutomaticRenewal = action({
  args: { userId: v.id("users"), sessionToken: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId); await rate(ctx, owner.userId);
    try {
      const stripe = getStripeClientOrNull(), data = await facts(ctx, owner.userId, stripe);
      if (data.conflict || data.subscriptions.filter(s => !["canceled", "incomplete_expired"].includes(s.status)).length !== 1) stop("Verify billing before resuming renewal");
      const sub = await stripe.subscriptions.retrieve(data.subscriptions.find(s => !["canceled", "incomplete_expired"].includes(s.status))!.id, { expand: ["discounts.source.coupon"] });
      mode(sub);
      if (!["active", "trialing"].includes(sub.status) || customerId(sub.customer) !== data.context.customerId) stop("This subscription cannot resume renewal");
      winnerAwardEnd(sub, process.env.SCRUB_WINNER_PROMOTION_CODE_ID); // Preserve existing award validation; change no trial/discount dates.
      if (sub.cancel_at || sub.cancel_at_period_end) {
        // Stripe rejects both cancellation parameters in one update, even when clearing them.
        const cancellation = sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: "" as const };
        await stripe.subscriptions.update(sub.id, { ...cancellation, proration_behavior: "none" });
      }
      return null;
    } catch (error) { return providerFailure(error); }
  },
});

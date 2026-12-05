import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import Stripe from "stripe";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { subscriptionEligibility, PAYMENT_FAILURE_GRACE_MS as GRACE, nextEligibilityEvaluation } from "../subscriptionEligibility";
import { companySubscriptionAllowsWrites, requireActiveSubscription } from "../subscriptionGating";
import { subscriptionInvoiceEvidence } from "../subscriptionInvoiceEvidence";
import { hashTokenForLookup } from "../tokenHash";
import * as billing from "../../mutations/billing";

const provider = vi.hoisted(() => ({ subscriptions: vi.fn(), invoices: vi.fn(), events: vi.fn() }));
vi.mock("../stripe", () => ({ getStripeClientOrNull: () => ({ subscriptions: { list: provider.subscriptions }, invoices: { list: provider.invoices }, events: { list: provider.events } }) }));
const modules = import.meta.glob("../../**/*.ts");
const T = Date.parse("2026-12-03T12:00:00Z"), DAY = 86400000;
let clock = T;
const B = internal.mutations.billing;
beforeEach(() => {
  vi.useFakeTimers();
  clock = T; vi.spyOn(Date, "now").mockImplementation(() => clock);
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1", "false");
  vi.stubEnv("SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT", "");
  vi.stubEnv("SCRUB_FOUNDER_STRIPE_LAUNCH_AT", "");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_NOTICES", "false");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_synthetic");
  vi.stubEnv("STRIPE_WEBHOOK_ACCOUNT_SECRET", "whsec_synthetic");
  vi.stubEnv("STRIPE_WEBHOOK_CONNECT_SECRET", "");
  vi.stubEnv("APP_URL", "https://synthetic.test");
  vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false");
  provider.subscriptions.mockReset(); provider.invoices.mockReset().mockResolvedValue({ data: [], has_more: false });
  provider.events.mockReset().mockResolvedValue({ data: [], has_more: false });
});
afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs(); });

async function setup() {
  const t = convexTest(schema, modules);
  const companyId = await t.run(ctx => ctx.db.insert("companies", {
    name: "Synthetic billing", timezone: "UTC", stripeCustomerId: "cus_one", stripeSubscriptionId: "sub_one",
    stripePriceId: "price_one", subscriptionStatus: "active", subscriptionIdentityState: "verified",
    subscriptionEntitlementEstablishedAt: T - 10 * DAY, currentPeriodEnd: T + 30 * DAY,
    stripeSubscriptionEventCreatedAt: T / 1000 - 10, cancelAtPeriodEnd: false,
  }));
  const userId = await t.run(async ctx => {
    const id = await ctx.db.insert("users", { companyId, role: "owner", status: "active", name: "Synthetic owner", email: "owner@synthetic.test", passwordHash: "unused" });
    await ctx.db.insert("authSessions", { principalType: "staff", userId: id, version: 1, tokenHash: await hashTokenForLookup("synthetic_token"), createdAt: T, lastUsedAt: T, expiresAt: T + 90 * DAY, idleExpiresAt: T + 90 * DAY });
    return id;
  });
  const company = () => t.run(ctx => ctx.db.get(companyId));
  const eligibility = async () => (await t.query(api.queries.billing.getCompanySubscription, { companyId, sessionToken: "synthetic_token" }))!.eligibility!;
  const failure = (invoiceId = "in_one", failedAt = T, firstAttempt = true) => t.mutation(B.recordSubscriptionInvoice, { evidence: {
    customerId: "cus_one", subscriptionId: "sub_one", invoiceId, failedAt, firstAttempt, failureEventId: `evt_${invoiceId}_${failedAt}`,
  } });
  const paid = (invoiceId = "in_one", paidAt = clock) => t.mutation(B.recordSubscriptionInvoice, { evidence: {
    customerId: "cus_one", subscriptionId: "sub_one", invoiceId, paidAt, establishesEntitlement: true,
  } });
  const snapshot = (id = "sub_one", status = "active") => ({ id, customerId: "cus_one", status, priceId: "price_one", currentPeriodEnd: T + 30 * DAY, cancelAtPeriodEnd: false });
  const reconcile = async (subscriptions = [snapshot()], invoices: any[] = [], extra = {}) => {
    const context = await t.query(B.subscriptionReconciliationContext, { customerId: "cus_one" });
    return t.mutation(B.reconcileCanonicalSubscription, { customerId: "cus_one", expectedRevision: context!.revision, startedAt: context!.startedAt, subscriptions, invoices, complete: true, ...extra });
  };
  return { t, companyId, userId, company, eligibility, failure, paid, snapshot, reconcile };
}

describe("canonical eligibility", () => {
  it.each(["active", "trialing"])("allows a verified %s entitlement", status => {
    expect(subscriptionEligibility({ subscriptionStatus: status, subscriptionIdentityState: "verified", subscriptionTrialEnd: T + DAY }, false, T)).toMatchObject({ state: "full", allowsOperations: true, source: "stripe" });
  });
  it("preserves Stripe-backed promotion access and scheduled cancellation until the explicit award end", () => {
    const facts = { subscriptionStatus: "trialing", subscriptionIdentityState: "verified" as const,
      subscriptionTrialEnd: T + 180 * DAY, currentPeriodEnd: T + DAY, cancelAtPeriodEnd: true, subscriptionCancelAt: T + 180 * DAY };
    expect(subscriptionEligibility(facts, false, T + 2 * DAY).state).toBe("full");
    expect(subscriptionEligibility(facts, false, T + 180 * DAY)).toMatchObject({ state: "restricted", restrictionAt: T + 180 * DAY });
  });
  it.each(["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"])("never invents terminal/initial %s grace", status => {
    expect(subscriptionEligibility({ subscriptionStatus: status, subscriptionIdentityState: "verified", subscriptionDelinquencyStartedAt: T }, false, T).allowsOperations).toBe(false);
  });
  it("requires evidence for missing status, unknown identity and elapsed trials", () => {
    expect(subscriptionEligibility({}, false, T).state).toBe("unresolved");
    expect(subscriptionEligibility({ subscriptionStatus: "active" }, false, T).state).toBe("unresolved");
    expect(subscriptionEligibility({ subscriptionStatus: "trialing", subscriptionIdentityState: "verified", subscriptionTrialEnd: T }, false, T).state).toBe("unresolved");
  });
  it("keeps unclassified legacy accounts in shadow compatibility without labeling them complimentary", async () => {
    const s = await setup(); await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: undefined, subscriptionIdentityState: undefined }));
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    expect(await s.eligibility()).toMatchObject({ state: "unresolved", source: "none", enforced: false, effectiveAllowsOperations: true });
    await expect(s.t.run(ctx => requireActiveSubscription(ctx, s.companyId))).resolves.toBeNull();
  });
  it("uses the same explicit complimentary exemption for both backend checks and presentation", async () => {
    const s = await setup(); await s.t.run(async ctx => {
      await ctx.db.patch(s.companyId, { subscriptionStatus: "canceled" });
      await ctx.db.insert("complimentarySubscriptions", { companyId: s.companyId, active: true, revision: 0, updatedAt: T });
    });
    expect(await s.eligibility()).toMatchObject({ state: "full", source: "complimentary", workspaceAccessAllowed: true });
    await expect(s.t.run(ctx => requireActiveSubscription(ctx, s.companyId))).resolves.toBeNull();
    await expect(s.t.query(internal.authInternal.checkSubscription, { companyId: s.companyId })).resolves.toBeNull();
  });
  it("preserves the inactive billing-route compatibility boundary until activation", async () => {
    const s = await setup(); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "canceled", subscriptionBecameInactiveAt: T }));
    expect(await s.eligibility()).toMatchObject({ workspaceAccessAllowed: true, effectiveAllowsOperations: false });
  });
});

describe("verified delinquency episodes", () => {
  it("ignores the future Stripe billing period and enforces one millisecond around 72 hours", async () => {
    const s = await setup(); await s.failure();
    for (const [offset, allowed] of [[GRACE - 1, true], [GRACE, false], [GRACE + 1, false]] as const) {
      clock = T + offset;
      const e = await s.eligibility();
      expect(e.effectiveAllowsOperations).toBe(allowed); expect(e.workspaceAccessAllowed).toBe(allowed);
      expect(await s.t.run(async ctx => companySubscriptionAllowsWrites(ctx, (await ctx.db.get(s.companyId))!))).toBe(allowed);
      if (allowed) await expect(s.t.query(internal.authInternal.checkSubscription, { companyId: s.companyId })).resolves.toBeNull();
      else await expect(s.t.query(internal.authInternal.checkSubscription, { companyId: s.companyId })).rejects.toThrow("inactive");
    }
    expect((await s.eligibility()).restrictionAt).toBe(T + GRACE);
  });
  it("allows a verified trial conversion failure without a previous paid invoice", async () => {
    const s = await setup(); await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "past_due", subscriptionEntitlementEstablishedAt: T - 14 * DAY }));
    await s.failure(); expect(await s.eligibility()).toMatchObject({ state: "grace", delinquencyStartedAt: T });
  });
  it("does not reset on retries or duplicates and moves the deadline earlier for delayed first-failure evidence", async () => {
    const s = await setup(); await s.failure(); await s.failure(); await s.failure("in_one", T + DAY, false);
    expect((await s.eligibility()).graceExpiresAt).toBe(T + GRACE);
    await s.failure("in_one", T - DAY, true);
    expect((await s.eligibility()).graceExpiresAt).toBe(T - DAY + GRACE);
  });
  it("keeps the episode start through multiple unpaid invoices and partial/unrelated payment", async () => {
    const s = await setup(); await s.failure("in_a"); await s.failure("in_b", T + DAY);
    await s.paid("in_unrelated", T + DAY); await s.paid("in_a", T + DAY);
    expect(await s.eligibility()).toMatchObject({ state: "grace", delinquencyStartedAt: T });
    await s.paid("in_b", T + 2 * DAY);
    expect(await s.eligibility()).toMatchObject({ state: "full", delinquencyStartedAt: null });
  });
  it("starts a genuine later episode and never reopens a recovered invoice", async () => {
    const s = await setup(); await s.failure(); clock += DAY; await s.paid();
    await s.failure(); expect((await s.eligibility()).state).toBe("full");
    await s.failure("in_new", T + DAY); expect((await s.eligibility()).graceExpiresAt).toBe(T + DAY + GRACE);
  });
  it("never creates grace from a retry timestamp or missing history", async () => {
    const s = await setup(); await s.failure("in_one", T, false);
    expect(await s.eligibility()).toMatchObject({ state: "unresolved", graceExpiresAt: null });
    await s.failure("in_one", T - DAY, true);
    expect((await s.eligibility()).graceExpiresAt).toBe(T - DAY + GRACE);
  });
  it("does not grant grace to initial Checkout without established entitlement", async () => {
    const s = await setup(); await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "incomplete", subscriptionEntitlementEstablishedAt: undefined }));
    await s.failure(); expect(await s.eligibility()).toMatchObject({ state: "restricted", effectiveAllowsOperations: false });
  });
  it("keeps conflicting paid-before-failure evidence unresolved without granting another grace", async () => {
    const s = await setup(); await s.paid("in_conflict", T); await s.failure("in_conflict", T + DAY);
    expect(await s.eligibility()).toMatchObject({ state: "unresolved", effectiveAllowsOperations: false });
    await s.paid("in_conflict", T + 2 * DAY);
    expect((await s.eligibility()).state).toBe("unresolved");
  });
  it("does not let old-subscription failure affect a replacement", async () => {
    const s = await setup(); await s.t.mutation(B.recordSubscriptionInvoice, { evidence: { customerId: "cus_one", subscriptionId: "sub_old", invoiceId: "in_old", failedAt: T, firstAttempt: true } });
    expect((await s.eligibility()).state).toBe("full");
  });
  it("rejects cross-customer invoice reassignment transactionally", async () => {
    const s = await setup(); await s.failure();
    await s.t.run(ctx => ctx.db.insert("companies", { name: "Other", timezone: "UTC", stripeCustomerId: "cus_other" }));
    await expect(s.t.mutation(B.recordSubscriptionInvoice, { evidence: { customerId: "cus_other", subscriptionId: "sub_other", invoiceId: "in_one", paidAt: T } })).rejects.toThrow("identity conflict");
  });
});

describe("identity, ordering and reconciliation", () => {
  it("ignores older and unrelated-subscription events; equal-time conflict preserves raw state", async () => {
    const s = await setup(); const input = { stripeCustomerId: "cus_one", stripeSubscriptionId: "sub_one", stripePriceId: "price_one", status: "canceled", cancelAtPeriodEnd: false, eventCreated: T / 1000 - 20 };
    await s.t.mutation(B.syncSubscription, input); expect((await s.company())?.subscriptionStatus).toBe("active");
    await s.t.mutation(B.syncSubscription, { ...input, stripeSubscriptionId: "sub_old", eventCreated: T / 1000 + 100 });
    expect((await s.company())?.stripeSubscriptionId).toBe("sub_one");
    await s.t.mutation(B.syncSubscription, { ...input, eventCreated: T / 1000 - 10 });
    expect(await s.company()).toMatchObject({ subscriptionStatus: "active", subscriptionIdentityState: "conflict" });
    expect((await s.eligibility()).state).toBe("unresolved");
  });
  it("does not use newest-created ordering to select simultaneous subscriptions", async () => {
    const s = await setup(); expect(await s.reconcile([s.snapshot(), s.snapshot("sub_new")])).toBe("unresolved");
    expect(await s.company()).toMatchObject({ stripeSubscriptionId: "sub_one", subscriptionIdentityState: "conflict" });
  });
  it("validates replacement against the complete customer inventory and preserves retained records", async () => {
    const s = await setup(); await s.failure();
    expect(await s.reconcile([s.snapshot("sub_one", "canceled"), s.snapshot("sub_new", "trialing")])).toBe("applied");
    expect(await s.company()).toMatchObject({ stripeSubscriptionId: "sub_new", subscriptionStatus: "trialing" });
    expect((await s.company())?.subscriptionDelinquencyStartedAt).toBeUndefined();
    await s.t.mutation(B.syncSubscription, { stripeCustomerId: "cus_one", stripeSubscriptionId: "sub_one", stripePriceId: "price_one", status: "canceled", cancelAtPeriodEnd: false, eventCreated: T / 1000 + 100 });
    expect((await s.company())?.stripeSubscriptionId).toBe("sub_new");
    expect((await s.t.run(ctx => ctx.db.get(s.userId)))?.companyId).toBe(s.companyId);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionPaymentEvidence").collect())).toHaveLength(1);
  });
  it("fails closed on truncated enumeration, customer mismatch and missing current subscription", async () => {
    const s = await setup();
    expect(await s.reconcile([s.snapshot()], [], { complete: false })).toBe("unresolved");
    expect(await s.reconcile([{ ...s.snapshot(), customerId: "cus_wrong" }])).toBe("unresolved");
    expect(await s.reconcile([s.snapshot("sub_new")])).toBe("unresolved");
    expect((await s.company())?.stripeSubscriptionId).toBe("sub_one");
  });
  it("repairs drift, preserves established grace and makes repeated reconciliation a no-op", async () => {
    const s = await setup(); await s.failure();
    expect(await s.reconcile([s.snapshot("sub_one", "past_due")])).toBe("applied");
    expect((await s.eligibility()).graceExpiresAt).toBe(T + GRACE);
    const before = await s.company(); expect(await s.reconcile([s.snapshot("sub_one", "past_due")])).toBe("unchanged");
    expect(await s.company()).toEqual(before);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionLifecycleEvents").collect())).toHaveLength(0);
    expect(await s.t.run(ctx => ctx.db.query("founderNotifications").collect())).toHaveLength(0);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionNotices").collect())).toHaveLength(0);
  });
  it("recovers first-failure evidence and paid tombstones in the same historical transaction", async () => {
    const s = await setup(); const evidence = { invoiceId: "in_historical", customerId: "cus_one", subscriptionId: "sub_one", failedAt: T - DAY, firstAttempt: true };
    await s.reconcile([s.snapshot("sub_one", "past_due")], [evidence]);
    expect((await s.eligibility()).graceExpiresAt).toBe(T - DAY + GRACE);
    await s.reconcile([s.snapshot()], [{ ...evidence, paidAt: T, establishesEntitlement: true }]);
    expect((await s.eligibility()).state).toBe("full");
  });
  it("rejects an authoritative read that raced with a newer webhook or invoice", async () => {
    const s = await setup(); const context = await s.t.query(B.subscriptionReconciliationContext, { customerId: "cus_one" });
    await s.failure();
    expect(await s.t.mutation(B.reconcileCanonicalSubscription, { customerId: "cus_one", expectedRevision: context!.revision, startedAt: T, subscriptions: [s.snapshot()], invoices: [], complete: true })).toBe("raced");
    expect((await s.eligibility()).graceExpiresAt).toBe(T + GRACE);
  });
  it("keeps public setup from overwriting existing canonical state or replacing a subscription", async () => {
    const s = await setup(); const before = await s.company();
    const args = { stripeCheckoutSessionId: "cs_synthetic", stripeCustomerId: "cus_one", stripeSubscriptionId: "sub_one", stripePriceId: "price_stale",
      subscriptionStatus: "trialing", email: "owner@synthetic.test", passwordHash: "unused", name: "Synthetic owner", companyName: "Synthetic billing", timezone: "UTC" };
    await s.t.mutation(internal.authInternal.provisionPublicCheckout, args);
    expect(await s.company()).toEqual(before);
    // Use a separate fixture so the provisioning idempotency shortcut cannot hide replacement.
    const other = await setup();
    await expect(other.t.mutation(internal.authInternal.provisionPublicCheckout, { ...args, stripeSubscriptionId: "sub_replacement" })).rejects.toThrow("identity changed");
    expect((await other.company())?.stripeSubscriptionId).toBe("sub_one");
  });
});

function invoice(attempt_count = 1) {
  return { id: "in_wire", object: "invoice", customer: "cus_one", status: "open", amount_due: 6499, amount_remaining: 6499,
    amount_paid: 0, collection_method: "charge_automatically", attempt_count, status_transitions: { paid_at: null },
    parent: { type: "subscription_details", subscription_details: { subscription: "sub_one" } } };
}
async function deliver(t: ReturnType<typeof convexTest>, id = "evt_wire", object: unknown = invoice(), type = "invoice.payment_failed") {
  const payload = JSON.stringify({ id, type, object: "event", api_version: "2026-01-28.clover", livemode: false, created: T / 1000, data: { object } });
  return t.fetch("/stripe/webhook", { method: "POST", headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_synthetic" }) }, body: payload });
}
describe("signed webhook evidence and interrupted processing", () => {
  it("normalizes Clover parent linkage without confusing invoice creation with failure", () => {
    expect(subscriptionInvoiceEvidence(invoice() as unknown as Stripe.Invoice)).toMatchObject({ invoiceId: "in_wire", failedAt: undefined });
    expect(subscriptionInvoiceEvidence(invoice() as unknown as Stripe.Invoice, { type: "invoice.payment_failed", created: T / 1000, id: "evt_wire" })).toMatchObject({ failedAt: T, firstAttempt: true, failureEventId: "evt_wire" });
    expect(subscriptionInvoiceEvidence({ ...invoice(), parent: { type: "quote_details" } } as unknown as Stripe.Invoice)).toBeNull();
  });
  it("records a signed failure once and recovers only that invoice on signed payment", async () => {
    const s = await setup(); expect((await deliver(s.t)).status).toBe(200); expect((await deliver(s.t)).status).toBe(200);
    expect((await s.eligibility()).graceExpiresAt).toBe(T + GRACE);
    const paid = { ...invoice(), status: "paid", amount_paid: 6499, amount_remaining: 0, status_transitions: { paid_at: T / 1000 + 10 } };
    expect((await deliver(s.t, "evt_paid", paid, "invoice.paid")).status).toBe(200);
    expect((await s.eligibility()).state).toBe("full");
    expect((await deliver(s.t, "evt_stale_failure")).status).toBe(200);
    expect((await s.eligibility()).state).toBe("full");
  });
  it("does not acknowledge an unfinished claim; stale lease retry completes idempotently", async () => {
    const s = await setup(); await s.t.mutation(B.beginStripeWebhookEvent, { stripeEventId: "evt_wire", eventType: "invoice.payment_failed", now: T });
    expect((await deliver(s.t)).status).toBe(503);
    clock = T + 5 * 60000;
    expect((await deliver(s.t)).status).toBe(200);
    expect(await s.t.run(ctx => ctx.db.query("stripeWebhookEvents").collect())).toMatchObject([{ status: "completed", attempts: 2 }]);
  });
  it("returns failure and safely retries the existing ledger when processing throws", async () => {
    const s = await setup(); const handler = billing.recordSubscriptionInvoice as unknown as { _handler: (...args: any[]) => Promise<unknown> };
    const fault = vi.spyOn(handler, "_handler").mockRejectedValueOnce(new Error("synthetic storage fault"));
    expect((await deliver(s.t)).status).toBe(500); fault.mockRestore();
    expect((await deliver(s.t)).status).toBe(200);
    expect((await s.eligibility()).graceExpiresAt).toBe(T + GRACE);
  });
});

describe("bounded provider reconciliation", () => {
  const stripeSub = { id: "sub_one", customer: "cus_one", status: "active", livemode: false, metadata: {}, cancel_at_period_end: false,
    items: { data: [{ current_period_end: (T + DAY) / 1000, price: { id: "price_one" } }] } };
  it("is inert until explicitly enabled", async () => {
    const s = await setup(); await s.t.action(internal.actions.billing.reconcileCustomerSubscription, { customerId: "cus_one" });
    expect(provider.subscriptions).not.toHaveBeenCalled();
  });
  it("validates a webhook-requested replacement even with the bulk reconciliation gate off", async () => {
    const s = await setup();
    provider.subscriptions.mockResolvedValue({ data: [{ ...stripeSub, status: "canceled" }, { ...stripeSub, id: "sub_returning", trial_start: T / 1000, trial_end: (T + 14 * DAY) / 1000, status: "trialing" }], has_more: false });
    await s.t.action(internal.actions.billing.reconcileCustomerSubscription, { customerId: "cus_one", trigger: "webhook" });
    expect(await s.company()).toMatchObject({ stripeSubscriptionId: "sub_returning", subscriptionStatus: "trialing" });
    expect((await s.eligibility()).state).toBe("full");
  });
  it("reads current Stripe facts and repairs drift without sending any notifications", async () => {
    const s = await setup(); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1", "true");
    provider.subscriptions.mockResolvedValue({ data: [{ ...stripeSub, status: "past_due", trial_start: (T - 14 * DAY) / 1000 }], has_more: false });
    provider.invoices.mockResolvedValue({ data: [{ ...invoice(), livemode: false }], has_more: false });
    provider.events.mockResolvedValue({ data: [{ type: "invoice.payment_failed", created: T / 1000, id: "evt_provider", livemode: false, data: { object: invoice() } }], has_more: false });
    await s.t.action(internal.actions.billing.reconcileCustomerSubscription, { customerId: "cus_one" });
    expect(await s.eligibility()).toMatchObject({ rawStatus: "past_due", state: "grace", graceExpiresAt: T + GRACE });
    expect(await s.t.run(ctx => ctx.db.query("founderNotifications").collect())).toHaveLength(0);
  });
  it("does not invent historical first failure from an open invoice with multiple attempts", async () => {
    const s = await setup(); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1", "true");
    provider.subscriptions.mockResolvedValue({ data: [{ ...stripeSub, status: "past_due" }], has_more: false });
    provider.invoices.mockResolvedValue({ data: [{ ...invoice(4), livemode: false }], has_more: false });
    await s.t.action(internal.actions.billing.reconcileCustomerSubscription, { customerId: "cus_one" });
    expect(await s.eligibility()).toMatchObject({ state: "unresolved", graceExpiresAt: null });
  });
  it("bounds rate-limit retries and does not mutate the canonical snapshot on provider failure", async () => {
    const s = await setup(); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1", "true");
    provider.subscriptions.mockRejectedValue({ statusCode: 429, headers: { "retry-after": "60" } });
    const before = await s.company();
    await s.t.action(internal.actions.billing.reconcileCustomerSubscription, { customerId: "cus_one", attempt: 3 });
    expect(await s.company()).toEqual(before); expect(provider.subscriptions).toHaveBeenCalledTimes(1);
  });
  it("does not overwrite a webhook committed while a Stripe retrieval was in flight", async () => {
    const s = await setup(); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1", "true");
    let release!: (value: unknown) => void, reached!: () => void;
    const waiting = new Promise<void>(resolve => { reached = resolve; });
    provider.subscriptions.mockImplementation(() => { reached(); return new Promise(resolve => { release = resolve; }); });
    const run = s.t.action(internal.actions.billing.reconcileCustomerSubscription, { customerId: "cus_one" });
    await waiting;
    await s.t.mutation(B.syncSubscription, { stripeCustomerId: "cus_one", stripeSubscriptionId: "sub_one", stripePriceId: "price_one", status: "canceled", cancelAtPeriodEnd: false, eventCreated: T / 1000 + 1, endedAt: T });
    release({ data: [stripeSub], has_more: false }); await run;
    expect((await s.company())?.subscriptionStatus).toBe("canceled");
  });
  it("returns a server deadline for frontend refresh without accepting client time", () => {
    const facts = { subscriptionStatus: "past_due", subscriptionIdentityState: "verified" as const, subscriptionDelinquencyStartedAt: T };
    const e = subscriptionEligibility(facts, false, T);
    expect(nextEligibilityEvaluation(e, T, facts)).toBe(T + GRACE);
    expect(subscriptionEligibility(facts, false, T + GRACE).allowsOperations).toBe(false);
  });
});

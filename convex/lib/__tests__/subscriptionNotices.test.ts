import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import type Stripe from "stripe";
import schema from "../../schema";
import { internal } from "../../_generated/api";
import { api } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { addMonths, DAY, noticePlans, noticeText, type BillingSnapshot } from "../subscriptionPolicy";
import { cancellationParameters, extendedWinnerTrial, winnerAwardEnd } from "../winnerBilling";
import { stripeBillingSnapshot } from "../subscriptionSnapshot";

const mocks = vi.hoisted(() => ({ retrieve: vi.fn(), update: vi.fn(), coupon: vi.fn(), customer: vi.fn(), send: vi.fn() }));
vi.mock("../stripe", () => ({ getStripeClientOrNull: () => ({ subscriptions: { retrieve: mocks.retrieve, update: mocks.update }, coupons: { retrieve: mocks.coupon }, customers: { retrieve: mocks.customer } }) }));
vi.mock("../email", () => ({ deliverSubscriptionNotice: mocks.send }));
const modules = import.meta.glob("../../**/*.ts");
const start = Date.parse("2026-01-15T12:00:00Z");
const trialEnd = start + 14 * DAY;
const initial: BillingSnapshot = { subscriptionId: "sub_notice", customerId: "cus_notice", status: "trialing", renewing: true,
  createdAt: start, plan: "Team", amount: 6499, currency: "usd", interval: "month", intervalCount: 1, anchor: trialEnd, trialEnd, discounts: [] };
const subFixture = (snapshot = initial) => ({ id: snapshot.subscriptionId, customer: snapshot.customerId, livemode: false,
  status: snapshot.status, created: snapshot.createdAt / 1000, trial_start: snapshot.createdAt / 1000, trial_end: snapshot.trialEnd! / 1000,
  billing_cycle_anchor: snapshot.anchor / 1000, cancel_at: snapshot.renewing ? null : snapshot.trialEnd! / 1000,
  cancel_at_period_end: !snapshot.renewing, collection_method: "charge_automatically", metadata: {}, discounts: [],
  items: { data: [{ quantity: 1, discounts: [], price: { id: "price_team", nickname: snapshot.plan, unit_amount: snapshot.amount,
    currency: "usd", product: "prod_team", billing_scheme: "per_unit", recurring: { interval: "month", interval_count: 1 } } }] } } as unknown as Stripe.Subscription);
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(trialEnd - 7 * DAY);
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_NOTICES", "true"); vi.stubEnv("SCRUB_SUBSCRIPTION_EMAIL_OWNER", "scrub");
  vi.stubEnv("APP_URL", "https://example.test"); vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_synthetic");
  vi.stubEnv("SCRUB_WINNER_PROMOTION_CODE_ID", "");
  mocks.retrieve.mockReset().mockResolvedValue(subFixture()); mocks.customer.mockReset().mockResolvedValue({ id: "cus_notice", email: "private@example.test" });
  mocks.send.mockReset().mockResolvedValue({ status: "provider_accepted", providerMessageId: "message_accepted" });
  mocks.update.mockReset().mockResolvedValue({});
  mocks.coupon.mockReset();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function setup(snapshot = initial, confirmation = false) {
  const t = convexTest(schema, modules);
  await t.run(ctx => ctx.db.insert("companies", { name: "Notices", timezone: "America/New_York", stripeCustomerId: snapshot.customerId, stripeSubscriptionId: snapshot.subscriptionId }));
  await t.mutation(internal.subscriptionNotices.reconcile, { snapshot, confirmation });
  const rows = await t.run(ctx => ctx.db.query("subscriptionNotices").collect());
  return { t, rows };
}

describe("billing notice policy", () => {
  it("schedules standard trials at seven days and annual-boundary notices at thirty days", () => {
    const plans = noticePlans(initial, start);
    expect(plans.find(p => p.kind === "trial")).toMatchObject({ targetAt: trialEnd, dueAt: trialEnd - 7 * DAY, expiresAt: trialEnd - 3 * DAY });
    const annual = plans.find(p => p.kind === "annual")!;
    expect(annual.dueAt).toBe(annual.targetAt - 30 * DAY);
    expect(annual.targetAt).toBe(addMonths(trialEnd, 11));
    expect(addMonths(annual.targetAt, 1)).toBeGreaterThan(addMonths(start, 12));
  });
  it("uses a separate thirty-day annual-term window and records missed windows", () => {
    const yearly = { ...initial, interval: "year" as const, anchor: trialEnd };
    const annual = noticePlans(yearly, start).find(p => p.kind === "annual")!;
    expect(annual.targetAt).toBe(addMonths(trialEnd, 12));
    expect(annual.dueAt).toBe(annual.targetAt - 30 * DAY);
    const missed = noticePlans(initial, trialEnd - 2 * DAY).find(p => p.kind === "trial")!;
    expect(missed.expiresAt).toBeLessThan(Date.now() + 6 * DAY);
  });
  it("uses Stripe discount expiry without inventing a first positive charge", () => {
    const discounted = { ...initial, discounts: [{ id: "di_one", description: "100% off for six months", start, end: addMonths(start, 6) }] };
    expect(noticePlans(discounted, start).find(p => p.kind === "promotion")?.targetAt).toBe(addMonths(start, 6));
    const text = noticeText(discounted, "confirmation", 0, "https://example.test").text;
    expect(text).toContain("100% off for six months");
    expect(text).not.toContain("Scheduled paid billing begins");
  });
  it("gives the winner one free-to-paid reminder at the entire award end, not the initial trial end", () => {
    const award = addMonths(trialEnd, 6);
    const snapshot = { ...initial, awardedUntil: award, discounts: [{ id: "di_free", description: "100% off", start, end: addMonths(start, 6) }] };
    const plans = noticePlans(snapshot, start);
    expect(plans.filter(p => ["trial", "promotion"].includes(p.kind))).toMatchObject([{ kind: "promotion", targetAt: award, dueAt: award - 7 * DAY }]);
    expect(noticeText(snapshot, "confirmation", 0, "https://example.test").text).toContain("six additional calendar months");
  });
  it("distinguishes ending entitlements from renewal and suppresses canceled subscriptions", () => {
    expect(noticePlans({ ...initial, renewing: false }, start).map(p => p.kind)).toEqual(["trial", "trial_24h"]);
    expect(noticePlans({ ...initial, status: "canceled" }, start)).toEqual([]);
  });
});

describe("transactional notice delivery", () => {
  it("confirms a signed public checkout once even before account setup", async () => {
    const t = convexTest(schema, modules);
    await t.run(ctx => ctx.db.insert("subscriptionCheckoutConsents", { stripeCheckoutSessionId: "cs_public", stripeCustomerId: initial.customerId,
      stripeSubscriptionId: initial.subscriptionId, termsVersion: "terms", disclosure: "Disclosure", consentText: "Accepted", stripeEventId: "evt_public",
      completedEventAt: start, recordedAt: start }));
    await t.mutation(internal.subscriptionNotices.reconcile, { snapshot: initial, confirmation: true });
    await t.mutation(internal.subscriptionNotices.reconcile, { snapshot: initial, confirmation: true });
    const rows = await t.run(ctx => ctx.db.query("subscriptionNotices").collect());
    const confirmations = rows.filter(row => row.kind === "confirmation");
    expect(confirmations).toHaveLength(1);
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: confirmations[0]._id });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0].text).toContain("Your SCRUB subscription confirmation");
    expect(mocks.send.mock.calls[0][0].text).toContain("$64.99");
    expect(mocks.send.mock.calls[0][0].text).toContain("Settings > Billing > Manage Billing");
  });
  it("deduplicates reconciliation and concurrent dispatch; retries have a stable provider key", async () => {
    const { t, rows } = await setup(); const row = rows.find(r => r.kind === "trial")!;
    await t.mutation(internal.subscriptionNotices.reconcile, { snapshot: initial, confirmation: false });
    expect(await t.run(ctx => ctx.db.query("subscriptionNotices").collect())).toHaveLength(rows.length);
    await Promise.all([t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id }), t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id })]);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0].idempotencyKey).toBe(`scrub-subscription-${row._id}`);
    expect(await t.run(ctx => ctx.db.get(row._id))).toMatchObject({ status: "accepted", providerId: "message_accepted", attempts: 1 });
  });
  it("retries provider uncertainty without duplicate acceptance and freezes the request key", async () => {
    const { t, rows } = await setup(); const row = rows.find(r => r.kind === "trial")!;
    mocks.send.mockResolvedValueOnce({ status: "unknown", category: "provider_uncertain" });
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    const retry = (await t.run(ctx => ctx.db.get(row._id)))!;
    expect(retry.status).toBe("failed"); vi.mocked(Date.now).mockReturnValue(retry.dueAt);
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send.mock.calls[0][0]).toEqual(mocks.send.mock.calls[1][0]);
    expect(await t.run(ctx => ctx.db.get(row._id))).toMatchObject({ status: "accepted", attempts: 2 });
  });
  it("suppresses queued reminders on fresh Stripe cancellation", async () => {
    const { t, rows } = await setup(); const row = rows.find(r => r.kind === "trial")!;
    mocks.retrieve.mockResolvedValue(subFixture({ ...initial, renewing: false }));
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(await t.run(ctx => ctx.db.get(row._id))).toMatchObject({ status: "superseded" });
  });
  it("hydrates item coupon IDs without a five-level Stripe expansion", async () => {
    const sub = subFixture();
    sub.items.data[0].discounts = [{ id: "di_item", start: start / 1000, end: (trialEnd + DAY) / 1000, source: { coupon: "coupon_item" } } as Stripe.Discount];
    mocks.coupon.mockResolvedValue({ id: "coupon_item", name: "25% off", percent_off: 25 });
    mocks.retrieve.mockImplementation(async () => structuredClone(sub));
    const snapshot = { ...initial, discounts: [{ id: "di_item", description: "25% off", start, end: trialEnd + DAY }] };
    const { t, rows } = await setup(snapshot);
    const row = rows.find(r => r.kind === "trial")!;
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.coupon).toHaveBeenCalledWith("coupon_item");
    expect(mocks.retrieve.mock.calls[0][1].expand).not.toContain("items.data.discounts.source.coupon");
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("reschedules a changed billing date and uses the latest plan price before sending", async () => {
    const { t, rows } = await setup(); const row = rows.find(r => r.kind === "trial")!;
    const next = { ...initial, trialEnd: trialEnd + DAY, anchor: trialEnd + DAY, amount: 3499, plan: "Solo" };
    mocks.retrieve.mockResolvedValue(subFixture(next));
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send).not.toHaveBeenCalled();
    const newer = (await t.run(ctx => ctx.db.query("subscriptionNotices").collect())).find(r => r.kind === "trial" && r.targetAt === next.trialEnd)!;
    vi.mocked(Date.now).mockReturnValue(newer.dueAt);
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: newer._id });
    expect(mocks.send.mock.calls[0][0].text).toContain("$34.99");
  });
  it("fails closed on a replaced company's subscription and on missing email ownership", async () => {
    const { t, rows } = await setup(); const row = rows.find(r => r.kind === "trial")!;
    await t.run(async ctx => { const company = (await ctx.db.query("companies").collect())[0]; await ctx.db.patch(company._id, { stripeSubscriptionId: "sub_replacement" }); });
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    vi.stubEnv("SCRUB_SUBSCRIPTION_EMAIL_OWNER", "stripe");
    await t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("records a missed legal window rather than sending late", async () => {
    vi.mocked(Date.now).mockReturnValue(trialEnd - DAY);
    const { t, rows } = await setup();
    expect(rows.find(r => r.kind === "trial")?.status).toBe("missed");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(await t.run(ctx => ctx.db.query("subscriptionNoticeAccounts").collect())).toHaveLength(1);
  });
  it("marks an old ambiguous claim unknown after the provider's idempotency window", async () => {
    const { t, rows } = await setup(); const row = rows.find(r => r.kind === "trial")!;
    await t.mutation(internal.subscriptionNotices.claim, { noticeId: row._id });
    vi.mocked(Date.now).mockReturnValue(Date.now() + DAY);
    await t.mutation(internal.subscriptionNotices.tick, {});
    expect(await t.run(ctx => ctx.db.get(row._id))).toMatchObject({ status: "unknown" });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("verified winner billing mechanics (deterministic, not a Stripe Test Clock result)", () => {
  function winner(amount: number) {
    const sub = subFixture({ ...initial, amount });
    sub.discounts = [{ id: "di_award", promotion_code: "promo_winner", start: start / 1000, end: addMonths(start, 6) / 1000,
      source: { coupon: { percent_off: 100, duration: "repeating", duration_in_months: 6, applies_to: null } } } as unknown as Stripe.Discount];
    return sub;
  }
  it.each([3499, 6499, 14999])("verifies six complete discounted invoices after the trial for price %s", amount => {
    const sub = winner(amount); const end = winnerAwardEnd(sub, "promo_winner")!;
    expect(end * 1000).toBe(addMonths(trialEnd, 6));
    expect((sub.discounts[0] as Stripe.Discount).end! * 1000).toBeLessThan(end * 1000);
    for (const now of [start + DAY, trialEnd + 35 * DAY]) {
      vi.mocked(Date.now).mockReturnValue(now);
      expect(cancellationParameters(sub, end)).toMatchObject({ cancel_at: end, cancel_at_period_end: false, proration_behavior: "none" });
    }
  });
  it("does not guess dates from an invalid coupon and preserves a recorded award after expiry", () => {
    const sub = winner(6499); (sub.discounts[0] as Stripe.Discount).end = (trialEnd + DAY) / 1000;
    expect(() => winnerAwardEnd(sub, "promo_winner")).toThrow("six post-trial");
    sub.metadata = { scrub_offer: "giveaway-2026-002", scrub_winner_promotion: "promo_winner", scrub_initial_trial_end: String(trialEnd / 1000), scrub_initial_discount_end: String(addMonths(start, 6) / 1000), scrub_awarded_until: String(addMonths(trialEnd, 6) / 1000) };
    sub.discounts = [];
    vi.mocked(Date.now).mockReturnValue(addMonths(start, 6) + DAY);
    expect(winnerAwardEnd(sub, "promo_winner")! * 1000).toBe(addMonths(trialEnd, 6));
  });
  it("rejects a plan change outside coupon products or a shortened trial", () => {
    const sub = winner(6499);
    const discount = sub.discounts[0] as Stripe.Discount;
    (discount.source.coupon as Stripe.Coupon).applies_to = { products: ["prod_other"] };
    expect(() => winnerAwardEnd(sub, "promo_winner")).toThrow("not verified");
    (discount.source.coupon as Stripe.Coupon).applies_to = undefined;
    sub.trial_end = sub.trial_start! + 7 * 86400;
    expect(() => winnerAwardEnd(sub, "promo_winner")).toThrow("not verified");
  });
  it("has a calendar-based extended-trial fallback and clamps month ends", () => {
    const date = Date.parse("2026-02-15T10:00:00Z");
    const fallback = extendedWinnerTrial(date / 1000);
    expect(fallback.trial_end * 1000).toBe(Date.parse("2026-09-01T10:00:00Z"));
    expect(addMonths(Date.parse("2026-08-31T10:00:00Z"), 6)).toBe(Date.parse("2027-02-28T10:00:00Z"));
    expect(fallback).not.toHaveProperty("discounts");
  });
  it("authenticates online cancellation and binds it to the owner's Stripe customer", async () => {
    const { t } = await setup();
    const userId = await t.run(async ctx => {
      const company = (await ctx.db.query("companies").collect())[0];
      const user = await ctx.db.insert("users", { email: "owner@example.test", name: "Owner", role: "owner", status: "active", companyId: company._id, passwordHash: "synthetic" });
      await ctx.db.insert("authSessions", { userId: user, principalType: "staff", version: 1, tokenHash: await hashTokenForLookup("owner-session"), createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + DAY, idleExpiresAt: Date.now() + DAY });
      return user;
    });
    await expect(t.action(api.actions.billing.cancelAutomaticRenewal, { userId, sessionToken: "wrong-session" })).rejects.toThrow();
    expect(mocks.update).not.toHaveBeenCalled();
    mocks.retrieve.mockResolvedValueOnce({ ...subFixture(), customer: "cus_other" });
    await expect(t.action(api.actions.billing.cancelAutomaticRenewal, { userId, sessionToken: "owner-session" })).rejects.toThrow("customer mismatch");
    expect(mocks.update).not.toHaveBeenCalled();
    vi.stubEnv("SCRUB_WINNER_PROMOTION_CODE_ID", "promo_winner"); mocks.retrieve.mockResolvedValue(winner(6499));
    await t.action(api.actions.billing.cancelAutomaticRenewal, { userId, sessionToken: "owner-session" });
    expect(mocks.update).toHaveBeenCalledWith("sub_notice", expect.objectContaining({ cancel_at: addMonths(trialEnd, 6) / 1000, proration_behavior: "none" }));
  });
});

describe("Phase 4A canonical lifecycle communications", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
  const active: BillingSnapshot = { ...initial, status: "active", trialEnd: undefined };
  async function live() {
    const s = await setup(active);
    const company = await s.t.run(ctx => ctx.db.query("companies").first());
    await s.t.run(ctx => ctx.db.patch(company!._id, { subscriptionStatus: "active", subscriptionIdentityState: "verified", subscriptionEntitlementEstablishedAt: start, currentPeriodEnd: trialEnd + 30 * DAY }));
    mocks.retrieve.mockResolvedValue(subFixture(active));
    return { ...s, companyId: company!._id };
  }
  async function flush(s: Awaited<ReturnType<typeof live>>) { await s.t.finishAllScheduledFunctions(() => vi.runAllTimers()); }
  const rows = (s: Awaited<ReturnType<typeof live>>) => s.t.run(ctx => ctx.db.query("subscriptionNotices").collect());
  async function fail(s: Awaited<ReturnType<typeof live>>, at = Date.now(), liveEvent = true) {
    await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: { customerId: active.customerId, subscriptionId: active.subscriptionId, invoiceId: "in_episode", failedAt: at, firstAttempt: true, failureEventId: "evt_failure" }, ...(liveEvent ? { communicationAt: at } : {}) });
    await flush(s);
  }
  async function sync(s: Awaited<ReturnType<typeof live>>, cancelAt?: number, at = Date.now(), status = "active") {
    await s.t.mutation(internal.mutations.billing.syncSubscription, { stripeCustomerId: active.customerId, stripeSubscriptionId: active.subscriptionId, stripePriceId: "price_team", status, currentPeriodEnd: trialEnd + 30 * DAY, cancelAtPeriodEnd: !!cancelAt, subscriptionCancelAt: cancelAt, eventCreated: Math.floor(at / 1000), communicationAt: at });
    await flush(s);
  }
  it("queues one verified episode, sends at exactly 48h/72h, and ignores retry failures", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    const s = await live(), at = Date.now(); await fail(s, at); await fail(s, at + 1000);
    const all = await rows(s);
    expect(all.filter(r => r.kind === "payment_failed")).toHaveLength(1);
    const reminder = all.find(r => r.kind === "grace_reminder")!, restriction = all.find(r => r.kind === "restricted")!;
    expect(reminder).toMatchObject({ dueAt: at + 2 * DAY, expiresAt: at + 3 * DAY });
    vi.mocked(Date.now).mockReturnValue(at + 2 * DAY - 1); expect(await s.t.mutation(internal.subscriptionNotices.claim, { noticeId: reminder._id })).toBeNull();
    vi.mocked(Date.now).mockReturnValue(at + 2 * DAY); await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: reminder._id });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0].text).toContain("72-hour");
    vi.mocked(Date.now).mockReturnValue(at + 3 * DAY - 1); expect(await s.t.mutation(internal.subscriptionNotices.claim, { noticeId: restriction._id })).toBeNull();
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "past_due" })); mocks.retrieve.mockResolvedValue(subFixture({ ...active, status: "past_due", renewing: false }));
    vi.mocked(Date.now).mockReturnValue(at + 3 * DAY); await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: restriction._id });
    expect(mocks.send).toHaveBeenCalledTimes(2); expect(mocks.send.mock.calls[1][0].text).toContain("New operational work is unavailable");
  });
  it("suppresses warnings after paid evidence, confirms eligibility rather than payment settlement, and ignores delayed failures", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    const s = await live(), at = Date.now(); await fail(s);
    vi.mocked(Date.now).mockReturnValue(at + 3 * DAY + 1000);
    await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: { customerId: active.customerId, subscriptionId: active.subscriptionId, invoiceId: "in_episode", paidAt: Date.now(), establishesEntitlement: true }, communicationAt: Date.now() }); await flush(s);
    const all = await rows(s); expect(all.find(r => r.kind === "grace_reminder")?.status).toBe("superseded");
    const recovered = all.find(r => r.kind === "payment_recovered")!;
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: recovered._id });
    expect(mocks.send.mock.calls.at(-1)![0].text).toContain("not payment settlement");
    expect(mocks.send.mock.calls.at(-1)![0].text).toContain("Missed jobs are not automatically backfilled");
    await fail(s, at); expect((await rows(s)).filter(r => r.kind === "payment_failed")).toHaveLength(1);
  });
  it("handles invoice-paid before subscription-active using durable recovery evidence", async () => {
    const s = await live(), at = Date.now(); await fail(s);
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "past_due" }));
    vi.mocked(Date.now).mockReturnValue(at + 10000);
    await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: { customerId: active.customerId, subscriptionId: active.subscriptionId, invoiceId: "in_episode", paidAt: Date.now() }, communicationAt: Date.now() });
    await sync(s, undefined, Date.now());
    expect((await rows(s)).filter(r => r.kind === "payment_recovered")).toHaveLength(1);
  });
  it("keeps historical repair email-silent and default-off delivery inert", async () => {
    const s = await live(); await fail(s, Date.now() - 10 * DAY, false);
    expect((await rows(s)).some(r => r.signal)).toBe(false);
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_NOTICES", "false"); await fail(s);
    expect((await rows(s)).some(r => r.signal)).toBe(false); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("never claims suspension in shadow mode and suppresses queued strict restriction after deactivation", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); const s = await live(), at = Date.now(); await fail(s);
    const restricted = (await rows(s)).find(r => r.kind === "restricted")!;
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    vi.mocked(Date.now).mockReturnValue(at + 3 * DAY); expect(await s.t.mutation(internal.subscriptionNotices.claim, { noticeId: restricted._id })).toBeNull();
    expect(mocks.send).not.toHaveBeenCalled();
    const text = noticeText(active, "payment_failed", at, "https://example.test", { enforced: false }).text;
    expect(text).toContain("not currently enabled"); expect(text).not.toContain("New operational work is unavailable");
  });
  it("confirms scheduled cancellation, skips short-notice 3-day reminders, and suppresses on reversal", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); const s = await live(), at = Date.now(), ending = at + 5 * DAY;
    mocks.retrieve.mockResolvedValue(subFixture({ ...active, renewing: false, scheduledEnd: ending, trialEnd: ending })); await sync(s, ending);
    let all = await rows(s); const confirmation = all.find(r => r.kind === "cancellation_scheduled")!;
    expect(all.find(r => r.kind === "cancellation_reminder")).toMatchObject({ dueAt: ending - 3 * DAY });
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: confirmation._id });
    expect(mocks.send.mock.calls.at(-1)![0].text).toContain("cancellation is not immediate");
    vi.mocked(Date.now).mockReturnValue(at + 10000); mocks.retrieve.mockResolvedValue(subFixture(active)); await sync(s, undefined);
    all = await rows(s); expect(all.find(r => r.kind === "cancellation_reminder")?.status).toBe("superseded"); expect(all.find(r => r.kind === "cancellation_reversed")).toBeDefined();
    vi.mocked(Date.now).mockReturnValue(at + 20000); const shortEnd = Date.now() + 2 * DAY;
    mocks.retrieve.mockResolvedValue(subFixture({ ...active, renewing: false, scheduledEnd: shortEnd, trialEnd: shortEnd })); await sync(s, shortEnd);
    expect((await rows(s)).filter(r => r.kind === "cancellation_reminder")).toHaveLength(1);
  });
  it("sends actual scheduled access end only at the boundary under enforced canonical restriction", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); const s = await live(), ending = Date.now() + 5 * DAY;
    mocks.retrieve.mockResolvedValue(subFixture({ ...active, renewing: false, scheduledEnd: ending, trialEnd: ending })); await sync(s, ending);
    const ended = (await rows(s)).find(r => r.kind === "access_ended")!;
    vi.mocked(Date.now).mockReturnValue(ending - 1); expect(await s.t.mutation(internal.subscriptionNotices.claim, { noticeId: ended._id })).toBeNull();
    vi.mocked(Date.now).mockReturnValue(ending); await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: ended._id });
    expect(mocks.send.mock.calls.at(-1)![0].text).toContain("Public microsites are unavailable");
  });
  it("localizes in Spanish using only the canonical Stripe billing recipient and freezes recipient/content on retry", async () => {
    const s = await live(); await fail(s); const row = (await rows(s)).find(r => r.kind === "payment_failed")!;
    mocks.customer.mockResolvedValue({ id: active.customerId, email: "billing@synthetic.test", preferred_locales: ["es-US"] }); mocks.send.mockResolvedValueOnce({ status: "unknown" });
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send.mock.calls[0][0].text).toContain("período de gracia"); expect(mocks.send.mock.calls[0][0].email).toBe("billing@synthetic.test");
    const retry = (await s.t.run(ctx => ctx.db.get(row._id)))!; vi.mocked(Date.now).mockReturnValue(retry.dueAt);
    mocks.customer.mockResolvedValue({ id: active.customerId, email: "replacement@synthetic.test", preferred_locales: ["es"] });
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send).toHaveBeenCalledTimes(1); expect(await s.t.run(ctx => ctx.db.get(row._id))).toMatchObject({ status: "superseded" });
  });
  it("plans 24-hour trial/promotion warnings without conflating paid conversion and nonrenewing expiration", () => {
    for (const renewing of [true, false]) {
      const snapshot = { ...initial, renewing };
      expect(noticePlans(snapshot, start).find(p => p.kind === "trial_24h")).toMatchObject({ dueAt: trialEnd - DAY, expiresAt: trialEnd - 3600000 });
      expect(noticeText(snapshot, "trial_24h", trialEnd, "https://example.test").text.includes("without automatic paid conversion")).toBe(!renewing);
    }
    const awarded = { ...initial, awardedUntil: trialEnd + 180 * DAY };
    expect(noticePlans(awarded, start).find(p => p.kind === "promotion_24h")?.targetAt).toBe(awarded.awardedUntil);
    expect(noticeText(awarded, "promotion_24h", awarded.awardedUntil, "https://example.test", { language: "es", timezone: "America/New_York" }).text).toContain("seis meses calendario");
  });
  it("confirms verified returning-customer replacement without inventing settled payment", async () => {
    const s = await live(), at = Date.now();
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "canceled", subscriptionRestrictionAt: at - DAY }));
    const next = { ...active, subscriptionId: "sub_returning" }; mocks.retrieve.mockResolvedValue(subFixture(next));
    const company = (await s.t.run(ctx => ctx.db.get(s.companyId)))!;
    expect(await s.t.mutation(internal.mutations.billing.reconcileCanonicalSubscription, { customerId: active.customerId, expectedRevision: company.billingRevision ?? 0, startedAt: at, complete: true, communicationAt: at,
      subscriptions: [{ id: active.subscriptionId, customerId: active.customerId, status: "canceled", priceId: "price_team", cancelAtPeriodEnd: false, endedAt: at - DAY }, { id: next.subscriptionId, customerId: active.customerId, status: "active", priceId: "price_team", cancelAtPeriodEnd: false, companyMetadata: s.companyId }],
      invoices: [{ customerId: active.customerId, subscriptionId: next.subscriptionId, invoiceId: "in_returning", paidAt: at, establishesEntitlement: true }] })).toBe("applied");
    await flush(s); const row = (await rows(s)).find(r => r.kind === "reactivated")!;
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send).toHaveBeenCalledTimes(1); expect(mocks.send.mock.calls[0][0].text).toContain("existing business records remain associated"); expect(mocks.send.mock.calls[0][0].text).toContain("not payment settlement");
  });
  it("distinguishes definite rejection from uncertain delivery without duplicate initial sends", async () => {
    const s = await live(); await fail(s); const row = (await rows(s)).find(r => r.kind === "payment_failed")!;
    mocks.send.mockResolvedValue({ status: "failed", category: "provider_rejected" });
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(await s.t.run(ctx => ctx.db.get(row._id))).toMatchObject({ status: "rejected" });
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id }); expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("rejects a cross-customer billing recipient", async () => {
    const s = await live(); await fail(s); const row = (await rows(s)).find(r => r.kind === "payment_failed")!;
    mocks.customer.mockResolvedValue({ id: "cus_other", email: "other@synthetic.test" });
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id }); expect(mocks.send).not.toHaveBeenCalled();
  });

  it("deduplicates the same scheduled expiration across cancellation reversal and rescheduling", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); const s = await live(), at = Date.now(), ending = at + 5 * DAY;
    const canceled = subFixture({ ...active, renewing: false, scheduledEnd: ending, trialEnd: ending });
    mocks.retrieve.mockResolvedValue(canceled); await sync(s, ending);
    vi.mocked(Date.now).mockReturnValue(at + 10000); mocks.retrieve.mockResolvedValue(subFixture(active)); await sync(s);
    vi.mocked(Date.now).mockReturnValue(at + 20000); mocks.retrieve.mockResolvedValue(canceled); await sync(s, ending);
    expect((await rows(s)).filter(r => r.kind === "access_ended")).toHaveLength(1);
    const row = (await rows(s)).find(r => r.kind === "access_ended")!; expect(row.status).toBe("pending");
    vi.mocked(Date.now).mockReturnValue(ending); await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: row._id });
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("does not announce a complimentary customer's access end when paid renewal is canceled", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); const s = await live(), ending = Date.now() + 5 * DAY;
    await s.t.run(ctx => ctx.db.insert("complimentarySubscriptions", { companyId: s.companyId, active: true, revision: 0, updatedAt: Date.now() }));
    mocks.retrieve.mockResolvedValue(subFixture({ ...active, renewing: false, scheduledEnd: ending, trialEnd: ending })); await sync(s, ending);
    const all = await rows(s); expect(all.some(r => r.kind === "access_ended" || r.kind === "cancellation_reminder")).toBe(false);
    await s.t.action(internal.actions.subscriptionNotices.dispatch, { noticeId: all.find(r => r.kind === "cancellation_scheduled")!._id });
    expect(mocks.send.mock.calls.at(-1)![0].text).toContain("complimentary access remains available");
  });

  it("recovers durable live signals through the existing scan after bounded provider-refresh failure", async () => {
    const s = await live(); mocks.retrieve.mockRejectedValue(new Error("Synthetic provider unavailable"));
    await fail(s); expect(mocks.retrieve).toHaveBeenCalledTimes(4);
    expect((await s.t.run(ctx => ctx.db.get(s.companyId)))?.pendingSubscriptionNoticeSignals).toHaveLength(1);
    expect((await rows(s)).some(r => r.kind === "payment_failed")).toBe(false);
    mocks.retrieve.mockResolvedValue(subFixture(active));
    await s.t.action(internal.actions.subscriptionNotices.scan, {}); await flush(s);
    expect((await rows(s)).filter(r => r.kind === "payment_failed")).toHaveLength(1);
    expect((await s.t.run(ctx => ctx.db.get(s.companyId)))?.pendingSubscriptionNoticeSignals).toBeUndefined();
    await s.t.action(internal.actions.subscriptionNotices.scan, {}); await flush(s);
    expect((await rows(s)).filter(r => r.kind === "payment_failed")).toHaveLength(1); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("retains recovery handoff until fresh provider status agrees with canonical recovery", async () => {
    const s = await live(); await fail(s); vi.mocked(Date.now).mockReturnValue(Date.now() + 10000);
    mocks.retrieve.mockResolvedValue(subFixture({ ...active, status: "past_due", renewing: false }));
    await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: { customerId: active.customerId, subscriptionId: active.subscriptionId, invoiceId: "in_episode", paidAt: Date.now() }, communicationAt: Date.now() }); await flush(s);
    expect((await rows(s)).some(r => r.kind === "payment_recovered")).toBe(false);
    expect((await s.t.run(ctx => ctx.db.get(s.companyId)))?.pendingSubscriptionNoticeSignals).toHaveLength(1);
    mocks.retrieve.mockResolvedValue(subFixture(active)); await s.t.action(internal.actions.subscriptionNotices.scan, {}); await flush(s);
    expect((await rows(s)).filter(r => r.kind === "payment_recovered")).toHaveLength(1);
  });

});

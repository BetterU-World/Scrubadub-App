import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import Stripe from "stripe";
import { api, internal } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";

const provider = vi.hoisted(() => ({ client: {} as any }));
vi.mock("../stripe", () => ({ getStripeClientOrNull: () => provider.client }));
const modules = import.meta.glob("../../**/*.ts");
const T = Date.parse("2026-12-03T12:00:00Z"), DAY = 86400000;
const A = api.actions.subscriptionRecovery;
let clock: number, sessions: any[], subscriptions: any[], invoices: any[], events: any[], customers: any[];
let requests: any[], keys: Map<string, any>, failAfterCreate: boolean;
const page = (data: any[]) => ({ data, has_more: false });
function sub(status = "active", id = "sub_old", extra = {}) {
  return { id, customer: "cus_one", livemode: false, status, metadata: {}, discounts: [], cancel_at: null, cancel_at_period_end: false,
    items: { data: [{ price: { id: "price_solo" }, current_period_end: (T + 30 * DAY) / 1000 }] }, ...extra };
}
beforeEach(() => {
  vi.useFakeTimers(); clock = T; vi.spyOn(Date, "now").mockImplementation(() => clock);
  for (const [key, value] of Object.entries({ APP_URL: "https://synthetic.test", STRIPE_SECRET_KEY: "sk_test_synthetic", SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1: "true",
    SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1: "false", SCRUB_ENABLE_SUBSCRIPTION_NOTICES: "false", SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT: "", SCRUB_FOUNDER_STRIPE_LAUNCH_AT: "",
    STRIPE_PRICE_SCRUB_SOLO: "price_solo", STRIPE_PRICE_SCRUB_TEAM: "price_team", STRIPE_PRICE_SCRUB_PRO: "price_pro" })) vi.stubEnv(key, value);
  sessions = []; subscriptions = []; invoices = []; events = []; customers = []; requests = []; keys = new Map(); failAfterCreate = false;
  const create = vi.fn(async (params: any, options: any) => {
    requests.push({ params, key: options.idempotencyKey });
    if (keys.has(options.idempotencyKey)) return keys.get(options.idempotencyKey);
    const session = { ...params, id: `cs_${sessions.length + 1}`, livemode: false, status: "open", subscription: null, url: `https://checkout.synthetic/${sessions.length + 1}`, consent: null };
    sessions.push(session); keys.set(options.idempotencyKey, session);
    if (failAfterCreate) { failAfterCreate = false; throw new Error("Synthetic provider timeout with private detail"); }
    return session;
  });
  provider.client = {
    customers: { retrieve: vi.fn(async (id: string) => ({ id, livemode: false, metadata: {} })), list: vi.fn(async () => page(customers)),
      create: vi.fn(async (_p: any, opts: any) => { if (!keys.has(opts.idempotencyKey)) keys.set(opts.idempotencyKey, { id: "cus_one" }); return keys.get(opts.idempotencyKey); }) },
    prices: { retrieve: vi.fn(async (id: string) => ({ id, active: true, type: "recurring", recurring: { interval: "month", interval_count: 1 }, billing_scheme: "per_unit", currency: "usd", unit_amount: id === "price_solo" ? 3499 : id === "price_team" ? 6499 : 14999 })) },
    subscriptions: { list: vi.fn(async () => page(subscriptions)), retrieve: vi.fn(async (id: string) => { const found = subscriptions.find(s => s.id === id); if (!found) throw new Error("missing"); return found; }),
      update: vi.fn(async (id: string, params: any) => { if ("cancel_at" in params && "cancel_at_period_end" in params) throw new Error("Stripe rejects mutually exclusive cancellation parameters"); const found = subscriptions.find(s => s.id === id); Object.assign(found, params); return found; }) },
    invoices: { list: vi.fn(async () => page(invoices)) }, events: { list: vi.fn(async () => page(events)) },
    checkout: { sessions: { create, list: vi.fn(async () => page(sessions)), retrieve: vi.fn(async (id: string) => { const found = sessions.find(s => s.id === id); if (!found) throw new Error("missing session"); return found; }),
      expire: vi.fn(async (id: string) => { const found = sessions.find(s => s.id === id); found.status = "expired"; found.url = null; return found; }) } },
  };
});
afterEach(() => { vi.clearAllTimers(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs(); });
async function setup(fields: any = { standardTrialUnusedVerifiedAt: T }) {
  const t = convexTest(schema, modules);
  const companyId = await t.run(ctx => ctx.db.insert("companies", { name: "Retained business", timezone: "UTC", stripeCustomerId: "cus_one", ...fields }));
  const userId = await t.run(async ctx => {
    const id = await ctx.db.insert("users", { companyId, role: "owner", status: "active", name: "Owner", email: "owner@synthetic.test", passwordHash: "unused" });
    await ctx.db.insert("authSessions", { principalType: "staff", userId: id, version: 1, tokenHash: await hashTokenForLookup("synthetic_token"), createdAt: T, lastUsedAt: T, expiresAt: T + 90 * DAY, idleExpiresAt: T + 90 * DAY }); return id;
  });
  const auth = { userId, sessionToken: "synthetic_token" };
  const checkout = (plan: "solo" | "team" | "pro" = "solo") => t.action(api.actions.billing.createCheckoutSession, { ...auth, tier: "cleaning_owner", plan });
  const view = (sessionId?: string) => t.action(A.getBillingRecovery, { ...auth, ...(sessionId ? { sessionId } : {}) });
  const company = () => t.run(ctx => ctx.db.get(companyId));
  const attempt = async () => { const c = await company(); return t.run(ctx => ctx.db.get(c!.subscriptionCheckoutAttemptId!)); };
  return { t, companyId, userId, auth, checkout, view, company, attempt };
}
function complete(index = 0, status = "trialing") {
  const session = sessions[index]; session.status = "complete"; session.consent = { terms_of_service: "accepted" }; session.subscription = `sub_new_${index}`;
  const request = requests.find(r => r.params.metadata.scrubCheckoutAttempt === session.metadata.scrubCheckoutAttempt)!;
  const trial = request.params.subscription_data.trial_period_days;
  subscriptions.push(sub(status, session.subscription, { metadata: request.params.subscription_data.metadata,
    items: { data: [{ price: { id: request.params.line_items[0].price }, current_period_end: (T + 30 * DAY) / 1000 }] }, ...(trial ? { trial_start: T / 1000, trial_end: (T + 14 * DAY) / 1000 } : {}) }));
  events.push({ id: `evt_complete_${index}`, type: "checkout.session.completed", created: T / 1000, livemode: false, data: { object: session } });
}

describe("owner recovery and canonical actions", () => {
  it.each(["active", "trialing", "past_due", "unpaid", "incomplete", "paused"])("blocks replacement for %s and derives recovery on the server", async status => {
    const s = await setup({ stripeSubscriptionId: "sub_old", subscriptionStatus: status, subscriptionIdentityState: "verified" });
    subscriptions = [sub(status, "sub_old", status === "trialing" ? { trial_start: T / 1000, trial_end: (T + 14 * DAY) / 1000 } : {})];
    const result = await s.view();
    expect(result.canCheckout).toBe(false); expect(result.pendingPlan).toBeNull();
    expect(result.kind).toBe(({ active: "manage", trialing: "manage", past_due: "past_due", unpaid: "unpaid", incomplete: "incomplete", paused: "support" } as any)[status]);
    await expect(s.checkout()).rejects.toThrow(); expect(sessions).toHaveLength(0);
    expect(provider.client.subscriptions.update).not.toHaveBeenCalled();
  });
  it("retains the verified 72-hour deadline and does not promise restoration from payment-method updates", async () => {
    const s = await setup({ stripeSubscriptionId: "sub_old", subscriptionStatus: "past_due", subscriptionIdentityState: "verified", subscriptionEntitlementEstablishedAt: T - DAY });
    subscriptions = [sub("past_due")];
    await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: { customerId: "cus_one", subscriptionId: "sub_old", invoiceId: "in_fail", failedAt: T, firstAttempt: true, failureEventId: "evt_failure" } });
    expect(await s.view()).toMatchObject({ kind: "past_due", graceExpiresAt: T + 3 * DAY, restored: false, canManage: true });
    clock += 3 * DAY; expect(await s.view()).toMatchObject({ graceExpiresAt: T + 3 * DAY, canCheckout: false, restored: false });
  });
  it("preserves complimentary access without reading Stripe or offering Checkout", async () => {
    const s = await setup(); await s.t.run(ctx => ctx.db.insert("complimentarySubscriptions", { companyId: s.companyId, active: true, revision: 0, updatedAt: T }));
    expect(await s.view()).toMatchObject({ kind: "complimentary", restored: true, canCheckout: false });
    await expect(s.checkout()).rejects.toThrow(); expect(provider.client.customers.retrieve).not.toHaveBeenCalled(); expect(sessions).toHaveLength(0);
  });
  it("resumes renewal by changing only cancellation flags and preserves promotional trial and discounts", async () => {
    const s = await setup({ stripeSubscriptionId: "sub_old" });
    subscriptions = [sub("trialing", "sub_old", { trial_start: T / 1000, trial_end: (T + 180 * DAY) / 1000, cancel_at: (T + 180 * DAY) / 1000, discounts: [{ id: "di_approved" }] })];
    expect(await s.view()).toMatchObject({ kind: "scheduled", canResume: true, endsAt: T + 180 * DAY, canCheckout: false });
    await s.t.action(A.resumeAutomaticRenewal, s.auth);
    expect(provider.client.subscriptions.update).toHaveBeenCalledWith("sub_old", { cancel_at: "", proration_behavior: "none" });
    expect(subscriptions[0]).toMatchObject({ trial_end: (T + 180 * DAY) / 1000, discounts: [{ id: "di_approved" }] });
  });
  it("resumes period-end cancellation without sending an explicit cancellation date", async () => {
    const s = await setup({ stripeSubscriptionId: "sub_old" });
    subscriptions = [sub("active", "sub_old", { cancel_at: (T + 30 * DAY) / 1000, cancel_at_period_end: true })];
    await s.t.action(A.resumeAutomaticRenewal, s.auth);
    expect(provider.client.subscriptions.update).toHaveBeenCalledWith("sub_old", { cancel_at_period_end: false, proration_behavior: "none" });
  });
  it.each(["manager", "cleaner", "maintenance", "affiliate"])("rejects a %s before provider access", async role => {
    const s = await setup(); await s.t.run(ctx => ctx.db.patch(s.userId, { role: role as any }));
    await expect(s.view()).rejects.toThrow(); await expect(s.checkout()).rejects.toThrow();
    await expect(s.t.action(A.closePendingCheckout, s.auth)).rejects.toThrow(); await expect(s.t.action(A.resumeAutomaticRenewal, s.auth)).rejects.toThrow();
    expect(provider.client.customers.retrieve).not.toHaveBeenCalled();
  });
  it("rejects expired sessions and claimed user IDs from another company", async () => {
    const s = await setup(); const other = await s.t.run(async ctx => { const companyId = await ctx.db.insert("companies", { name: "Other", timezone: "UTC" }); return ctx.db.insert("users", { companyId, role: "owner", status: "active", name: "Other", email: "other@synthetic.test", passwordHash: "unused" }); });
    await expect(s.t.action(A.getBillingRecovery, { ...s.auth, userId: other })).rejects.toThrow();
    clock += 91 * DAY; await expect(s.view()).rejects.toThrow(); expect(provider.client.customers.retrieve).not.toHaveBeenCalled();
  });
  it("detects multiple subscriptions, missing canonical history, and outstanding debt without canceling or forgiving anything", async () => {
    const s = await setup({ stripeSubscriptionId: "sub_old" }); subscriptions = [sub(), sub("active", "sub_other")];
    expect(await s.view()).toMatchObject({ kind: "verify", canCheckout: false });
    subscriptions = []; expect(await s.view()).toMatchObject({ kind: "verify", canCheckout: false });
    subscriptions = [sub("canceled")]; invoices = [{ id: "in_due", customer: "cus_one", livemode: false, status: "uncollectible", amount_remaining: 3499, amount_paid: 0, status_transitions: {} }];
    expect(await s.view()).toMatchObject({ kind: "support", canCheckout: false }); await expect(s.checkout()).rejects.toThrow(); expect(sessions).toHaveLength(0);
  });
});

describe("durable Checkout integrity", () => {
  it("serializes separate-tab requests and reuses a single session on repeated submissions", async () => {
    const s = await setup(); const results = await Promise.allSettled([s.checkout(), s.checkout(), s.checkout()]);
    expect(results.some(r => r.status === "fulfilled")).toBe(true); expect(sessions).toHaveLength(1);
    expect(await s.checkout()).toBe(sessions[0].url); expect(requests).toHaveLength(1);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionCheckoutAttempts").collect())).toHaveLength(1);
    expect(await s.company()).not.toHaveProperty("standardTrialUsedAt");
    const params = requests[0].params;
    expect(params).toMatchObject({ customer: "cus_one", allow_promotion_codes: true, subscription_data: { trial_period_days: 14 }, consent_collection: { terms_of_service: "required" } });
    expect(params).not.toHaveProperty("discounts"); expect(params.subscription_data).not.toHaveProperty("discounts");
    expect(params.custom_text.submit.message).toContain("14-day free trial");
  });
  it("recovers a provider timeout after creation without creating another session", async () => {
    const s = await setup(); failAfterCreate = true;
    await expect(s.checkout()).rejects.toThrow("Billing could not be verified");
    expect((await s.attempt())!.sessionId).toBeUndefined(); expect(sessions).toHaveLength(1);
    expect(await s.checkout()).toBe(sessions[0].url); expect(requests).toHaveLength(1);
  });
  it("retries a request that never reached Stripe with the same durable key and frozen terms", async () => {
    const s = await setup(); const original = provider.client.checkout.sessions.create;
    provider.client.checkout.sessions.create = vi.fn().mockRejectedValueOnce(new Error("before provider"));
    await expect(s.checkout()).rejects.toThrow(); const first = await s.attempt();
    provider.client.checkout.sessions.create = original; await s.checkout();
    expect(requests[0].key).toBe(`scrub-subscription-checkout:${first!._id}`);
    expect((await s.attempt())!._id).toBe(first!._id); expect(sessions).toHaveLength(1);
  });
  it("never invents a new key after the provider idempotency safety window", async () => {
    const s = await setup(); provider.client.checkout.sessions.create.mockRejectedValue(new Error("unknown outcome"));
    await expect(s.checkout()).rejects.toThrow(); clock += 23 * 3600000;
    await expect(s.checkout()).rejects.toThrow("uncertain"); expect(provider.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
    await expect(s.t.action(A.closePendingCheckout, s.auth)).rejects.toThrow("verified");
  });
  it("requires explicit close before plan/terms changes, expires only its own session, and preserves unused trial", async () => {
    const s = await setup(); await s.checkout(); const old = sessions[0];
    await expect(s.checkout("team")).rejects.toThrow(); expect(sessions).toHaveLength(1);
    await s.t.action(A.closePendingCheckout, s.auth); expect(old.status).toBe("expired");
    await s.checkout("team"); expect(sessions).toHaveLength(2); expect(requests[1].params.subscription_data.trial_period_days).toBe(14);
    expect(await s.company()).not.toHaveProperty("standardTrialUsedAt"); expect(provider.client.subscriptions.update).not.toHaveBeenCalled();
    await expect(s.view(old.id)).resolves.toMatchObject({ kind: "pending", restored: false });
  });
  it("handles provider expiry before allowing another attempt and never expires on a cancel-page GET", async () => {
    const s = await setup(); await s.checkout(); await s.view(); expect(provider.client.checkout.sessions.expire).not.toHaveBeenCalled();
    sessions[0].status = "expired"; expect(await s.view()).toMatchObject({ canCheckout: true }); await s.checkout(); expect(sessions).toHaveLength(2);
  });
  it("blocks legacy or foreign open Checkout URLs and truncated provider history", async () => {
    const s = await setup(); sessions.push({ id: "cs_legacy", status: "open", mode: "subscription", metadata: {} });
    expect(await s.view()).toMatchObject({ kind: "verify", canCheckout: false }); await expect(s.checkout()).rejects.toThrow();
    expect(provider.client.checkout.sessions.expire).not.toHaveBeenCalled();
    sessions = []; provider.client.subscriptions.list.mockResolvedValue({ data: [], has_more: true }); await expect(s.checkout()).rejects.toThrow(); expect(requests).toHaveLength(0);
  });
  it("recovers interrupted reservation after lease expiry and rejects stale preparation after company revision changes", async () => {
    const s = await setup(); await s.checkout(); const row = (await s.attempt())!;
    await s.t.run(async ctx => { await ctx.db.patch(row._id, { status: "reserved", sessionId: undefined, requestStartedAt: undefined, leaseUntil: T + 120000 }); }); sessions = [];
    await expect(s.checkout()).rejects.toThrow("already being prepared"); clock += 120001;
    await s.checkout(); expect((await s.attempt())!._id).toBe(row._id);
    await s.t.run(ctx => ctx.db.patch(row._id, { status: "creating" }));
    const c = (await s.company())!;
    await expect(s.t.mutation(internal.subscriptionRecovery.prepare, { attemptId: row._id, token: (await s.attempt())!.leaseToken, expectedRevision: (c.billingRevision ?? 0) - 1, trial: "unused", disclosure: row.disclosure!, consentText: row.consentText! })).rejects.toThrow("Billing changed");
  });
  it("creates and binds a customer only for verified-new companies and reuses the idempotency key after a lost response", async () => {
    const s = await setup({ standardTrialUnusedVerifiedAt: T, stripeCustomerId: undefined });
    const original = provider.client.customers.create; let lost = true;
    provider.client.customers.create = vi.fn(async (...args: any[]) => { const c = await original(...args); if (lost) { lost = false; throw new Error("timeout"); } return c; });
    await expect(s.checkout()).rejects.toThrow(); await s.checkout(); expect(sessions).toHaveLength(1);
    const calls = provider.client.customers.create.mock.calls; expect(calls[0][1].idempotencyKey).toBe(calls[1][1].idempotencyKey);
    expect((await s.company())!.stripeCustomerId).toBe("cus_one");
  });
  it("never adopts an email-matched customer or creates one for unresolved legacy identity", async () => {
    const s = await setup({ stripeCustomerId: undefined }); await expect(s.checkout()).rejects.toThrow("support"); expect(provider.client.customers.create).not.toHaveBeenCalled();
    await s.t.run(ctx => ctx.db.patch(s.companyId, { standardTrialUnusedVerifiedAt: T })); customers = [{ id: "cus_untrusted" }];
    await expect(s.checkout()).rejects.toThrow("support"); expect(provider.client.customers.create).not.toHaveBeenCalled(); expect((await s.company())!.stripeCustomerId).toBeUndefined();
  });
});

describe("company trial history and verified reactivation", () => {
  it.each(["unknown", "trialed", "paid"])("allows paid reactivation without a new trial for %s returning history", async history => {
    const s = await setup({ stripeSubscriptionId: "sub_old", ...(history === "paid" ? { subscriptionPriorPaidAt: T - DAY } : {}) });
    subscriptions = [sub("canceled", "sub_old", history === "trialed" ? { trial_start: (T - 20 * DAY) / 1000, trial_end: (T - 6 * DAY) / 1000 } : {})];
    expect(await s.view()).toMatchObject({ kind: "checkout", trialDays: 0 }); await s.checkout();
    expect(requests[0].params.subscription_data).not.toHaveProperty("trial_period_days"); expect(requests[0].params.custom_text.submit.message).toContain("no new standard free trial");
    expect(provider.client.customers.create).not.toHaveBeenCalled();
  });
  it("restores the original company using provider verification without a webhook and records actual consent once", async () => {
    const s = await setup({ standardTrialUnusedVerifiedAt: T, stripeConnectAccountId: "acct_retained" }); const before = (await s.company())!;
    const onboarding = { companyId: s.companyId, cohort: "signup" as const, welcomeHandled: true, dashboardDismissed: true };
    await s.t.run(ctx => ctx.db.patch(s.userId, { ownerOnboarding: onboarding }));
    const property = await s.t.run(ctx => ctx.db.insert("properties", { companyId: s.companyId, name: "Retained property", type: "residential", address: "Synthetic address", amenities: [], active: true }));
    const propertyBefore = await s.t.run(ctx => ctx.db.get(property));
    const worker = await s.t.run(ctx => ctx.db.insert("users", { companyId: s.companyId, role: "cleaner", status: "active", name: "Retained cleaner", email: "worker@synthetic.test", passwordHash: "unused" }));
    await s.checkout(); expect(await s.view(sessions[0].id)).toMatchObject({ restored: false, kind: "pending" });
    complete(); expect(await s.view(sessions[0].id)).toMatchObject({ restored: true, kind: "manage", canCheckout: false });
    expect(await s.view(sessions[0].id)).toMatchObject({ restored: true });
    const after = (await s.company())!; expect(after._id).toBe(before._id); expect(after.name).toBe(before.name); expect(after.stripeCustomerId).toBe("cus_one"); expect(after.standardTrialUsedAt).toBe(T);
    expect((await s.t.run(ctx => ctx.db.get(worker)))!.companyId).toBe(s.companyId);
    expect(after.stripeConnectAccountId).toBe("acct_retained"); expect((await s.t.run(ctx => ctx.db.get(s.userId)))!.ownerOnboarding).toEqual(onboarding);
    expect(await s.t.run(ctx => ctx.db.get(property))).toEqual(propertyBefore);
    expect(await s.t.run(ctx => ctx.db.query("companies").collect())).toHaveLength(1); expect(await s.t.run(ctx => ctx.db.query("users").collect())).toHaveLength(2);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionCheckoutConsents").collect())).toHaveLength(1);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionLifecycleEvents").collect())).toHaveLength(0);
    expect((await s.attempt())!.consentVerifiedAt).toBe(T);
  });
  it("keeps a started trial consumed across early cancellation, owner email changes and canonical ID replacement", async () => {
    const s = await setup(); await s.checkout(); complete(); await s.view();
    subscriptions[0].status = "canceled";
    await s.t.run(ctx => ctx.db.patch(s.userId, { email: "changed@synthetic.test" }));
    await s.view(); await s.checkout("team"); expect(requests[1].params.subscription_data).not.toHaveProperty("trial_period_days");
    complete(1, "active"); expect(await s.view()).toMatchObject({ restored: true });
    expect((await s.company())!.standardTrialUsedAt).toBe(T); expect((await s.company())!.stripeSubscriptionId).toBe("sub_new_1");
    await s.t.mutation(internal.mutations.billing.syncSubscription, { stripeCustomerId: "cus_one", stripeSubscriptionId: "sub_new_0", status: "canceled", stripePriceId: "price_solo", currentPeriodEnd: T, cancelAtPeriodEnd: false, eventCreated: T / 1000 + 100 });
    expect((await s.company())!.stripeSubscriptionId).toBe("sub_new_1");
  });
  it("does not claim restored access for completed but incomplete/asynchronous payment", async () => {
    const s = await setup(); await s.checkout(); complete(0, "incomplete");
    expect(await s.view(sessions[0].id)).toMatchObject({ kind: "incomplete", restored: false, canCheckout: false });
    await expect(s.checkout()).rejects.toThrow(); expect(sessions).toHaveLength(1);
  });
  it("rejects tampered or cross-company returns, missing consent, and customer mismatch without granting eligibility", async () => {
    const s = await setup(); await s.checkout(); const session = sessions[0];
    session.customer = "cus_other"; await expect(s.view(session.id)).rejects.toThrow(); session.customer = "cus_one";
    complete(); session.consent = null; await expect(s.view(session.id)).rejects.toThrow("consent"); session.consent = { terms_of_service: "accepted" };
    subscriptions[0].customer = "cus_other"; await expect(s.view(session.id)).rejects.toThrow(); expect((await s.company())!.subscriptionStatus).toBeUndefined();
    session.metadata.scrubCheckoutAttempt = "invalid"; await expect(s.view(session.id)).rejects.toThrow();
  });
  it("requires an adequate plan without deactivating retained workers", async () => {
    const s = await setup(); await s.t.run(async ctx => { for (let i = 0; i < 6; i++) await ctx.db.insert("users", { companyId: s.companyId, role: "cleaner", status: "active", name: `Worker${i}`, email: `w${i}@synthetic.test`, passwordHash: "unused" }); });
    expect((await s.view()).plans.map(p => p.allowed)).toEqual([false, false, true]); await expect(s.checkout()).rejects.toThrow("active cleaners"); await expect(s.checkout("team")).rejects.toThrow();
    await s.checkout("pro"); expect(sessions).toHaveLength(1); expect(await s.t.run(ctx => ctx.db.query("users").collect())).toHaveLength(7);
  });
});


describe("return races and separate security principals", () => {
  it("rejects a client session even when it claims an owner ID", async () => {
    const s = await setup(); await s.t.run(async ctx => {
      const id = await ctx.db.insert("clientUsers", { displayName: "Client", email: "client@synthetic.test", status: "active", createdAt: T, updatedAt: T });
      await ctx.db.insert("authSessions", { principalType: "client", clientUserId: id, version: 1, tokenHash: await hashTokenForLookup("client_token"), createdAt: T, lastUsedAt: T, expiresAt: T + DAY, idleExpiresAt: T + DAY });
    });
    await expect(s.t.action(A.getBillingRecovery, { ...s.auth, sessionToken: "client_token" })).rejects.toThrow();
    await expect(s.t.action(api.actions.billing.createCheckoutSession, { ...s.auth, sessionToken: "client_token", tier: "cleaning_owner", plan: "solo" })).rejects.toThrow(); expect(requests).toHaveLength(0);
  });
  it("rejects another company's valid owner from observing or closing an attempt", async () => {
    const s = await setup(); await s.checkout(); const row = (await s.attempt())!;
    const other = await s.t.run(async ctx => { const companyId = await ctx.db.insert("companies", { name: "Partner business", timezone: "UTC" }); return ctx.db.insert("users", { companyId, role: "owner", status: "active", name: "Partner owner", email: "partner@synthetic.test", passwordHash: "unused" }); });
    await expect(s.t.query(internal.subscriptionRecovery.attemptForSession, { ownerId: other, candidate: row._id })).rejects.toThrow("access denied");
    expect(provider.client.checkout.sessions.expire).not.toHaveBeenCalled();
  });
  it("fences stale recovery reads when verified completion arrives concurrently", async () => {
    const s = await setup(); await s.checkout(); const row = (await s.attempt())!;
    provider.client.subscriptions.list.mockImplementationOnce(async () => {
      complete(); await s.t.mutation(internal.subscriptionRecovery.webhookCheckout, { candidate: row._id, sessionId: sessions[0].id, customerId: "cus_one", subscriptionId: sessions[0].subscription, fingerprint: row.fingerprint, disclosure: row.disclosure!, consentText: row.consentText! });
      return page([]); // Older GET snapshot must not commit over the completion.
    });
    await expect(s.view()).rejects.toThrow("changed during verification");
    expect(await s.view()).toMatchObject({ restored: true, canCheckout: false }); expect(sessions).toHaveLength(1);
  });
  it("records a signed platform completion durably before the owner returns, without notices", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_ACCOUNT_SECRET", "whsec_synthetic"); vi.stubEnv("STRIPE_WEBHOOK_CONNECT_SECRET", ""); vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false");
    const s = await setup(); await s.checkout(); complete();
    const payload = JSON.stringify({ ...events[0], object: "event", api_version: "2026-01-28.clover" });
    const response = await s.t.fetch("/stripe/webhook", { method: "POST", headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_synthetic" }) }, body: payload });
    expect(response.status).toBe(200); expect((await s.attempt())!.status).toBe("completed");
    expect(await s.t.run(ctx => ctx.db.query("subscriptionCheckoutConsents").collect())).toHaveLength(1);
    expect(await s.t.run(ctx => ctx.db.query("subscriptionLifecycleEvents").collect())).toHaveLength(0);
    expect(await s.view()).toMatchObject({ restored: true });
  });
  it("freezes pricing and terms and requires verified expiry before a differently priced replacement", async () => {
    const s = await setup(); await s.checkout(); const original = provider.client.prices.retrieve;
    provider.client.prices.retrieve = vi.fn(async (id: string) => ({ ...await original(id), unit_amount: 3599 }));
    await expect(s.checkout()).rejects.toThrow(); expect(requests).toHaveLength(1);
    await s.t.action(A.closePendingCheckout, s.auth); await s.checkout(); expect(requests[1].params.custom_text.submit.message).toContain("35.99"); expect(sessions[0].status).toBe("expired");
  });
});


it("retains completed-attempt evidence when provider inventory lags and rejects a stale replacement reservation", async () => {
  const s = await setup(); await s.checkout(); const row = (await s.attempt())!; complete();
  await s.t.mutation(internal.subscriptionRecovery.webhookCheckout, { candidate: row._id, sessionId: sessions[0].id, customerId: "cus_one", subscriptionId: sessions[0].subscription, fingerprint: row.fingerprint, disclosure: row.disclosure!, consentText: row.consentText! });
  subscriptions = []; expect(await s.view()).toMatchObject({ kind: "verify", canCheckout: false, restored: false });
  await expect(s.checkout()).rejects.toThrow(); expect((await s.company())!.subscriptionCheckoutAttemptId).toBe(row._id); expect(sessions).toHaveLength(1);
  await expect(s.t.mutation(internal.subscriptionRecovery.reserve, { ownerId: s.userId, plan: "solo", priceId: row.priceId, fingerprint: row.fingerprint, termsVersion: row.termsVersion, token: "stale-worker" })).rejects.toThrow("Verify completed");
});


it("blocks reuse or retry when newly verified history invalidates a reserved standard trial", async () => {
  const s = await setup(); await s.checkout();
  await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionPriorPaidAt: T - DAY }));
  await expect(s.checkout()).rejects.toThrow(); expect(requests).toHaveLength(1);
  expect(await s.view()).toMatchObject({ canCheckout: false, pendingPlan: null, canCloseCheckout: true });
  await s.t.action(A.closePendingCheckout, s.auth); await s.checkout(); expect(requests[1].params.subscription_data).not.toHaveProperty("trial_period_days");
  const next = await setup(); sessions = []; requests = []; keys = new Map();
  provider.client.checkout.sessions.create.mockRejectedValueOnce(new Error("uncertain before commit"));
  await expect(next.checkout()).rejects.toThrow();
  await next.t.run(ctx => ctx.db.patch(next.companyId, { standardTrialUsedAt: T - DAY }));
  await expect(next.checkout()).rejects.toThrow("Trial eligibility changed"); expect(provider.client.checkout.sessions.create).toHaveBeenCalledTimes(3);
});
it("blocks an existing open Checkout when unrelated outstanding debt becomes visible", async () => {
  const s = await setup(); await s.checkout();
  invoices = [{ id: "in_other", customer: "cus_one", livemode: false, status: "open", amount_remaining: 3499, amount_paid: 0, status_transitions: {}, parent: { type: "subscription_details", subscription_details: { subscription: "sub_historical" } } }];
  await expect(s.checkout()).rejects.toThrow(); expect(requests).toHaveLength(1); expect(provider.client.checkout.sessions.expire).not.toHaveBeenCalled(); expect(provider.client.subscriptions.update).not.toHaveBeenCalled();
});


it("preserves Phase 1 active eligibility for a verified asynchronous subscription without inventing payment or grace evidence", async () => {
  const s = await setup({ stripeSubscriptionId: "sub_old", subscriptionPriorPaidAt: T - DAY }); subscriptions = [sub("canceled")];
  await s.checkout(); complete(0, "active"); sessions[0].payment_status = "unpaid";
  invoices = [{ id: "in_processing", customer: "cus_one", livemode: false, status: "open", amount_remaining: 3499, amount_paid: 0, attempt_count: 1, status_transitions: {}, parent: { type: "subscription_details", subscription_details: { subscription: sessions[0].subscription } } }];
  expect(await s.view(sessions[0].id)).toMatchObject({ kind: "manage", restored: true, canCheckout: false, graceExpiresAt: null });
  const company = (await s.company())!; expect(company.subscriptionStatus).toBe("active"); expect(company.subscriptionDelinquencyStartedAt).toBeUndefined();
  const evidence = await s.t.run(ctx => ctx.db.query("subscriptionPaymentEvidence").collect()); expect(evidence.every(row => row.paidAt === undefined)).toBe(true);
  await expect(s.checkout()).rejects.toThrow(); expect(sessions).toHaveLength(1);
});


it("keeps verified-new trial eligibility through an incomplete initial payment that expires without ever starting a trial", async () => {
  const s = await setup(); await s.checkout(); sessions[0].subscription = "sub_failed_initial";
  subscriptions = [sub("incomplete", "sub_failed_initial", { metadata: requests[0].params.subscription_data.metadata })];
  expect(await s.view()).toMatchObject({ kind: "incomplete", restored: false, trial: "unused", canCheckout: false });
  expect(await s.checkout()).toBe(sessions[0].url); expect(requests).toHaveLength(1);
  sessions[0].status = "expired"; subscriptions[0].status = "incomplete_expired";
  expect(await s.view()).toMatchObject({ kind: "checkout", trial: "unused", trialDays: 14 });
  await s.checkout(); expect(sessions).toHaveLength(2); expect(requests[1].params.subscription_data.trial_period_days).toBe(14);
  expect((await s.company())!.standardTrialUsedAt).toBeUndefined();
});

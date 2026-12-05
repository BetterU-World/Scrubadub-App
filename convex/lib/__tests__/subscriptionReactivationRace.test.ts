import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { internal } from "../../_generated/api";

const modules = import.meta.glob("../../**/*.ts");
const NOW = Date.parse("2026-12-05T01:00:00Z");
const DAY = 86400000;
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_NOTICES", "true");
  vi.stubEnv("SCRUB_SUBSCRIPTION_EMAIL_OWNER", "scrub");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

async function fixture() {
  const t = convexTest(schema, modules);
  const companyId = await t.run(ctx => ctx.db.insert("companies", {
    name: "Reactivation ordering fixture", timezone: "UTC", stripeCustomerId: "cus_race",
    stripeSubscriptionId: "sub_old", subscriptionStatus: "canceled", subscriptionIdentityState: "verified",
    subscriptionRestrictionAt: NOW - DAY, stripeSubscriptionEventCreatedAt: (NOW - DAY) / 1000,
  }));
  const invoice = { customerId: "cus_race", subscriptionId: "sub_new", invoiceId: "in_new", paidAt: NOW, establishesEntitlement: true };
  const subscriptions = [
    { id: "sub_old", customerId: "cus_race", status: "canceled", priceId: "price_team", cancelAtPeriodEnd: false, endedAt: NOW - DAY },
    { id: "sub_new", customerId: "cus_race", status: "active", priceId: "price_team", cancelAtPeriodEnd: false, currentPeriodEnd: NOW + 30 * DAY, companyMetadata: companyId },
  ];
  async function reconcile(complete = true) {
    const company = (await t.run(ctx => ctx.db.get(companyId)))!;
    return t.mutation(internal.mutations.billing.reconcileCanonicalSubscription, {
      customerId: "cus_race", expectedRevision: company.billingRevision ?? 0, startedAt: NOW,
      subscriptions, invoices: [invoice], complete,
    });
  }
  const sync = () => t.mutation(internal.mutations.billing.syncSubscription, {
    stripeCustomerId: "cus_race", stripeSubscriptionId: "sub_new", stripePriceId: "price_team",
    status: "active", currentPeriodEnd: NOW + 30 * DAY, cancelAtPeriodEnd: false,
    eventCreated: NOW / 1000, communicationAt: NOW,
  });
  const outbox = async (subscriptionId = "sub_new") => {
    await t.mutation(internal.subscriptionNotices.reconcile, { confirmation: false, snapshot: {
      subscriptionId, customerId: "cus_race", status: subscriptionId === "sub_old" ? "canceled" : "active", renewing: subscriptionId !== "sub_old", createdAt: NOW,
      plan: "Team", amount: 6499, currency: "usd", interval: "month", intervalCount: 1, anchor: NOW, discounts: [],
    } });
    return t.run(ctx => ctx.db.query("subscriptionNotices").collect());
  };
  return { t, companyId, invoice, reconcile, sync, outbox };
}

it("retains live paid-event reactivation when background reconciliation wins before subscription-created handling", async () => {
  const s = await fixture();
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, communicationAt: NOW });
  await s.reconcile();
  await s.sync();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(1);
});

it("retains subscription-created evidence through independent reconciliation and deduplicates later live handling", async () => {
  const s = await fixture();
  expect(await s.sync()).toBe("identity_review");
  await s.reconcile();
  await s.sync();
  await s.outbox();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(1);
});

it.each([undefined, NOW - DAY, NOW + 60001])("does not turn historical, expired or future paid evidence (%s) into a live notice", async communicationAt => {
  const s = await fixture();
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, ...(communicationAt === undefined ? {} : { communicationAt }) });
  await s.reconcile();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(0);
});

it("does not let a captured intent authorize an unresolved replacement", async () => {
  const s = await fixture();
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, communicationAt: NOW });
  expect(await s.reconcile(false)).toBe("unresolved");
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(0);
});

it("does not infer reactivation from an unverified prior identity", async () => {
  const s = await fixture();
  await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionIdentityState: "unresolved" }));
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, communicationAt: NOW });
  await s.reconcile();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(0);
});

it("preserves the first live window across duplicate paid events", async () => {
  const s = await fixture();
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, communicationAt: NOW });
  vi.mocked(Date.now).mockReturnValue(NOW + 1000);
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, communicationAt: NOW + 1000 });
  const company = (await s.t.run(ctx => ctx.db.get(s.companyId)))!;
  expect(company.pendingSubscriptionNoticeSignals).toHaveLength(1);
  expect(company.pendingSubscriptionNoticeSignals![0].occurredAt).toBe(NOW);
  await s.reconcile();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(1);
});

it.each(["complimentary", "unknown_boundary"])("does not announce restoration from %s prior access", async prior => {
  const s = await fixture();
  await s.t.run(async ctx => {
    if (prior === "complimentary") await ctx.db.insert("complimentarySubscriptions", { companyId: s.companyId, active: true, revision: 1, updatedAt: NOW });
    else await ctx.db.patch(s.companyId, { subscriptionRestrictionAt: undefined });
  });
  await s.t.mutation(internal.mutations.billing.recordSubscriptionInvoice, { evidence: s.invoice, communicationAt: NOW });
  await s.reconcile();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(0);
});

it("does not discard a captured replacement while the old subscription refresh finishes", async () => {
  const s = await fixture();
  await s.sync();
  await s.outbox("sub_old");
  expect((await s.t.run(ctx => ctx.db.get(s.companyId)))?.pendingSubscriptionNoticeSignals).toHaveLength(1);
  await s.reconcile();
  expect((await s.outbox()).filter(row => row.kind === "reactivated")).toHaveLength(1);
});

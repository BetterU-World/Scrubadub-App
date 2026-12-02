import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import Stripe from "stripe";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
import { subscriptionAllowsWrites } from "../stripeSubscriptionCompatibility";
import { subscriptionDisplayStatus } from "../subscriptionLifecycleModel";
import * as lifecycle from "../../subscriptionLifecycle";
import { stripeCancellationFeedbackChanged } from "../stripeLifecycleSnapshot";

const modules = import.meta.glob("../../**/*.ts");
const mail = vi.hoisted(() => vi.fn());
vi.mock("../email", () => ({ deliverFounderEmail: mail }));
const NOW = Date.parse("2026-12-02T12:00:00Z");
const DAY = 86400000;
it("requires a changed native feedback or comment field, not a termination-reason-only change", () => {
  const current = {
    cancellation_details: {
      feedback: "unused",
      comment: "Same comment",
      reason: "cancellation_requested",
    },
  } as Stripe.Subscription;
  const previous = (details: unknown) =>
    ({ cancellation_details: details }) as Partial<Stripe.Subscription>;
  expect(stripeCancellationFeedbackChanged(undefined, current)).toBe(false);
  expect(
    stripeCancellationFeedbackChanged(
      previous({ reason: "payment_failed" }),
      current,
    ),
  ).toBe(false);
  expect(
    stripeCancellationFeedbackChanged(
      previous({ feedback: "unused", comment: "Same comment " }),
      current,
    ),
  ).toBe(false);
  expect(
    stripeCancellationFeedbackChanged(previous({ feedback: null }), current),
  ).toBe(true);
  expect(
    stripeCancellationFeedbackChanged(
      previous({ comment: "Older comment" }),
      current,
    ),
  ).toBe(true);
});
const base = {
  subscriptionId: "sub_one",
  customerId: "cus_test",
  status: "trialing",
  plan: "Team",
  startedAt: NOW - DAY,
  trialEnd: NOW + DAY,
  awardedUntil: NOW + 10 * DAY,
  scheduled: false,
};
beforeEach(() => {
  vi.stubEnv("SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT", "2026-12-01T00:00:00Z");
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const companyId = await ctx.db.insert("companies", {
      name: "Synthetic cleaning",
      timezone: "UTC",
      stripeCustomerId: "cus_test",
      stripeSubscriptionId: "sub_one",
      subscriptionStatus: "trialing",
      currentPeriodEnd: NOW + DAY,
    });
    const other = await ctx.db.insert("companies", {
      name: "Other",
      timezone: "UTC",
    });
    const ownerId = await ctx.db.insert("users", {
      companyId,
      name: "Owner",
      email: "owner@example.test",
      passwordHash: "synthetic",
      role: "owner",
      status: "active",
    });
    const otherId = await ctx.db.insert("users", {
      companyId: other,
      name: "Other owner",
      email: "other@example.test",
      passwordHash: "synthetic",
      role: "owner",
      status: "active",
    });
    const managerId = await ctx.db.insert("users", {
      companyId,
      name: "Manager",
      email: "manager@example.test",
      passwordHash: "synthetic",
      role: "manager",
      status: "active",
    });
    for (const [userId, token] of [
      [ownerId, "owner-token"],
      [otherId, "other-token"],
      [managerId, "manager-token"],
    ] as const)
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId,
        tokenHash: hashToken(token),
        version: 1,
        createdAt: NOW,
        lastUsedAt: NOW,
        expiresAt: NOW + DAY,
        idleExpiresAt: NOW + DAY,
      });
    await ctx.db.insert("platformAdmins", {
      userId: ownerId,
      active: true,
      revision: 1,
      updatedAt: NOW,
    });
    return { companyId, ownerId, otherId, managerId };
  });
  const observe = (
    snapshot: typeof base & {
      requestedAt?: number;
      endsAt?: number;
      endedAt?: number;
      stripeFeedback?: string;
      stripeComment?: string;
      stripeReason?: string;
    },
    at = NOW,
    extra = {},
  ) =>
    t.mutation(internal.subscriptionLifecycle.observe, {
      snapshot,
      eventCreated: at,
      eventId: `evt_${snapshot.subscriptionId}_${at}`,
      ...extra,
    });
  const auth = { userId: ids.ownerId, sessionToken: "owner-token" };
  const cancel = {
    ...base,
    scheduled: true,
    requestedAt: NOW,
    endsAt: NOW + 10 * DAY,
  };
  return { t, ids, observe, auth, cancel };
}
async function webhook(
  t: ReturnType<typeof convexTest>,
  id = "evt_signed_cancellation",
  subscriptionId = "sub_one",
  created = NOW / 1000,
) {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_synthetic");
  vi.stubEnv("STRIPE_WEBHOOK_ACCOUNT_SECRET", "whsec_synthetic");
  vi.stubEnv("STRIPE_WEBHOOK_CONNECT_SECRET", "");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_NOTICES", "false");
  const payload = JSON.stringify({
    id,
    object: "event",
    type: "customer.subscription.updated",
    created,
    data: {
      object: {
        id: subscriptionId,
        object: "subscription",
        customer: "cus_test",
        status: "trialing",
        start_date: created - 86400,
        trial_end: created + 86400,
        cancel_at_period_end: true,
        canceled_at: created,
        metadata: {},
        items: {
          data: [
            {
              current_period_end: created + 86400,
              price: { id: "price_synthetic" },
            },
          ],
        },
      },
      previous_attributes: { cancel_at_period_end: false, canceled_at: null },
    },
  });
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_synthetic",
  });
  return await t.fetch("/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });
}
describe("subscription-specific observability", () => {
  it("suppresses post-launch observations of pre-launch requests and unchanged native feedback", async () => {
    const { t, observe, cancel } = await setup();
    const old = {
      ...cancel,
      requestedAt: NOW - 3 * DAY,
      stripeFeedback: "unused",
    };
    await observe(old);
    await observe(old, NOW + 1000);
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toEqual([]);
    expect(
      await t.run((ctx) =>
        ctx.db.query("subscriptionCancellationEpisodes").collect(),
      ),
    ).toHaveLength(1);
  });
  it("does not promote an ambiguous historical missing-date episode into a new request", async () => {
    const { t, observe } = await setup();
    const old = {
      ...base,
      scheduled: true,
      endsAt: NOW + DAY,
      stripeFeedback: "unused",
    };
    await observe(old);
    await observe(old, NOW + 1000, { previousScheduled: false });
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toEqual([]);
    expect(
      (
        await t.run((ctx) =>
          ctx.db.query("subscriptionCancellationEpisodes").collect(),
        )
      )[0].requestedAt,
    ).toBeUndefined();
  });
  it("uses the fixed cutoff even for episodes captured before the cutoff was configured", async () => {
    const { t, observe, cancel } = await setup();
    vi.stubEnv("SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT", "");
    const old = { ...cancel, requestedAt: NOW - 3 * DAY };
    await observe(old, NOW - 2 * DAY);
    vi.stubEnv(
      "SCRUB_SUBSCRIPTION_LIFECYCLE_LAUNCH_AT",
      "2026-12-01T00:00:00Z",
    );
    await observe({ ...old, stripeFeedback: "unused" });
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toEqual([]);
  });
  it("notifies a genuinely new termination after a pre-launch cancellation request", async () => {
    const { t, observe, cancel } = await setup();
    const old = { ...cancel, requestedAt: NOW - 3 * DAY };
    await observe(old);
    await observe(
      { ...old, status: "canceled", endedAt: NOW + 1000 },
      NOW + 1000,
      { deleted: true },
    );
    expect(
      (
        await t.run((ctx) => ctx.db.query("founderNotifications").collect())
      ).map((n) => n.kind),
    ).toEqual(["subscription_ended"]);
  });
  it("notifies reliable new feedback on an older cancellation without resending its request", async () => {
    const { t, observe, cancel } = await setup();
    const old = {
      ...cancel,
      requestedAt: NOW - 3 * DAY,
      stripeFeedback: "unused",
    };
    await observe(old);
    await observe({ ...old, stripeComment: "Newly shared today" }, NOW + 1000, {
      feedbackChanged: true,
    });
    await observe({ ...old, stripeComment: "Newly shared today" }, NOW + 2000);
    expect(
      (
        await t.run((ctx) => ctx.db.query("founderNotifications").collect())
      ).map((n) => n.kind),
    ).toEqual(["cancellation_feedback"]);
  });
  it("notifies an authoritative deletion even when historical timestamps are unavailable", async () => {
    const { t, observe } = await setup();
    await observe({ ...base, status: "canceled" }, NOW, { deleted: true });
    const episode = (
      await t.run((ctx) =>
        ctx.db.query("subscriptionCancellationEpisodes").collect(),
      )
    )[0];
    expect(episode.terminated).toBe(true);
    expect(episode.requestedAt).toBeUndefined();
    expect(episode.endedAt).toBeUndefined();
    expect(
      (
        await t.run((ctx) => ctx.db.query("founderNotifications").collect())
      ).map((n) => n.kind),
    ).toEqual(["subscription_ended"]);
  });
  it("tracks an explicit awarded end without inventing a missing request timestamp", async () => {
    const { t, observe, auth } = await setup();
    const end = NOW + 10 * DAY;
    await observe({ ...base, scheduled: true, endsAt: end }, NOW, {
      previousScheduled: false,
    });
    const episodeId = await t.query(
      api.subscriptionLifecycle.ownerCancellation,
      auth,
    );
    expect(episodeId).not.toBeNull();
    expect(
      (await t.run((ctx) => ctx.db.get(episodeId!)))?.requestedAt,
    ).toBeUndefined();
    await observe(
      {
        ...base,
        status: "canceled",
        requestedAt: end,
        endedAt: end,
        endsAt: end,
      },
      end,
    );
    const episodes = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationEpisodes").collect(),
    );
    expect(episodes).toHaveLength(1);
    expect(episodes[0].requestedAt).toBeUndefined();
    expect(episodes[0].endedAt).toBe(end);
    expect(
      (
        await t.run((ctx) => ctx.db.query("founderNotifications").collect())
      ).map((n) => n.kind),
    ).toEqual(["cancellation_requested", "subscription_ended"]);
  });
  it("correlates a delayed explicit-date scheduling event with an already observed end", async () => {
    const { t, observe } = await setup();
    const end = NOW + 10 * DAY;
    await observe(
      {
        ...base,
        status: "canceled",
        requestedAt: end,
        endedAt: end,
        endsAt: end,
      },
      end,
    );
    await observe({ ...base, scheduled: true, endsAt: end }, NOW, {
      previousScheduled: false,
    });
    const episodes = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationEpisodes").collect(),
    );
    expect(episodes).toHaveLength(1);
    expect(episodes[0].requestedAt).toBeUndefined();
    expect(episodes[0].endedAt).toBe(end);
  });
  it("captures actual signed cancellation webhooks and deduplicates delivery", async () => {
    const { t, ids } = await setup();
    expect((await webhook(t)).status).toBe(200);
    expect((await webhook(t)).status).toBe(200);
    const company = await t.run((ctx) => ctx.db.get(ids.companyId));
    expect(company?.cancelAtPeriodEnd).toBe(true);
    expect(
      subscriptionAllowsWrites(
        company?.subscriptionStatus,
        company?.currentPeriodEnd,
      ),
    ).toBe(true);
    expect(
      await t.run((ctx) =>
        ctx.db.query("subscriptionCancellationEpisodes").collect(),
      ),
    ).toHaveLength(1);
    expect(
      (
        await t.run((ctx) => ctx.db.query("founderNotifications").collect())
      ).map((n) => n.kind),
    ).toEqual(["cancellation_requested"]);
    await t.run((ctx) =>
      ctx.db.patch(ids.companyId, {
        stripeSubscriptionEventCreatedAt: NOW / 1000 + 5000,
      }),
    );
    expect(
      (
        await webhook(
          t,
          "evt_older_other_subscription",
          "sub_two",
          NOW / 1000 - 1000,
        )
      ).status,
    ).toBe(200);
    expect(
      await t.run((ctx) =>
        ctx.db.query("subscriptionLifecycleAccounts").collect(),
      ),
    ).toHaveLength(2);
    expect(
      (await t.run((ctx) => ctx.db.get(ids.companyId)))?.stripeSubscriptionId,
    ).toBe("sub_one");
  });
  it("commits canonical billing before an outbox failure and retries history safely", async () => {
    const { t, ids } = await setup();
    const endpoint = lifecycle.observe as unknown as {
      _handler: (ctx: any, args: any) => Promise<unknown>;
    };
    const original = endpoint._handler;
    const fault = vi
      .spyOn(endpoint, "_handler")
      .mockImplementation((ctx, args) =>
        original(
          {
            ...ctx,
            db: new Proxy(ctx.db, {
              get(db, property) {
                if (property === "insert")
                  return (table: string, value: unknown) => {
                    if (table === "founderNotifications")
                      throw new Error("synthetic outbox failure");
                    return db.insert(table, value);
                  };
                const value = Reflect.get(db, property);
                return typeof value === "function" ? value.bind(db) : value;
              },
            }),
          },
          args,
        ),
      );
    expect((await webhook(t)).status).toBe(500);
    const company = await t.run((ctx) => ctx.db.get(ids.companyId));
    expect(company?.subscriptionStatus).toBe("trialing");
    expect(company?.cancelAtPeriodEnd).toBe(true);
    expect(
      subscriptionAllowsWrites(
        company?.subscriptionStatus,
        company?.currentPeriodEnd,
      ),
    ).toBe(true);
    fault.mockRestore();
    expect((await webhook(t)).status).toBe(200);
    expect(
      await t.run((ctx) =>
        ctx.db.query("subscriptionCancellationEpisodes").collect(),
      ),
    ).toHaveLength(1);
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toHaveLength(1);
  });
  it("records scheduled cancellation without altering canonical billing or awarded access", async () => {
    const { t, ids, observe, cancel } = await setup();
    await t.mutation(internal.mutations.billing.syncSubscription, {
      stripeCustomerId: "cus_test",
      stripeSubscriptionId: "sub_one",
      stripePriceId: "price_test",
      status: "trialing",
      currentPeriodEnd: NOW + DAY,
      cancelAtPeriodEnd: true,
      subscriptionCancelAt: NOW + 10 * DAY,
      eventCreated: NOW / 1000,
    });
    const before = await t.run((ctx) => ctx.db.get(ids.companyId));
    await observe(cancel);
    const company = await t.run((ctx) => ctx.db.get(ids.companyId));
    expect(company).toEqual(before);
    expect(company?.cancelAtPeriodEnd).toBe(true);
    expect(company?.subscriptionStatus).toBe("trialing");
    expect(
      subscriptionAllowsWrites(
        company?.subscriptionStatus,
        company?.currentPeriodEnd,
      ),
    ).toBe(true);
    const accounts = await t.run((ctx) =>
      ctx.db.query("subscriptionLifecycleAccounts").collect(),
    );
    expect(accounts[0].snapshot.awardedUntil).toBe(NOW + 10 * DAY);
    expect(
      subscriptionDisplayStatus({ ...company!, cancelAtPeriodEnd: true }),
    ).toBe("Cancellation scheduled");
  });
  it("queues one request notification for duplicate deliveries and repeated unchanged updates", async () => {
    const { t, observe, cancel } = await setup();
    await observe(cancel);
    await observe(cancel);
    await observe(cancel, NOW + 1000);
    const rows = await t.run((ctx) =>
      ctx.db.query("founderNotifications").collect(),
    );
    expect(rows.map((r) => r.kind)).toEqual(["cancellation_requested"]);
    expect(rows[0].details.Context).toContain("Trial");
    expect(rows[0].details["Access note"]).toContain("not proof");
  });
  it("tracks unrelated older subscription events despite newer company-level guard", async () => {
    const { t, ids, observe, cancel } = await setup();
    await t.run((ctx) =>
      ctx.db.patch(ids.companyId, {
        stripeSubscriptionEventCreatedAt: NOW / 1000 + 10000,
      }),
    );
    await observe(cancel, NOW + 5000);
    await observe(
      { ...cancel, subscriptionId: "sub_two", requestedAt: NOW - 1000 },
      NOW - 1000,
    );
    const rows = await t.run((ctx) =>
      ctx.db.query("subscriptionLifecycleAccounts").collect(),
    );
    expect(rows).toHaveLength(2);
    const company = await t.run((ctx) => ctx.db.get(ids.companyId));
    expect(company?.stripeSubscriptionId).toBe("sub_one");
    expect(company?.stripeSubscriptionEventCreatedAt).toBe(NOW / 1000 + 10000);
  });
  it("does not regress subscription snapshot for out-of-order updates", async () => {
    const { t, observe, cancel } = await setup();
    await observe(
      { ...cancel, status: "canceled", endedAt: NOW + 2000 },
      NOW + 2000,
    );
    await observe(cancel, NOW);
    const rows = await t.run((ctx) =>
      ctx.db.query("subscriptionLifecycleAccounts").collect(),
    );
    expect(rows[0].snapshot.status).toBe("canceled");
    const episodes = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationEpisodes").collect(),
    );
    expect(episodes).toHaveLength(1);
    expect(episodes[0].endedAt).toBe(NOW + 2000);
  });
  it("does not regress an episode end date on an older subscription update", async () => {
    const { t, observe, cancel } = await setup();
    await observe({ ...cancel, endsAt: NOW + 20 * DAY }, NOW + 2000);
    await observe(cancel, NOW);
    expect(
      (
        await t.run((ctx) =>
          ctx.db.query("subscriptionCancellationEpisodes").collect(),
        )
      )[0].endsAt,
    ).toBe(NOW + 20 * DAY);
  });
  it("distinguishes request, reversal, repeated cancellation and effective termination", async () => {
    const { t, observe, cancel } = await setup();
    await observe(cancel);
    await observe(base, NOW + 1000, {
      previousScheduled: true,
      previousRequestedAt: NOW,
    });
    await observe({ ...cancel, requestedAt: NOW + 2000 }, NOW + 2000, {
      previousScheduled: false,
    });
    await observe(
      {
        ...cancel,
        requestedAt: NOW + 2000,
        status: "canceled",
        endedAt: NOW + 3000,
      },
      NOW + 3000,
    );
    const episodes = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationEpisodes").collect(),
    );
    expect(episodes).toHaveLength(2);
    expect(episodes[0].reversedAt).toBe(NOW + 1000);
    expect(episodes[1].endedAt).toBe(NOW + 3000);
    const notices = await t.run((ctx) =>
      ctx.db.query("founderNotifications").collect(),
    );
    expect(notices.map((n) => n.kind)).toEqual([
      "cancellation_requested",
      "cancellation_reversed",
      "cancellation_requested",
      "subscription_ended",
    ]);
  });
  it("supports immediate termination with payment failure cause and no request event", async () => {
    const { t, observe } = await setup();
    await observe({
      ...base,
      status: "canceled",
      requestedAt: NOW,
      endedAt: NOW,
      stripeReason: "payment_failed",
    });
    const notices = await t.run((ctx) =>
      ctx.db.query("founderNotifications").collect(),
    );
    expect(notices.map((n) => n.kind)).toEqual(["subscription_ended"]);
    const episodes = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationEpisodes").collect(),
    );
    expect(episodes[0].terminationReason).toBe("payment_failed");
  });
  it("preserves distinct repeated cancellations within Stripe's second precision", async () => {
    const { t, observe, cancel } = await setup();
    await observe(cancel, NOW, {
      eventId: "evt_first_request",
      previousScheduled: false,
    });
    await observe(base, NOW, {
      eventId: "evt_first_reversal",
      previousScheduled: true,
      previousRequestedAt: NOW,
    });
    await observe(cancel, NOW, {
      eventId: "evt_second_request",
      previousScheduled: false,
    });
    // An old duplicate reversal must not reverse the new cancellation episode.
    await observe(base, NOW, {
      eventId: "evt_first_reversal",
      previousScheduled: true,
      previousRequestedAt: NOW,
    });
    const episodes = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationEpisodes").collect(),
    );
    expect(episodes).toHaveLength(2);
    expect(episodes[0].reversedAt).toBe(NOW);
    expect(episodes[1].reversedAt).toBeUndefined();
    expect(
      (
        await t.run((ctx) => ctx.db.query("founderNotifications").collect())
      ).map((n) => n.kind),
    ).toEqual([
      "cancellation_requested",
      "cancellation_reversed",
      "cancellation_requested",
    ]);
  });
  it("does not send retrospective alerts for old cancellation data", async () => {
    const { t, observe, cancel } = await setup();
    await observe(
      {
        ...cancel,
        requestedAt: NOW - 3 * DAY,
        status: "canceled",
        endedAt: NOW - 2 * DAY,
        stripeFeedback: "unused",
      },
      NOW - 2 * DAY,
      { historical: true },
    );
    await observe(
      {
        ...cancel,
        requestedAt: NOW - 3 * DAY,
        status: "canceled",
        endedAt: NOW - 2 * DAY,
        stripeFeedback: "unused",
      },
      NOW,
    );
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toEqual([]);
  });
  it("reactivation is distinct from cancellation reversal", async () => {
    const { t, observe, cancel } = await setup();
    await observe({ ...cancel, status: "canceled", endedAt: NOW });
    await observe(
      { ...base, subscriptionId: "sub_new", startedAt: NOW + 1000 },
      NOW + 1000,
    );
    const notices = await t.run((ctx) =>
      ctx.db.query("founderNotifications").collect(),
    );
    expect(notices.map((n) => n.kind)).toEqual([
      "subscription_ended",
      "reactivated",
    ]);
  });
  it("notification failure leaves authoritative billing and lifecycle state intact", async () => {
    const { t, observe, cancel, ids } = await setup();
    vi.stubEnv("SCRUB_FOUNDER_EMAIL", "founder@example.test");
    mail.mockResolvedValue({
      status: "unknown",
      category: "provider_uncertain",
    });
    await observe(cancel);
    const row = (
      await t.run((ctx) => ctx.db.query("founderNotifications").collect())
    )[0];
    await t.action(internal.founderNotificationActions.dispatch, {
      id: row._id,
    });
    expect(mail.mock.lastCall?.[0].email).toBe("founder@example.test");
    expect((await t.run((ctx) => ctx.db.get(row._id)))?.state).toBe("unknown");
    expect(
      (await t.run((ctx) => ctx.db.get(ids.companyId)))?.subscriptionStatus,
    ).toBe("trialing");
    expect(
      await t.run((ctx) =>
        ctx.db.query("subscriptionCancellationEpisodes").collect(),
      ),
    ).toHaveLength(1);
  });
});
describe("optional feedback integrity", () => {
  it("preserves SCRUB and Stripe responses in one episode and prefers SCRUB reason", async () => {
    const { t, observe, auth, cancel } = await setup();
    const feedbackId = await t.mutation(api.subscriptionLifecycle.saveIntent, {
      ...auth,
      intentId: "intent-1234567890123456",
      feedback: { reason: "missing_features", comment: "Need exports" },
    });
    await observe(
      { ...cancel, stripeFeedback: "other", stripeComment: "Stripe original" },
      NOW,
      { feedbackId },
    );
    const report = await t.query(
      api.subscriptionLifecycle.feedbackReport,
      auth,
    );
    expect(report.total).toBe(1);
    expect(report.responded).toBe(1);
    expect(report.reasons).toEqual({ missing_features: 1 });
    expect(report.rows[0].feedback).toHaveLength(2);
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toHaveLength(1);
  });
  it("does not count abandoned or ambiguously correlated feedback as cancellation", async () => {
    const { t, observe, auth, cancel } = await setup();
    await t.mutation(api.subscriptionLifecycle.saveIntent, {
      ...auth,
      intentId: "intent-1234567890123456",
      feedback: { reason: "too_expensive" },
    });
    expect(
      (await t.query(api.subscriptionLifecycle.feedbackReport, auth)).total,
    ).toBe(0);
    await observe(cancel);
    const report = await t.query(
      api.subscriptionLifecycle.feedbackReport,
      auth,
    );
    expect(report.noFeedback).toBe(1);
    const rows = await t.run((ctx) =>
      ctx.db.query("subscriptionCancellationFeedback").collect(),
    );
    expect(rows[0].episodeId).toBeUndefined();
  });
  it("late native feedback sends one distinct alert without resending cancellation", async () => {
    const { t, observe, cancel } = await setup();
    await observe(cancel);
    await observe(
      {
        ...cancel,
        stripeFeedback: "too_expensive",
        stripeComment: "Budget changed",
      },
      NOW + 1000,
    );
    await observe(
      {
        ...cancel,
        stripeFeedback: "too_expensive",
        stripeComment: "Budget changed",
      },
      NOW + 2000,
    );
    const notices = await t.run((ctx) =>
      ctx.db.query("founderNotifications").collect(),
    );
    expect(notices.map((n) => n.kind)).toEqual([
      "cancellation_requested",
      "cancellation_feedback",
    ]);
  });
  it("late SCRUB feedback is owner-only and creates a separate founder notification", async () => {
    const { t, observe, auth, cancel, ids } = await setup();
    await observe(cancel);
    const episodeId = await t.query(
      api.subscriptionLifecycle.ownerCancellation,
      auth,
    );
    expect(episodeId).not.toBeNull();
    const payload = {
      ...auth,
      episodeId: episodeId!,
      intentId: "intent-1234567890123456",
      feedback: { reason: "business_changed", comment: "Closing" },
    };
    await t.mutation(api.subscriptionLifecycle.saveIntent, payload);
    await t.mutation(api.subscriptionLifecycle.saveIntent, payload);
    await t.mutation(api.subscriptionLifecycle.saveIntent, {
      ...payload,
      intentId: "another-1234567890123456",
    });
    await expect(
      t.mutation(api.subscriptionLifecycle.saveIntent, {
        ...payload,
        userId: ids.otherId,
        sessionToken: "other-token",
      }),
    ).rejects.toThrow();
    const notices = await t.run((ctx) =>
      ctx.db.query("founderNotifications").collect(),
    );
    expect(notices.map((n) => n.kind)).toEqual([
      "cancellation_requested",
      "cancellation_feedback",
    ]);
  });
  it("feedback survives reversal, another subscription and a subsequent cancellation", async () => {
    const { t, observe, auth, cancel } = await setup();
    const id = await t.mutation(api.subscriptionLifecycle.saveIntent, {
      ...auth,
      intentId: "intent-1234567890123456",
      feedback: { reason: "too_complex" },
    });
    await observe(cancel, NOW, { feedbackId: id });
    await observe(base, NOW + 1000, {
      previousScheduled: true,
      previousRequestedAt: NOW,
    });
    await observe({ ...cancel, requestedAt: NOW + 2000 }, NOW + 2000);
    await observe({ ...base, subscriptionId: "sub_new" }, NOW + 3000);
    const report = await t.query(api.subscriptionLifecycle.feedbackReport, {
      ...auth,
      to: NOW + DAY,
    });
    expect(report.total).toBe(2);
    expect(report.responded).toBe(1);
    expect(report.noFeedback).toBe(1);
    expect(
      report.rows.find((r) => r.stage === "Reversed")?.feedback[0].reason,
    ).toBe("too_complex");
  });
  it("allows no feedback, validates content and blocks non-admin history", async () => {
    const { t, observe, auth, cancel, ids } = await setup();
    expect(
      await t.mutation(api.subscriptionLifecycle.saveIntent, {
        ...auth,
        intentId: "intent-1234567890123456",
        feedback: {},
      }),
    ).toBeNull();
    await expect(
      t.mutation(api.subscriptionLifecycle.saveIntent, {
        ...auth,
        intentId: "intent-1234567890123456",
        feedback: { reason: "invented" },
      }),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.subscriptionLifecycle.saveIntent, {
        ...auth,
        intentId: "intent-1234567890123456",
        feedback: { comment: "x".repeat(2001) },
      }),
    ).rejects.toThrow("2000");
    await observe(cancel);
    await expect(
      t.query(api.subscriptionLifecycle.history, {
        userId: ids.managerId,
        sessionToken: "manager-token",
        companyId: ids.companyId,
      }),
    ).rejects.toThrow();
    await expect(
      t.query(api.subscriptionLifecycle.feedbackReport, {
        userId: ids.otherId,
        sessionToken: "other-token",
      }),
    ).rejects.toThrow();
  });
  it("keeps existing canceled companies identifiable without generating history or alerts", async () => {
    const { t, auth, ids } = await setup();
    await t.run((ctx) =>
      ctx.db.patch(ids.companyId, { subscriptionStatus: "canceled" }),
    );
    const list = await t.query(api.adminHubData.companies, {
      ...auth,
      search: "",
      statusFilter: "cancellation",
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(list.page.map((c) => c.id)).toEqual([ids.companyId]);
    expect(list.page[0].billing.displayStatus).toBe("Cancelled");
    expect(list.page[0].billing.requestedAt).toBeNull();
    expect(
      await t.run((ctx) => ctx.db.query("founderNotifications").collect()),
    ).toEqual([]);
    expect(
      (
        await t.query(api.subscriptionLifecycle.history, {
          ...auth,
          companyId: ids.companyId,
        })
      ).records,
    ).toEqual([]);
  });
});

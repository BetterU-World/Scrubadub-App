import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
const modules = import.meta.glob("../../**/*.ts");
const T = Date.parse("2026-12-04T12:00:00Z"),
  DAY = 86400000,
  D = api.adminSubscriptionHealthData;
beforeEach(() => {
  vi.useFakeTimers({ now: T - 3 * DAY });
  vi.stubEnv("TOKEN_PEPPER", "phase5-synthetic");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1", "false");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_NOTICES", "false");
  vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "true");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("No external requests permitted");
    }),
  );
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const snapshot = (subscriptionId: string, customerId = "cus_private") => ({
  subscriptionId,
  customerId,
  status: "active",
  renewing: true,
  createdAt: T - 30 * DAY,
  plan: "Team",
  amount: 6499,
  currency: "usd",
  interval: "month" as const,
  intervalCount: 1,
  anchor: T + DAY,
  discounts: [],
});
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const platform = await ctx.db.insert("companies", {
      name: "Platform",
      timezone: "UTC",
    });
    const active = await ctx.db.insert("companies", {
      name: "Active",
      timezone: "UTC",
      stripeCustomerId: "cus_active",
      stripeSubscriptionId: "sub_active",
      subscriptionStatus: "active",
      subscriptionIdentityState: "verified",
    });
    const trial = await ctx.db.insert("companies", {
      name: "Trial",
      timezone: "UTC",
      subscriptionStatus: "trialing",
      subscriptionIdentityState: "verified",
      subscriptionTrialEnd: T + DAY,
      cancelAtPeriodEnd: true,
      currentPeriodEnd: (T + DAY) / 1000,
    });
    const grace = await ctx.db.insert("companies", {
      name: "Grace",
      timezone: "UTC",
      subscriptionStatus: "past_due",
      subscriptionIdentityState: "verified",
      subscriptionDelinquencyStartedAt: T - 2 * DAY - 1000,
    });
    const companyId = await ctx.db.insert("companies", {
      name: "Retained",
      timezone: "UTC",
      stripeCustomerId: "cus_private",
      stripeSubscriptionId: "sub_private",
      subscriptionStatus: "canceled",
      subscriptionIdentityState: "verified",
      subscriptionRestrictionAt: T - DAY,
      subscriptionVerifiedAt: T - 10 * DAY,
      standardTrialUsedAt: T - 30 * DAY,
      stripeConnectAccountId: "acct_PRIVATE_SECRET",
    });
    const conflict = await ctx.db.insert("companies", {
      name: "Conflict",
      timezone: "UTC",
      subscriptionStatus: "active",
      subscriptionIdentityState: "conflict",
    });
    const unresolved = await ctx.db.insert("companies", {
      name: "Unresolved canceled",
      timezone: "UTC",
      subscriptionStatus: "canceled",
    });
    const complimentary = await ctx.db.insert("companies", {
      name: "Comp",
      timezone: "UTC",
      subscriptionStatus: "canceled",
    });
    await ctx.db.insert("complimentarySubscriptions", {
      companyId: complimentary,
      active: true,
      revision: 0,
      updatedAt: T,
    });
    async function staff(
      role: "owner" | "manager" | "cleaner" | "maintenance" | "affiliate",
      name: string,
      company = companyId,
    ) {
      const userId = await ctx.db.insert("users", {
        companyId: company,
        role,
        name,
        email: name + "@synthetic.test",
        status: "active",
        passwordHash: "PRIVATE_PASSWORD",
      });
      const sessionToken = "token-" + userId;
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId,
        version: 1,
        tokenHash: await hashTokenForLookup(sessionToken),
        createdAt: T - 3 * DAY,
        lastUsedAt: T - DAY,
        expiresAt: T + 30 * DAY,
        idleExpiresAt: T + 30 * DAY,
      });
      return { userId, sessionToken };
    }
    const founder = await staff("owner", "founder", platform),
      owner = await staff("owner", "ordinary-owner"),
      manager = await staff("manager", "manager"),
      worker = await staff("cleaner", "worker"),
      maintenance = await staff("maintenance", "maintenance"),
      affiliate = await staff("affiliate", "affiliate"),
      partner = await staff("owner", "partner", active);
    const adminId = await ctx.db.insert("platformAdmins", {
      userId: founder.userId,
      active: true,
      revision: 1,
      updatedAt: T,
    });
    const clientUserId = await ctx.db.insert("clientUsers", {
      displayName: "Client",
      email: "client@synthetic.test",
      status: "active",
      createdAt: T,
      updatedAt: T,
    });
    await ctx.db.insert("authSessions", {
      principalType: "client",
      clientUserId,
      version: 1,
      tokenHash: await hashTokenForLookup("client-token"),
      createdAt: T - DAY,
      lastUsedAt: T - DAY,
      expiresAt: T + DAY,
      idleExpiresAt: T + DAY,
    });
    const propertyId = await ctx.db.insert("properties", {
      companyId,
      name: "Retained home",
      address: "PRIVATE_ADDRESS",
      type: "residential",
      amenities: [],
      active: true,
    });
    const siteId = await ctx.db.insert("companySites", {
      companyId,
      slug: "retained",
      templateId: "A",
      brandName: "Retained",
      bio: "Cleaning",
      serviceArea: "Here",
      isPublished: true,
    });
    const connectionId = await ctx.db.insert("calendarConnections", {
      companyId,
      propertyId,
      platform: "airbnb",
      icalUrl: "https://PRIVATE_CALENDAR/token",
      enabled: true,
      lastSyncStatus: "error",
      lastSyncError: "RAW_PROVIDER_ERROR_PRIVATE",
      initialSyncCutoff: "2026-01-01",
      consecutiveErrors: 0,
      subscriptionSuspendedAt: T - DAY,
      subscriptionGenerationNotBefore: "2026-12-05",
      createdAt: T - 3 * DAY,
      createdBy: owner.userId,
    });
    const attemptId = await ctx.db.insert("subscriptionCheckoutAttempts", {
      companyId,
      ownerId: owner.userId,
      ownerEmail: "PRIVATE_OWNER_EMAIL",
      plan: "team",
      priceId: "PRIVATE_PRICE",
      fingerprint: "PRIVATE_FINGERPRINT",
      termsVersion: "terms",
      status: "unknown",
      createdAt: T - DAY,
      leaseUntil: T - 1000,
      leaseToken: "PRIVATE_LEASE_TOKEN",
      customerId: "cus_private",
      sessionId: "cs_PRIVATE_123456",
      url: "https://PRIVATE_CHECKOUT_URL",
    });
    await ctx.db.patch(companyId, { subscriptionCheckoutAttemptId: attemptId });
    await ctx.db.insert("subscriptionLifecycleEvents", {
      companyId,
      subscriptionId: "sub_private",
      key: "reactivated:sub_private",
      kind: "Customer reactivated",
      at: T - 20 * DAY,
      plan: "team",
      context: "Synthetic captured record",
      stripeEventId: "evt_private",
    });
    const accountId = await ctx.db.insert("subscriptionNoticeAccounts", {
      companyId,
      snapshot: snapshot("sub_private"),
      fingerprint: "PRIVATE_FINGERPRINT",
      updatedAt: T - 10 * DAY,
    });
    const otherAccountId = await ctx.db.insert("subscriptionNoticeAccounts", {
      companyId: active,
      snapshot: snapshot("sub_active", "cus_active"),
      fingerprint: "PRIVATE_FINGERPRINT",
      updatedAt: T,
    });
    for (const status of [
      "failed",
      "rejected",
      "unknown",
      "missed",
      "accepted",
      "pending",
      "claimed",
    ] as const)
      await ctx.db.insert("subscriptionNotices", {
        accountId,
        eventKey: "key-" + status,
        kind: status === "accepted" ? "payment_recovered" : "confirmation",
        targetAt: T - DAY,
        dueAt: T - 1000,
        expiresAt: T + DAY,
        status,
        fingerprint: "PRIVATE_FINGERPRINT",
        attempts: 1,
        leaseUntil: status === "claimed" ? T - 1000 : undefined,
        providerId: "provider_PRIVATE_123456",
        updatedAt: T - DAY,
        ...(status === "accepted"
          ? {
              signal: {
                kind: "payment_recovered" as const,
                targetAt: T - 2 * DAY,
                occurredAt: T - DAY,
                semanticKey: "PRIVATE_SIGNAL_KEY",
              },
            }
          : {}),
      });
    return {
      platform,
      active,
      trial,
      grace,
      companyId,
      conflict,
      unresolved,
      complimentary,
      founder,
      owner,
      manager,
      worker,
      maintenance,
      affiliate,
      partner,
      adminId,
      propertyId,
      siteId,
      connectionId,
      attemptId,
      accountId,
      otherAccountId,
    };
  });
  vi.setSystemTime(T);
  return {
    t,
    ...ids,
    scope: { ...ids.founder, companyId: ids.companyId, refreshKey: 1 },
    auth: ids.founder,
  };
}
describe("Phase 5 founder-only subscription health", () => {
  it("counts canonical categories separately from raw status without inventing payment or history", async () => {
    const s = await setup(),
      r = await s.t.action(api.adminSubscriptionHealth.report, s.auth);
    expect(r.counts).toMatchObject({
      companiesExamined: 8,
      relevantCompanies: 7,
      active: 1,
      trialing: 1,
      grace: 1,
      restricted: 1,
      complimentary: 1,
      unresolved: 2,
      verifiedCanceledRaw: 1,
      identityConflicts: 1,
      approachingGrace: 1,
      scheduledCancellation: 1,
      expirationWithin7d: 1,
      projectedInactiveWithRetainedRecords: 1,
      checkoutReview: 1,
      noticeReview: 5,
      recordedRecoveryNotices: 1,
      recordedReactivationHistory: 1,
    });
    expect(r.mode).toMatchObject({
      enforced: true,
      reconciliationEnabled: false,
      noticesEnabled: false,
      externalSideEffectsDisabled: true,
    });
    expect(r.counts.recordedReactivationNotices ?? 0).toBe(0);
    const grace = await s.t.query(D.diagnostics, {
      ...s.auth,
      companyId: s.grace,
    });
    expect(grace?.health.graceExpiresAt).toBe(T + DAY - 1000);
    expect(grace?.health.state).toBe("grace");
    vi.setSystemTime(T + DAY);
    const afterDeadline = await s.t.query(D.diagnostics, {
      ...s.auth,
      companyId: s.grace,
      refreshKey: 2,
    });
    expect(afterDeadline?.health.state).toBe("restricted");
    expect(afterDeadline?.health.restrictionAt).toBe(T + DAY - 1000);
    expect(r.asOf).toBe(T);
    expect(r.finishedAt).toBe(T);
  });
  it.each([
    "owner",
    "manager",
    "worker",
    "maintenance",
    "affiliate",
    "partner",
  ] as const)("rejects ordinary %s at every entry point", async (role) => {
    const s = await setup(),
      auth = s[role],
      scope = { ...auth, companyId: s.companyId, refreshKey: 1 };
    await expect(
      s.t.action(api.adminSubscriptionHealth.report, auth),
    ).rejects.toThrow();
    for (const [fn, args] of [
      [D.companies, { ...auth, cursor: null, refreshKey: 1 }],
      [D.diagnostics, scope],
      [D.noticeAccounts, { ...scope, cursor: null }],
      [D.notices, { ...scope, accountId: s.accountId, cursor: null }],
      [D.calendars, { ...scope, cursor: null }],
      [D.work, { ...scope, cursor: null, status: "in_progress" }],
    ] as any[])
      await expect(s.t.query(fn, args)).rejects.toThrow();
  });
  it("rejects client sessions, forged founder identity and revoked founder entitlement", async () => {
    const s = await setup();
    await expect(
      s.t.query(D.diagnostics, { ...s.scope, sessionToken: "client-token" }),
    ).rejects.toThrow();
    await expect(
      s.t.query(D.diagnostics, {
        ...s.scope,
        sessionToken: s.owner.sessionToken,
      }),
    ).rejects.toThrow();
    await s.t.run((ctx) => ctx.db.patch(s.adminId, { active: false }));
    await expect(
      s.t.action(api.adminSubscriptionHealth.report, s.auth),
    ).rejects.toThrow();
    await expect(
      s.t.query(internal.adminSubscriptionHealthData.scanCompanies, {
        ...s.auth,
        cursor: null,
        refreshKey: 1,
      }),
    ).rejects.toThrow();
  });
  it("reports shadow projections without claiming current strict enforcement", async () => {
    const s = await setup();
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    const r = await s.t.action(api.adminSubscriptionHealth.report, s.auth);
    expect(r.counts.restricted).toBe(1);
    expect(r.counts.strictRestrictionsNow ?? 0).toBe(0);
    expect(r.mode.enforced).toBe(false);
    expect((await s.t.query(D.diagnostics, s.scope))?.microsite).toMatchObject({
      savedPublished: true,
      effectivePublic: true,
    });
    expect(
      (await s.t.query(D.calendars, { ...s.scope, cursor: null }))
        .subscriptionGatePermitsGeneration,
    ).toBe(true);
  });
  it("retains company records, exposes safe diagnostics and distinguishes notice outcomes", async () => {
    const s = await setup(),
      d = (await s.t.query(D.diagnostics, s.scope))!;
    expect(d.health).toMatchObject({
      state: "restricted",
      rawStatus: "canceled",
      recordedReconciliationAt: T - 10 * DAY,
    });
    expect(d.health.retainedKinds).toEqual(
      expect.arrayContaining([
        "properties",
        "calendar definitions",
        "saved microsites",
      ]),
    );
    expect(d.trial.marker).toBe("consumed");
    expect(d.checkout).toMatchObject({
      status: "unknown",
      issue: "unknown_provider_outcome",
      sessionRef: "…123456",
    });
    expect(d.connectLinked).toBe(true);
    expect(d.microsite).toMatchObject({
      savedPublished: true,
      effectivePublic: false,
    });
    const notices = await s.t.query(D.notices, {
      ...s.scope,
      accountId: s.accountId,
      cursor: null,
    });
    expect(notices.page.map((row) => row.status)).toEqual(
      expect.arrayContaining([
        "failed",
        "rejected",
        "unknown",
        "missed",
        "accepted",
      ]),
    );
    const calendars = await s.t.query(D.calendars, {
      ...s.scope,
      cursor: null,
    });
    expect(calendars).toMatchObject({
      subscriptionGatePermitsGeneration: false,
      page: [
        expect.objectContaining({
          enabled: true,
          subscriptionSuspendedAt: T - DAY,
          generationNotBefore: "2026-12-05",
        }),
      ],
    });
    const serialized = JSON.stringify({ d, notices, calendars });
    for (const secret of [
      "PRIVATE_OWNER_EMAIL",
      "PRIVATE_LEASE_TOKEN",
      "PRIVATE_FINGERPRINT",
      "PRIVATE_CHECKOUT_URL",
      "PRIVATE_CALENDAR",
      "RAW_PROVIDER_ERROR_PRIVATE",
      "acct_PRIVATE_SECRET",
      "provider_PRIVATE_",
      "PRIVATE_SIGNAL_KEY",
      "PRIVATE_ADDRESS",
    ])
      expect(serialized).not.toContain(secret);
  });
  it("prevents notice-account cross-company attribution and invalid Checkout-pointer leakage", async () => {
    const s = await setup();
    await expect(
      s.t.query(D.notices, {
        ...s.scope,
        accountId: s.otherAccountId,
        cursor: null,
      }),
    ).rejects.toThrow("does not belong");
    await s.t.run((ctx) => ctx.db.patch(s.attemptId, { companyId: s.active }));
    const result = (await s.t.query(D.diagnostics, s.scope))!;
    expect(result.checkout).toBeNull();
    expect(result.checkoutBindingIssue).toBe(true);
  });
  it("paginates complete totals and each company record page with fixed bounds", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      for (let i = 0; i < 54; i++)
        await ctx.db.insert("companies", {
          name: "Extra " + i,
          timezone: "UTC",
          subscriptionStatus: "active",
        });
    });
    let cursor: string | null = null;
    const found: string[] = [];
    do {
      const page = await s.t.query(D.companies, {
        ...s.auth,
        cursor,
        refreshKey: 1,
      });
      expect(page.page.length).toBeLessThanOrEqual(25);
      found.push(...page.page.map((row) => row.id));
      cursor = page.isDone ? null : page.continueCursor;
    } while (cursor);
    expect(found).toHaveLength(62);
    expect(new Set(found).size).toBe(62);
    const report = await s.t.action(api.adminSubscriptionHealth.report, s.auth);
    expect(report.counts.companiesExamined).toBe(62);
    expect(report.counts.active).toBe(1);
    expect(report.counts.unresolved).toBe(56);
    expect(report.pages).toBeGreaterThanOrEqual(5);
    await s.t.run(async (ctx) => {
      for (let i = 0; i < 12; i++)
        await ctx.db.insert("subscriptionNoticeAccounts", {
          companyId: s.companyId,
          snapshot: snapshot("sub_old_" + i),
          fingerprint: "private",
          updatedAt: T - i * DAY,
        });
    });
    const page = await s.t.query(D.noticeAccounts, {
      ...s.scope,
      cursor: null,
    });
    expect(page.page).toHaveLength(10);
    expect(page.isDone).toBe(false);
  });
  it("reuses real existing-work evidence without founder overrides", async () => {
    const s = await setup();
    vi.setSystemTime(T - 2 * DAY);
    await s.t.run((ctx) =>
      ctx.db.patch(s.companyId, {
        subscriptionStatus: "active",
        subscriptionRestrictionAt: undefined,
      }),
    );
    const jobId = await s.t.run((ctx) =>
      ctx.db.insert("jobs", {
        companyId: s.companyId,
        cleanerIds: [s.worker.userId],
        type: "standard",
        status: "confirmed",
        scheduledDate: "2026-12-02",
        durationMinutes: 60,
        reworkCount: 0,
      }),
    );
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.worker, jobId });
    await s.t.run((ctx) =>
      ctx.db.patch(s.companyId, {
        subscriptionStatus: "canceled",
        subscriptionRestrictionAt: T - DAY,
      }),
    );
    vi.setSystemTime(T);
    expect(
      (
        await s.t.query(D.work, {
          ...s.scope,
          cursor: null,
          status: "in_progress",
        })
      ).page[0],
    ).toMatchObject({
      allowed: true,
      reason: "admitted_execution",
      proofPresent: true,
    });
    await s.t.run((ctx) =>
      ctx.db.patch(jobId, { subscriptionExecutionAdmission: undefined }),
    );
    expect(
      (
        await s.t.query(D.work, {
          ...s.scope,
          cursor: null,
          status: "in_progress",
        })
      ).page[0].reason,
    ).toBe("execution_review");
    await s.t.run((ctx) =>
      ctx.db.patch(s.companyId, {
        subscriptionIdentityState: "unresolved",
        subscriptionRestrictionAt: undefined,
      }),
    );
    expect(
      (
        await s.t.query(D.work, {
          ...s.scope,
          cursor: null,
          status: "in_progress",
        })
      ).page[0].reason,
    ).toBe("boundary_review");
  });
  it("never mutates business records, delivery queues, sessions or external providers", async () => {
    const s = await setup();
    const snapshotDb = () =>
      s.t.run(async (ctx) => ({
        companies: await ctx.db.query("companies").collect(),
        sessions: await ctx.db.query("authSessions").collect(),
        notices: await ctx.db.query("subscriptionNotices").collect(),
        calendars: await ctx.db.query("calendarConnections").collect(),
        sites: await ctx.db.query("companySites").collect(),
        attempts: await ctx.db.query("subscriptionCheckoutAttempts").collect(),
        queue: await ctx.db.system.query("_scheduled_functions").collect(),
      }));
    const before = await snapshotDb();
    await s.t.action(api.adminSubscriptionHealth.report, s.auth);
    await s.t.query(D.diagnostics, s.scope);
    await s.t.query(D.calendars, { ...s.scope, cursor: null });
    await s.t.query(D.notices, {
      ...s.scope,
      cursor: null,
      accountId: s.accountId,
    });
    expect(await snapshotDb()).toEqual(before);
    expect(fetch).not.toHaveBeenCalled();
  });
});

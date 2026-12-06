import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
import { scheduleApprovedReviewRequest } from "../reviewRequestEligibility";
const modules = import.meta.glob("../../**/*.ts");
async function seed() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const company = await db.insert("companies", {
      name: "Cleaning Co",
      contactEmail: "business@example.test",
      timezone: "UTC",
      subscriptionStatus: "active",
      subscriptionIdentityState: "verified",
    });
    const otherCompany = await db.insert("companies", {
      name: "Other",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const owner = await db.insert("users", {
      companyId: company,
      name: "Owner",
      email: "owner@test.dev",
      passwordHash: "unused",
      status: "active",
      role: "owner",
    });
    const manager = await db.insert("users", {
      companyId: company,
      name: "Manager",
      email: "manager@test.dev",
      passwordHash: "unused",
      status: "active",
      role: "manager",
      canManageSalesAndCommercial: true,
    });
    const foreignOwner = await db.insert("users", {
      companyId: otherCompany,
      name: "Other",
      email: "foreign@test.dev",
      passwordHash: "unused",
      status: "active",
      role: "owner",
    });
    const client = await db.insert("clientUsers", {
      email: "client@test.dev",
      displayName: "Private Customer",
      passwordHash: "unused",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    const stranger = await db.insert("clientUsers", {
      email: "other@test.dev",
      displayName: "Other customer",
      passwordHash: "unused",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    for (const [principal, token, isClient] of [
      [owner, "owner", false],
      [manager, "manager", false],
      [foreignOwner, "foreign", false],
      [client, "client", true],
      [stranger, "stranger", true],
    ] as const) {
      const now = Date.now();
      await db.insert("authSessions", {
        principalType: isClient ? "client" : "staff",
        ...(isClient
          ? { clientUserId: principal as typeof client }
          : { userId: principal as typeof owner }),
        tokenHash: hashToken(token),
        version: 1,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + 600000,
        idleExpiresAt: now + 600000,
      });
    }
    const relationship = await db.insert("clientRelationships", {
      companyId: company,
      clientUserId: client,
      displayName: "Private Customer",
      clientType: "residential",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    const foreignRelationship = await db.insert("clientRelationships", {
      companyId: otherCompany,
      clientUserId: stranger,
      displayName: "Other",
      clientType: "residential",
      status: "active",
      createdAt: 1,
      updatedAt: 1,
    });
    const property = await db.insert("properties", {
      companyId: company,
      clientRelationshipId: relationship,
      name: "Private Home",
      address: "Private address",
      type: "residential",
      amenities: [],
      active: true,
    });
    const jobBase = {
      companyId: company,
      clientRelationshipId: relationship,
      propertyId: property,
      cleanerIds: [],
      type: "standard" as const,
      status: "approved" as const,
      scheduledDate: "2026-12-01",
      durationMinutes: 60,
      reworkCount: 0,
      approvedAt: 10,
      completedAt: 9,
    };
    const job = await db.insert("jobs", jobBase);
    const nextJob = await db.insert("jobs", {
      ...jobBase,
      scheduledDate: "2026-12-02",
    });
    const site = await db.insert("companySites", {
      companyId: company,
      slug: "cleaning-co",
      templateId: "A",
      brandName: "Cleaning Brand",
      bio: "Cleaning",
      serviceArea: "Here",
      isPublished: false,
    });
    const request = await db.insert("clientRequests", {
      companyId: company,
      status: "new",
      createdAt: 1,
      requesterName: "Private Customer",
      requesterEmail: "private@test.dev",
      propertySnapshot: { address: "Private home" },
      source: "manual",
      portalToken: "a".repeat(40),
      portalEnabled: true,
    });
    return {
      company,
      otherCompany,
      owner,
      manager,
      foreignOwner,
      client,
      stranger,
      relationship,
      foreignRelationship,
      property,
      job,
      nextJob,
      site,
      request,
    };
  });
  return { t, ...ids };
}

const secret = "whsec_" + Buffer.alloc(32, 7).toString("base64");
beforeEach(() => {
  vi.useFakeTimers();
  for (const [k, v] of Object.entries({
    APP_URL: "https://app.example.test",
    SCRUB_REVIEW_HTTP_ORIGIN: "https://test.convex.site",
    SCRUB_REVIEW_SEND_ENABLED: "true",
    SCRUB_REVIEW_POLICY_VERSION: "review-invitations-v1",
    RESEND_FROM_EMAIL: "SCRUB <reviews@example.test>",
    RESEND_API_KEY: "re_synthetic",
    SCRUB_REVIEW_POSTAL_ADDRESS: "Synthetic verified postal address",
    SCRUB_REVIEW_RESEND_DOMAIN_ID: "domain",
    SCRUB_REVIEW_RESEND_WEBHOOK_ID: "hook",
    SCRUB_REVIEW_RESEND_WEBHOOK_SECRET: secret,
    SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS: "false",
  }))
    vi.stubEnv(k, v);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
async function ready() {
  const f = await seed();
  await f.t.mutation(api.reviews.setCollectionEnabled, {
    sessionToken: "owner",
    enabled: true,
  });
  await f.t.mutation(api.reviewInvitationPreferences.setPreference, {
    sessionToken: "client",
    clientUserId: f.client,
    companyId: f.company,
    granted: true,
  });
  await f.t.mutation(internal.reviewInvitationOperations.establish, {
    mode: "pilot",
    pilotCompanyId: f.company,
    pilotEmail: "client@test.dev",
    confirmed: true,
  });
  await f.t.mutation(api.reviewInvitationPreferences.activate, {
    sessionToken: "owner",
    confirmed: true,
    expectedReplyTo: "business@example.test",
    replyToConfirmed: true,
  });
  return f;
}
async function request(f: Awaited<ReturnType<typeof seed>>, jobId = f.job) {
  return f.t.mutation(api.reviewRequests.requestManual, {
    sessionToken: "owner",
    relationshipId: f.relationship,
    jobId,
    language: "en",
    requestKey: "a".repeat(32),
    expectedEmail: "client@test.dev",
    expectedDestination:
      "/client/services?reviewJob=" + encodeURIComponent(jobId),
    expectedCompanyName: "Cleaning Co",
    confirmed: true,
    sendConfirmed: true,
  });
}
const row = (f: Awaited<ReturnType<typeof seed>>, id: any) =>
  f.t.run(({ db }) => db.get(id)) as Promise<any>;
function provider(
  options: {
    lost?: boolean;
    domainBad?: boolean;
    suppressed?: boolean;
    contactUnsubscribed?: boolean;
  } = {},
) {
  let posts = 0;
  const keys: string[] = [];
  const fake = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/domains/"))
        return Response.json({
          name: "example.test",
          status: options.domainBad ? "pending" : "verified",
          capabilities: { sending: "enabled" },
          open_tracking: false,
          click_tracking: false,
        });
      if (url.includes("/webhooks/"))
        return Response.json({
          status: "enabled",
          endpoint: "https://test.convex.site/review-invitations/events",
          signing_secret: secret,
          events: [
            "email.sent",
            "email.delivered",
            "email.bounced",
            "email.complained",
            "email.suppressed",
            "email.failed",
            "contact.updated",
          ],
        });
      if (url.includes("/suppressions/"))
        return options.suppressed
          ? Response.json({ email: "client@test.dev" })
          : Response.json(
              { name: "not_found", message: "Suppression not found" },
              { status: 404 },
            );
      if (url.includes("/contacts/"))
        return options.contactUnsubscribed
          ? Response.json({ email: "client@test.dev", unsubscribed: true })
          : Response.json(
              { name: "not_found", message: "Contact not found" },
              { status: 404 },
            );
      if (url.endsWith("/emails") && init?.method === "POST") {
        posts++;
        keys.push(new Headers(init.headers).get("idempotency-key")!);
        if (options.lost && posts === 1) throw Error("uncertain response");
        return Response.json({ id: "message_1" });
      }
      throw Error("Unexpected network: " + url);
    });
  return { fake, posts: () => posts, keys };
}
async function rotate(f, mode = "pilot") {
  vi.advanceTimersByTime(2);
  return f.t.mutation(internal.reviewInvitationOperations.establish, {
    mode,
    confirmed: true,
    ...(mode === "pilot"
      ? { pilotCompanyId: f.company, pilotEmail: "client@test.dev" }
      : {}),
    ...(mode === "general"
      ? {
          generalAvailabilityConfirmation:
            "AUTHORIZE_GENERAL_REVIEW_INVITATIONS",
        }
      : {}),
  });
}
describe("permanent operational invitation boundary and pilot", () => {
  it("rejects historical approval events, schedules only fresh approvals once, and preserves the 24-hour delay and cooldown", async () => {
    const f = await ready();
    await f.t.mutation(api.reviewRequests.saveSettings, {
      sessionToken: "owner",
      enabled: true,
      delayHours: 24,
    });
    await f.t.run((ctx) => scheduleApprovedReviewRequest(ctx, f.job));
    expect(
      await f.t.run(({ db }) => db.query("reviewRequests").collect()),
    ).toHaveLength(0);
    vi.advanceTimersByTime(10);
    const approvedAt = Date.now();
    await f.t.run(async (ctx) => {
      await ctx.db.patch(f.job, { approvedAt });
      await scheduleApprovedReviewRequest(ctx, f.job);
      await scheduleApprovedReviewRequest(ctx, f.job);
      await ctx.db.patch(f.nextJob, { approvedAt });
      await scheduleApprovedReviewRequest(ctx, f.nextJob);
    });
    const rows = await f.t.run(({ db }) =>
      db.query("reviewRequests").collect(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "automatic",
      scheduledAt: approvedAt + 86400000,
      operationalEpoch: expect.any(String),
    });
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: rows[0]._id,
      }),
    ).toBeNull();
    vi.advanceTimersByTime(86400000);
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: rows[0]._id,
      }),
    ).not.toBeNull();
  });
  it("rechecks the exact pilot mailbox and epoch at the final dispatch fence after a claim", async () => {
    const f = await ready(),
      r = await request(f),
      c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      });
    await f.t.run(async ({ db }) => {
      const op = await db.query("reviewInvitationOperations").first();
      await db.patch(op!._id, { pilotEmail: "different@test.dev" });
    });
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
        requestId: r.requestId,
        claim: c!.claim,
      }),
    ).toBe(false);
    expect((await row(f, r.requestId)).failureReason).toBe(
      "pilot_recipient_not_authorized",
    );
  });
  it("does not resurrect pre-boundary rows when global flags later turn on", async () => {
    const f = await ready(),
      r = await request(f);
    await f.t.run(({ db }) =>
      db.patch(r.requestId, { operationalEpoch: undefined }),
    );
    vi.stubEnv("SCRUB_REVIEW_SEND_ENABLED", "false");
    vi.stubEnv("SCRUB_REVIEW_SEND_ENABLED", "true");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    expect((await row(f, r.requestId)).failureReason).toBe(
      "old_operational_activation",
    );
  });
  it("fails closed without any operational record and cannot be activated by a normal public mutation", async () => {
    const f = await seed();
    await expect(
      f.t.mutation(api.reviewInvitationPreferences.activate, {
        sessionToken: "owner",
        confirmed: true,
        expectedReplyTo: "business@example.test",
        replyToConfirmed: true,
      }),
    ).rejects.toThrow("operational_activation_required");
    expect(
      (await f.t.query(api.reviewRequests.dashboard, { sessionToken: "owner" }))
        .operationalReady,
    ).toBe(false);
  });
  it.each([
    { pilotEmail: undefined },
    { pilotEmail: "bad" },
    { pilotEmail: "CLIENT@test.dev" },
    { pilotEmail: "client\u0000@test.dev" },
  ])("rejects malformed pilot configuration %j", async (patch) => {
    const f = await seed();
    await expect(
      f.t.mutation(internal.reviewInvitationOperations.establish, {
        mode: "pilot",
        pilotCompanyId: f.company,
        pilotEmail: "client@test.dev",
        confirmed: true,
        ...patch,
      }),
    ).rejects.toThrow();
  });
  it("permits a fresh confirmed manual request only for the pilot company and mailbox", async () => {
    const f = await ready(),
      r = await request(f),
      p = provider();
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    const data = await row(f, r.requestId);
    expect(p.posts()).toBe(1);
    expect(data.status).toBe("accepted");
    expect(data.frozen.from).toBe("SCRUB <reviews@example.test>");
    expect(data.frozen.replyTo).toBe("business@example.test");
    expect(data.operationalEpoch).toMatch(/^[a-f0-9]{32}$/);
    expect(
      (
        await f.t.query(api.reviewRequests.dashboard, {
          sessionToken: "foreign",
        })
      ).deliveryBlocker,
    ).toBe("pilot_company_not_authorized");
  });
  it("rejects an unauthorized mailbox before any provider call and rejects it again at final authorization", async () => {
    const f = await ready(),
      r = await request(f),
      p = provider();
    await f.t.run(({ db }) =>
      db.patch(r.requestId, { recipientEmail: "other@test.dev" }),
    );
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(p.posts()).toBe(0);
    expect((await row(f, r.requestId)).failureReason).toBe(
      "pilot_recipient_not_authorized",
    );
  });
  it.each(["missingEpoch", "oldRequestedAt", "oldCompanyActivation"])(
    "rejects historical authorization: %s",
    async (which) => {
      const f = await ready(),
        r = await request(f);
      await f.t.run(async ({ db }) => {
        if (which === "oldCompanyActivation") {
          const s = await db
            .query("reviewRequestSettings")
            .withIndex("by_company", (q) => q.eq("companyId", f.company))
            .unique();
          await db.patch(s!._id, { operationalEpoch: undefined });
        } else
          await db.patch(
            r.requestId,
            which === "missingEpoch"
              ? { operationalEpoch: undefined }
              : { requestedAt: 1 },
          );
      });
      expect(
        await f.t.mutation(internal.reviewInvitationDelivery.claim, {
          requestId: r.requestId,
        }),
      ).toBeNull();
      expect((await row(f, r.requestId)).failureReason).toBe(
        "old_operational_activation",
      );
    },
  );
  it("rejects malformed stored pilot state even when sender flags are enabled", async () => {
    const f = await ready(),
      r = await request(f);
    await f.t.run(async ({ db }) => {
      const op = await db
        .query("reviewInvitationOperations")
        .order("desc")
        .first();
      await db.patch(op!._id, { pilotEmail: undefined });
    });
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
  });
  it("requires a new owner activation after every durable disable/re-enable and never resets old payloads or keys", async () => {
    const f = await ready(),
      r = await request(f);
    const claim = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    const before = await row(f, r.requestId);
    await rotate(f, "disabled");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
        requestId: r.requestId,
        claim: claim!.claim,
      }),
    ).toBe(false);
    await rotate(f);
    await expect(request(f, f.nextJob)).rejects.toThrow(
      /Fresh owner activation/,
    );
    await f.t.mutation(api.reviewInvitationPreferences.activate, {
      sessionToken: "owner",
      confirmed: true,
      expectedReplyTo: "business@example.test",
      replyToConfirmed: true,
    });
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    expect(await row(f, r.requestId)).toMatchObject({
      providerIdempotencyKey: before.providerIdempotencyKey,
      frozen: before.frozen,
    });
    const fresh = await request(f, f.nextJob);
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: fresh.requestId,
      }),
    ).not.toBeNull();
    expect(
      await f.t.run(({ db }) =>
        db.query("reviewInvitationOperations").collect(),
      ),
    ).toHaveLength(3);
  });
  it("GA requires explicit separate confirmation, a new epoch and a fresh invitation; removing pilot fields is not GA", async () => {
    const f = await ready(),
      r = await request(f);
    await expect(
      f.t.mutation(internal.reviewInvitationOperations.establish, {
        mode: "general",
        confirmed: true,
      }),
    ).rejects.toThrow(/Separate general/);
    await rotate(f, "general");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    await f.t.mutation(api.reviewInvitationPreferences.activate, {
      sessionToken: "owner",
      confirmed: true,
      expectedReplyTo: "business@example.test",
      replyToConfirmed: true,
    });
    const fresh = await request(f, f.nextJob);
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: fresh.requestId,
      }),
    ).not.toBeNull();
  });
  it("global send OFF and policy OFF cannot grant a fresh owner generation or dispatch", async () => {
    const f = await ready(),
      r = await request(f),
      p = provider();
    vi.stubEnv("SCRUB_REVIEW_SEND_ENABLED", "false");
    await expect(
      f.t.mutation(api.reviewInvitationPreferences.activate, {
        sessionToken: "owner",
        confirmed: true,
        expectedReplyTo: "business@example.test",
        replyToConfirmed: true,
      }),
    ).rejects.toThrow("sender_setup_required");
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    expect(p.posts()).toBe(0);
    vi.stubEnv("SCRUB_REVIEW_SEND_ENABLED", "true");
    vi.stubEnv("SCRUB_REVIEW_POLICY_VERSION", "");
    expect(
      (await f.t.query(api.reviewRequests.dashboard, { sessionToken: "owner" }))
        .operationalReady,
    ).toBe(false);
  });
  it("business reply contact changes fence final dispatch; no SCRUB or private-owner fallback", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    await f.t.run(({ db }) =>
      db.patch(f.company, { contactEmail: "different@example.test" }),
    );
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
        requestId: r.requestId,
        claim: c!.claim,
      }),
    ).toBe(false);
    expect((await row(f, r.requestId)).failureReason).toBe(
      "business_reply_to_required",
    );
    await f.t.run(({ db }) => db.patch(f.company, { contactEmail: undefined }));
    const d = await f.t.query(api.reviewRequests.dashboard, {
      sessionToken: "owner",
    });
    expect(d.businessReplyTo).toBeNull();
    expect(d.deliveryBlocker).toBe("business_reply_to_required");
  });
  it.each([
    "safe@example.test\r\nBcc:other@example.test",
    "Safe <safe@example.test>",
    "a@example.test,b@example.test",
  ])("rejects unsafe business Reply-To %j", async (contactEmail) => {
    const f = await ready();
    await f.t.run(({ db }) => db.patch(f.company, { contactEmail }));
    await expect(
      f.t.mutation(api.reviewInvitationPreferences.activate, {
        sessionToken: "owner",
        confirmed: true,
        expectedReplyTo: contactEmail,
        replyToConfirmed: true,
      }),
    ).rejects.toThrow(/Reply-To/);
  });
});

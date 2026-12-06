import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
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
function signed(kind: string, data: any, id = "evt_1") {
  const payload = JSON.stringify({
      type: kind,
      created_at: new Date().toISOString(),
      data,
    }),
    timestamp = String(Math.floor(Date.now() / 1000));
  const signature =
    "v1," +
    crypto
      .createHmac("sha256", Buffer.alloc(32, 7))
      .update(id + "." + timestamp + "." + payload)
      .digest("base64");
  return { payload, id, timestamp, signature };
}
describe("review invitation safety", () => {
  it("records affirmative permission only from the customer; separates tenant and consent contexts", async () => {
    const f = await seed();
    expect(
      await f.t.query(api.reviewInvitationPreferences.preferences, {
        sessionToken: "client",
        clientUserId: f.client,
      }),
    ).toEqual([
      {
        companyId: f.company,
        companyName: "Cleaning Co",
        granted: false,
        suppressed: false,
      },
    ]);
    for (const args of [
      {
        sessionToken: "owner",
        clientUserId: f.client,
        companyId: f.company,
        granted: true,
      },
      {
        sessionToken: "client",
        clientUserId: f.client,
        companyId: f.otherCompany,
        granted: true,
      },
    ])
      await expect(
        f.t.mutation(api.reviewInvitationPreferences.setPreference, args),
      ).rejects.toThrow();
    await f.t.mutation(api.reviewInvitationPreferences.setPreference, {
      sessionToken: "client",
      clientUserId: f.client,
      companyId: f.company,
      granted: true,
    });
    const events = await f.t.run(({ db }) =>
      db.query("reviewInvitationPreferenceEvents").collect(),
    );
    expect(events[0]).toMatchObject({
      source: "portal",
      version: "review-invitations-v1",
      granted: true,
    });
    expect(
      await f.t.run(({ db }) => db.query("clientFeedback").collect()),
    ).toEqual([]);
  });
  it("requires activation and affirmative preference before manual Send", async () => {
    const f = await seed();
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "owner",
      enabled: true,
    });
    await expect(request(f)).rejects.toThrow(/activation/);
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
    await expect(request(f)).rejects.toThrow(/permission/);
    expect(
      (await f.t.query(api.reviewRequests.dashboard, { sessionToken: "owner" }))
        .enabled,
    ).toBe(false);
  });
  it("claims once concurrently, freezes compliant content and never marks acceptance as delivered", async () => {
    const f = await ready(),
      r = await request(f);
    const claims = await Promise.all([
      f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
      f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const c = claims.find(Boolean)!;
    expect(c.payload.text).toContain("Optional promotional");
    expect(c.payload.text).toContain("Synthetic verified postal address");
    expect(c.payload.text).toContain("unsubscribe?t=");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
        requestId: r.requestId,
        claim: c.claim,
      }),
    ).toBe(true);
    await f.t.mutation(internal.reviewInvitationDelivery.finish, {
      requestId: r.requestId,
      claim: c.claim,
      outcome: { status: "provider_accepted", providerMessageId: "m1" },
    });
    expect((await row(f, r.requestId)).status).toBe("accepted");
    expect((await row(f, r.requestId)).deliveredAt).toBeUndefined();
  });
  it.each(["revoked", "cancelled", "reviewed", "disabled"])(
    "rechecks %s immediately before external dispatch",
    async (change) => {
      const f = await ready(),
        r = await request(f);
      const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      });
      if (change === "revoked")
        await f.t.mutation(api.reviewInvitationPreferences.setPreference, {
          sessionToken: "client",
          clientUserId: f.client,
          companyId: f.company,
          granted: false,
        });
      if (change === "cancelled")
        await f.t.mutation(api.reviewRequests.cancel, {
          sessionToken: "owner",
          requestId: r.requestId,
        });
      if (change === "reviewed")
        await f.t.mutation(api.reviews.submitService, {
          sessionToken: "client",
          clientUserId: f.client,
          jobId: f.job,
          rating: 3,
        });
      if (change === "disabled")
        await f.t.mutation(api.reviews.setCollectionEnabled, {
          sessionToken: "owner",
          enabled: false,
        });
      expect(
        await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
          requestId: r.requestId,
          claim: c!.claim,
        }),
      ).toBe(false);
    },
  );
  it("keeps the same frozen payload/key after an uncertain result, bounded by 23h", async () => {
    const f = await ready(),
      r = await request(f);
    let c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
      requestId: r.requestId,
      claim: c!.claim,
    });
    await f.t.mutation(internal.reviewInvitationDelivery.finish, {
      requestId: r.requestId,
      claim: c!.claim,
      outcome: { status: "unknown", category: "provider_uncertain" },
    });
    const next = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    expect(next!.payload).toEqual(c!.payload);
    expect(next!.key).toBe(c!.key);
    await f.t.run(({ db }) =>
      db.patch(r.requestId, {
        status: "unknown",
        leaseUntil: undefined,
        firstAttemptAt: Date.now() - 23 * 3600000,
      }),
    );
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    expect((await row(f, r.requestId)).failureReason).toBe(
      "retry_window_expired",
    );
  });
  it("uses verified sender and provider suppressions; fake provider response loss is idempotent", async () => {
    const f = await ready(),
      r = await request(f),
      p = provider({ lost: true });
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    expect((await row(f, r.requestId)).status).toBe("unknown");
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    expect(p.posts()).toBe(2);
    expect(new Set(p.keys).size).toBe(1);
    expect((await row(f, r.requestId)).status).toBe("accepted");
  });
  it.each([
    { domainBad: true },
    { suppressed: true },
    { contactUnsubscribed: true },
  ])("fails closed on provider preflight %j", async (options) => {
    const f = await ready(),
      r = await request(f),
      p = provider(options);
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    expect(p.posts()).toBe(0);
    expect((await row(f, r.requestId)).status).toBe(
      options.domainBad ? "failed" : "suppressed",
    );
  });
  it("verifies raw signatures and deduplicates suppression events without storing message content", async () => {
    const f = await ready();
    const event = signed("email.complained", {
      email_id: "external_message",
      to: ["client@test.dev"],
      subject: "private content",
    });
    expect(
      await f.t.action(internal.reviewInvitationActions.webhook, {
        ...event,
        signature: "v1,invalid",
      }),
    ).toBe(false);
    expect(
      await f.t.action(internal.reviewInvitationActions.webhook, event),
    ).toBe(true);
    await f.t.action(internal.reviewInvitationActions.webhook, event);
    expect(
      await f.t.run(({ db }) => db.query("reviewInvitationEvents").collect()),
    ).toHaveLength(1);
    const rows = await f.t.run(({ db }) =>
      db.query("reviewInvitationEvents").collect(),
    );
    expect(JSON.stringify(rows)).not.toContain("private content");
    await expect(request(f)).rejects.toThrow(/suppressed/);
  });
  it.each(["email.bounced", "email.complained", "email.suppressed"])(
    "keeps %s authoritative over out-of-order delivered events",
    async (kind) => {
      const f = await ready(),
        r = await request(f),
        p = provider();
      await f.t.action(internal.reviewInvitationActions.send, {
        requestId: r.requestId,
      });
      await f.t.action(
        internal.reviewInvitationActions.webhook,
        signed(
          kind,
          { email_id: "message_1", to: ["client@test.dev"] },
          "deny",
        ),
      );
      await f.t.action(
        internal.reviewInvitationActions.webhook,
        signed(
          "email.delivered",
          { email_id: "message_1", to: ["client@test.dev"] },
          "delivery",
        ),
      );
      expect((await row(f, r.requestId)).status).toBe("suppressed");
      expect(p.posts()).toBe(1);
    },
  );
  it("supports permanent no-login unsubscribe and rejects replayed old activation records", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    const token = new URL(c!.payload.unsubscribeUrl).searchParams.get("t")!;
    await f.t.mutation(internal.reviewInvitationPreferences.unsubscribe, {
      token,
    });
    await f.t.mutation(internal.reviewInvitationPreferences.unsubscribe, {
      token,
    });
    expect(
      (
        await f.t.query(api.reviewInvitationPreferences.preferences, {
          sessionToken: "client",
          clientUserId: f.client,
        })
      )[0].granted,
    ).toBe(false);
    await f.t.mutation(api.reviewInvitationPreferences.activate, {
      sessionToken: "owner",
      confirmed: true,
      expectedReplyTo: "business@example.test",
      replyToConfirmed: true,
    });
    await f.t.run(({ db }) =>
      db.patch(r.requestId, { status: "scheduled", leaseUntil: undefined }),
    );
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    expect((await row(f, r.requestId)).failureReason).toBe("old_activation");
  });
  it("processes provider contact unsubscribe globally without inferring resubscription", async () => {
    const f = await ready();
    await f.t.action(
      internal.reviewInvitationActions.webhook,
      signed("contact.updated", {
        email: "client@test.dev",
        unsubscribed: true,
      }),
    );
    await f.t.action(
      internal.reviewInvitationActions.webhook,
      signed(
        "contact.updated",
        { email: "client@test.dev", unsubscribed: false },
        "later",
      ),
    );
    expect(
      (
        await f.t.query(api.reviewInvitationPreferences.preferences, {
          sessionToken: "client",
          clientUserId: f.client,
        })
      )[0].suppressed,
    ).toBe(true);
  });
  it("records late acceptance after in-flight cancellation accurately but prohibits another attempt", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
      requestId: r.requestId,
      claim: c!.claim,
    });
    await f.t.mutation(api.reviewRequests.cancel, {
      sessionToken: "owner",
      requestId: r.requestId,
    });
    await f.t.mutation(internal.reviewInvitationDelivery.finish, {
      requestId: r.requestId,
      claim: c!.claim,
      outcome: { status: "provider_accepted", providerMessageId: "late" },
    });
    expect((await row(f, r.requestId)).status).toBe("accepted");
    expect((await row(f, r.requestId)).cancelRequested).toBe(true);
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
  });
});
describe("recovery boundaries", () => {
  it("does not revive pending requests after revoke then re-opt-in", async () => {
    const f = await ready(),
      r = await request(f);
    await f.t.mutation(api.reviewInvitationPreferences.setPreference, {
      sessionToken: "client",
      clientUserId: f.client,
      companyId: f.company,
      granted: false,
    });
    await f.t.mutation(api.reviewInvitationPreferences.setPreference, {
      sessionToken: "client",
      clientUserId: f.client,
      companyId: f.company,
      granted: true,
    });
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    expect((await row(f, r.requestId)).failureReason).toBe(
      "permission_required",
    );
  });
  it("sends only once across concurrent actions", async () => {
    const f = await ready(),
      r = await request(f),
      p = provider();
    await Promise.all([
      f.t.action(internal.reviewInvitationActions.send, {
        requestId: r.requestId,
      }),
      f.t.action(internal.reviewInvitationActions.send, {
        requestId: r.requestId,
      }),
    ]);
    expect(p.posts()).toBe(1);
  });
  it("reconciles delivery received before action finish and ignores engagement", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
      requestId: r.requestId,
      claim: c!.claim,
    });
    await f.t.action(
      internal.reviewInvitationActions.webhook,
      signed("email.delivered", { email_id: "early", to: ["client@test.dev"] }),
    );
    await f.t.mutation(internal.reviewInvitationDelivery.finish, {
      requestId: r.requestId,
      claim: c!.claim,
      outcome: { status: "provider_accepted", providerMessageId: "early" },
    });
    expect((await row(f, r.requestId)).status).toBe("delivered");
    await f.t.action(
      internal.reviewInvitationActions.webhook,
      signed(
        "email.opened",
        { email_id: "early", to: ["client@test.dev"] },
        "open",
      ),
    );
    expect(
      await f.t.run(({ db }) => db.query("reviewInvitationEvents").collect()),
    ).toHaveLength(1);
  });
  it("recovers an expired lease without granting the old claim authority", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    await f.t.run(({ db }) =>
      db.patch(r.requestId, { leaseUntil: Date.now() - 1 }),
    );
    await f.t.mutation(internal.reviewInvitationDelivery.recover, {
      requestId: r.requestId,
    });
    const next = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    expect(next!.key).toBe(c!.key);
    expect(next!.payload).toEqual(c!.payload);
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
        requestId: r.requestId,
        claim: c!.claim,
      }),
    ).toBe(false);
  });
  it("does not authorize old Phase 3A records even after activation and current permission", async () => {
    const f = await ready(),
      r = await request(f);
    await f.t.run(({ db }) =>
      db.patch(r.requestId, {
        deliveryActivation: undefined,
        failureReason: "communication_foundation_required",
        status: "failed",
      }),
    );
    const p = provider();
    await f.t.action(internal.reviewInvitationActions.send, {
      requestId: r.requestId,
    });
    expect(p.fake).not.toHaveBeenCalled();
    expect((await row(f, r.requestId)).status).toBe("failed");
  });
  it("fails closed on missing sender setup and changed frozen postal identity", async () => {
    const f = await ready(),
      r = await request(f);
    vi.stubEnv("SCRUB_REVIEW_SEND_ENABLED", "false");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    vi.stubEnv("SCRUB_REVIEW_SEND_ENABLED", "true");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      }),
    ).toBeNull();
    const fresh = await request(f, f.nextJob);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: fresh.requestId,
    });
    vi.stubEnv("SCRUB_REVIEW_POSTAL_ADDRESS", "Changed address");
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.authorize, {
        requestId: fresh.requestId,
        claim: c!.claim,
      }),
    ).toBe(false);
  });
  it("keeps unsubscribe operational after token pepper rotation", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    const token = new URL(c!.payload.unsubscribeUrl).searchParams.get("t")!;
    vi.stubEnv("TOKEN_PEPPER", "rotated-test-pepper");
    await f.t.mutation(internal.reviewInvitationPreferences.unsubscribe, {
      token,
    });
    expect(
      (
        await f.t.run(({ db }) =>
          db.query("reviewInvitationPreferences").collect(),
        )
      )[0].granted,
    ).toBe(false);
  });
  it("rejects altered raw payloads and stale signed headers", async () => {
    const f = await ready();
    const event = signed("email.bounced", {
      email_id: "m",
      to: ["client@test.dev"],
    });
    expect(
      await f.t.action(internal.reviewInvitationActions.webhook, {
        ...event,
        payload: event.payload + " ",
      }),
    ).toBe(false);
    const timestamp = String(Number(event.timestamp) - 600),
      signature =
        "v1," +
        crypto
          .createHmac("sha256", Buffer.alloc(32, 7))
          .update(event.id + "." + timestamp + "." + event.payload)
          .digest("base64");
    expect(
      await f.t.action(internal.reviewInvitationActions.webhook, {
        ...event,
        timestamp,
        signature,
      }),
    ).toBe(false);
  });
  it("offers scanner-safe GET and unauthenticated POST unsubscribe via existing HTTP router", async () => {
    const f = await ready(),
      r = await request(f);
    const c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
      requestId: r.requestId,
    });
    const token = new URL(c!.payload.unsubscribeUrl).searchParams.get("t")!;
    const get = await f.t.fetch(
      "/review-invitations/unsubscribe?t=" + token + "&lang=es",
    );
    expect(get.status).toBe(200);
    expect(await get.text()).toContain("Cancelar invitaciones");
    expect(
      (
        await f.t.run(({ db }) =>
          db.query("reviewInvitationPreferences").collect(),
        )
      )[0].granted,
    ).toBe(true);
    const post = await f.t.fetch("/review-invitations/unsubscribe?t=" + token, {
      method: "POST",
      body: "List-Unsubscribe=One-Click",
    });
    expect(post.status).toBe(200);
    expect(
      (
        await f.t.run(({ db }) =>
          db.query("reviewInvitationPreferences").collect(),
        )
      )[0].granted,
    ).toBe(false);
  });
  it("rejects invalid signatures at HTTP boundary", async () => {
    const f = await ready();
    const r = await f.t.fetch("/review-invitations/events", {
      method: "POST",
      body: "{}",
      headers: {
        "svix-id": "event",
        "svix-timestamp": String(Date.now() / 1000),
        "svix-signature": "v1,bad",
      },
    });
    expect(r.status).toBe(400);
    expect(
      await f.t.run(({ db }) => db.query("reviewInvitationEvents").collect()),
    ).toEqual([]);
  });
});
import { scheduleApprovedReviewRequest } from "../reviewRequestEligibility";
describe("activation and shared mailbox protections", () => {
  it("requires future owner approval and current permission for automatic requests, and disable fences them", async () => {
    const f = await ready();
    await f.t.mutation(api.reviewRequests.saveSettings, {
      sessionToken: "owner",
      enabled: true,
      delayHours: 24,
    });
    await f.t.run(async (ctx) => {
      await ctx.db.patch(f.job, { approvedAt: Date.now() });
      await scheduleApprovedReviewRequest(ctx, f.job);
    });
    const [r] = await f.t.run(({ db }) => db.query("reviewRequests").collect());
    expect(r.deliveryActivation).toBeTruthy();
    expect(r.permissionRevision).toBeTruthy();
    expect(r.scheduledAt).toBe(Date.now() + 24 * 3600000);
    await f.t.mutation(api.reviewRequests.saveSettings, {
      sessionToken: "owner",
      enabled: false,
      delayHours: 24,
    });
    await f.t.run(({ db }) => db.patch(r._id, { scheduledAt: Date.now() }));
    expect(
      await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r._id,
      }),
    ).toBeNull();
    expect((await row(f, r._id)).failureReason).toBe("automation_disabled");
  });
  it("retains old unsent cooldown reservations rather than releasing or marking them contacted", async () => {
    const f = await ready(),
      r = await request(f);
    await f.t.run(({ db }) =>
      db.patch(r.requestId, {
        source: "automatic",
        deliveryActivation: undefined,
        status: "failed",
        failureReason: "communication_foundation_required",
      }),
    );
    await f.t.mutation(api.reviewRequests.saveSettings, {
      sessionToken: "owner",
      enabled: true,
      delayHours: 24,
    });
    await f.t.run(async (ctx) => {
      await ctx.db.patch(f.nextJob, { approvedAt: Date.now() });
      await scheduleApprovedReviewRequest(ctx, f.nextJob);
    });
    const records = await f.t.run(({ db }) =>
      db.query("reviewRequests").collect(),
    );
    expect(records).toHaveLength(1);
    expect(records[0].sentAt).toBeUndefined();
    expect(records[0].status).toBe("failed");
  });
  it("scopes unsubscribe to a company across relationships, while provider suppression applies globally", async () => {
    const f = await ready();
    await f.t.run(({ db }) =>
      db.patch(f.foreignRelationship, { clientUserId: f.client }),
    );
    await f.t.mutation(api.reviewInvitationPreferences.setPreference, {
      sessionToken: "client",
      clientUserId: f.client,
      companyId: f.otherCompany,
      granted: true,
    });
    const r = await request(f),
      c = await f.t.mutation(internal.reviewInvitationDelivery.claim, {
        requestId: r.requestId,
      });
    await f.t.mutation(internal.reviewInvitationPreferences.unsubscribe, {
      token: new URL(c!.payload.unsubscribeUrl).searchParams.get("t")!,
    });
    let prefs = await f.t.query(api.reviewInvitationPreferences.preferences, {
      sessionToken: "client",
      clientUserId: f.client,
    });
    expect(prefs.find((p) => p.companyId === f.company)?.granted).toBe(false);
    expect(prefs.find((p) => p.companyId === f.otherCompany)?.granted).toBe(
      true,
    );
    await f.t.action(
      internal.reviewInvitationActions.webhook,
      signed("email.complained", {
        email_id: "global",
        to: ["client@test.dev"],
      }),
    );
    prefs = await f.t.query(api.reviewInvitationPreferences.preferences, {
      sessionToken: "client",
      clientUserId: f.client,
    });
    expect(prefs.every((p) => p.suppressed)).toBe(true);
  });
  it("deduplicates concurrent valid provider webhook deliveries", async () => {
    const f = await ready();
    const event = signed("email.bounced", {
      email_id: "concurrent",
      to: ["client@test.dev"],
    });
    await Promise.all([
      f.t.action(internal.reviewInvitationActions.webhook, event),
      f.t.action(internal.reviewInvitationActions.webhook, event),
    ]);
    expect(
      await f.t.run(({ db }) => db.query("reviewInvitationEvents").collect()),
    ).toHaveLength(1);
    expect(
      await f.t.run(({ db }) =>
        db.query("reviewInvitationSuppressions").collect(),
      ),
    ).toHaveLength(1);
  });
});
describe("bounded owner recovery queue", () => {
  it("rate limits recovery requests without changing the provider identity or releasing old rows", async () => {
    const f = await ready(),
      r = await request(f);
    await f.t.run(({ db }) =>
      db.patch(r.requestId, {
        status: "failed",
        failureReason: "sender_or_suppression_setup_required",
      }),
    );
    const before = await row(f, r.requestId);
    for (let i = 0; i < 20; i++)
      await f.t.mutation(api.reviewRequests.retry, {
        sessionToken: "owner",
        requestId: r.requestId,
        confirmed: true,
      });
    await expect(
      f.t.mutation(api.reviewRequests.retry, {
        sessionToken: "owner",
        requestId: r.requestId,
        confirmed: true,
      }),
    ).rejects.toThrow(/Rate limit/);
    const after = await row(f, r.requestId);
    expect(after.providerIdempotencyKey).toBe(before.providerIdempotencyKey);
    expect(after.attempts).toBeUndefined();
  });
});

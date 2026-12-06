import { describe, it, expect, vi, afterEach } from "vitest";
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
async function enable(f: Awaited<ReturnType<typeof seed>>) {
  return (
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "owner",
      enabled: true,
    })
  ).publicId!;
}
const publicInput = {
  rating: 5,
  contactName: "Reviewer",
  comment: "Great service",
  browserKey: "b".repeat(32),
  submissionKey: "c".repeat(32),
};
const consent = { publicationConsent: true, publicDisplayName: "A. Customer" };
afterEach(() => vi.unstubAllEnvs());
describe("universal reviews", () => {
  it("provisions lazily, idempotently, concurrently and independently of site publication/name/slug", async () => {
    const f = await seed();
    expect(
      await f.t.query(api.reviews.getCollection, { sessionToken: "owner" }),
    ).toEqual({ publicId: null, enabled: false, eligible: true });
    expect(
      await f.t.run(({ db }) => db.query("companyReviewLinks").collect()),
    ).toEqual([]);
    const links = await Promise.all([enable(f), enable(f), enable(f)]);
    expect(new Set(links).size).toBe(1);
    expect(links[0]).toMatch(/^[a-f0-9]{40}$/);
    await f.t.run(async ({ db }) => {
      await db.patch(f.company, { name: "Renamed" });
      await db.patch(f.site, { slug: "renamed-co", brandName: "New Brand" });
    });
    expect(await enable(f)).toBe(links[0]);
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId: links[0] }),
    ).toMatchObject({ companyName: "New Brand", companyLogoUrl: null });
    const link = await f.t.query(api.reviews.getPublicCompany, {
      publicId: links[0],
    });
    expect(Object.keys(link!).sort()).toEqual([
      "companyLogoUrl",
      "companyName",
      "refreshAt",
    ]);
  });
  it("preserves disabled IDs and request links; deleted companies do not release identifiers", async () => {
    const f = await seed();
    const publicId = await enable(f);
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "owner",
      enabled: false,
    });
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId }),
    ).toBeNull();
    await expect(
      f.t.mutation(api.reviews.submitPublic, { ...publicInput, publicId }),
    ).rejects.toThrow(/unavailable/);
    expect(
      await f.t.query(api.queries.clientRequests.getClientPortalByToken, {
        token: "a".repeat(40),
      }),
    ).toMatchObject({ companyName: "Cleaning Brand" });
    expect(await enable(f)).toBe(publicId);
    await f.t.run(({ db }) => db.delete(f.company));
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId }),
    ).toBeNull();
    expect(
      (await f.t.run(({ db }) => db.query("companyReviewLinks").collect()))[0]
        .publicId,
    ).toBe(publicId);
  });
  it.each(["canceled", "paused", "unpaid"])(
    "rejects ineligible %s subscriptions without rotating the identifier",
    async (status) => {
      const f = await seed();
      const publicId = await enable(f);
      await f.t.run(({ db }) =>
        db.patch(f.company, { subscriptionStatus: status }),
      );
      expect(
        await f.t.query(api.reviews.getPublicCompany, { publicId }),
      ).toBeNull();
      await expect(
        f.t.mutation(api.reviews.submitPublic, { ...publicInput, publicId }),
      ).rejects.toThrow(/unavailable/);
      await expect(enable(f)).rejects.toThrow(/unavailable/);
      expect(
        (await f.t.query(api.reviews.getCollection, { sessionToken: "owner" }))
          .publicId,
      ).toBe(publicId);
    },
  );
  it("follows canonical enforced unresolved/grace/complimentary entitlement decisions", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    const f = await seed();
    const publicId = await enable(f);
    await f.t.run(({ db }) =>
      db.patch(f.company, { subscriptionIdentityState: "unresolved" }),
    );
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId }),
    ).toBeNull();
    await f.t.run(({ db }) =>
      db.patch(f.company, {
        subscriptionIdentityState: "verified",
        subscriptionStatus: "past_due",
        subscriptionDelinquencyStartedAt: Date.now(),
      }),
    );
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId }),
    ).not.toBeNull();
    await f.t.run(({ db }) =>
      db.patch(f.company, {
        subscriptionDelinquencyStartedAt: Date.now() - 4 * 86400000,
      }),
    );
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId }),
    ).toBeNull();
  });
  it("requires owner authority and keeps company configuration isolated", async () => {
    const f = await seed();
    await expect(
      f.t.mutation(api.reviews.setCollectionEnabled, {
        sessionToken: "manager",
        enabled: true,
      }),
    ).rejects.toThrow(/Owner session/);
    await expect(
      f.t.query(api.reviews.getCollection, { sessionToken: "bad" }),
    ).rejects.toThrow();
    const a = await enable(f);
    const b = await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "foreign",
      enabled: true,
    });
    expect(a).not.toBe(b.publicId);
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "foreign",
      enabled: false,
    });
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId: a }),
    ).not.toBeNull();
  });
  it("keeps public reviews private/unverified, retries idempotent, and company publication unified", async () => {
    const f = await seed();
    const publicId = await enable(f);
    await Promise.all(
      [1, 2, 3].map(() =>
        f.t.mutation(api.reviews.submitPublic, { ...publicInput, publicId }),
      ),
    );
    let rows = await f.t.run(({ db }) => db.query("clientFeedback").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "company_link",
      companyId: f.company,
      verification: "unverified",
      publicationConsent: false,
    });
    expect(rows[0].jobId).toBeUndefined();
    expect(rows[0].authenticatedClientUserId).toBeUndefined();
    expect(rows[0].clientRequestId).toBeUndefined();
    await expect(
      f.t.mutation(api.mutations.clientRequests.toggleFeedbackFeaturedOnSite, {
        userId: f.owner,
        sessionToken: "owner",
        feedbackId: rows[0]._id,
        featured: true,
      }),
    ).rejects.toThrow(/consent/);
    await f.t.mutation(api.reviews.submitPublic, {
      ...publicInput,
      ...consent,
      publicId,
      comment: "Consented feedback",
      submissionKey: "d".repeat(32),
    });
    rows = await f.t.run(({ db }) => db.query("clientFeedback").collect());
    const review = rows.find((r) => r.publicationConsent)!;
    expect(review.publicationConsentVersion).toBe("testimonial-v1");
    await f.t.run(({ db }) => db.patch(f.site, { isPublished: true }));
    await f.t.mutation(
      api.mutations.clientRequests.toggleFeedbackFeaturedOnSite,
      {
        userId: f.owner,
        sessionToken: "owner",
        feedbackId: review._id,
        featured: true,
      },
    );
    expect(
      (
        await f.t.query(api.queries.companySites.getReviewedFeedbackBySlug, {
          slug: "cleaning-co",
        })
      ).map((r) => r.id),
    ).toEqual([review._id]);
    expect(
      (
        await f.t.query(api.queries.companySites.getPreviewContent, {
          sessionToken: "owner",
          includeAddOns: false,
          includeReviews: true,
        })
      ).reviews.map((r) => r.id),
    ).toEqual([review._id]);
    const inbox = await f.t.query(
      api.queries.clientRequests.listClientFeedback,
      { userId: f.owner, sessionToken: "owner", source: "company_link" },
    );
    expect(inbox).toHaveLength(2);
    await expect(
      f.t.mutation(api.mutations.clientRequests.toggleFeedbackFeaturedOnSite, {
        userId: f.foreignOwner,
        sessionToken: "foreign",
        feedbackId: review._id,
        featured: false,
      }),
    ).rejects.toThrow(/Access denied/);
    await f.t.mutation(
      api.mutations.clientRequests.toggleFeedbackFeaturedOnSite,
      {
        userId: f.owner,
        sessionToken: "owner",
        feedbackId: review._id,
        featured: false,
      },
    );
    expect(
      await f.t.query(api.queries.companySites.getReviewedFeedbackBySlug, {
        slug: "cleaning-co",
      }),
    ).toEqual([]);
  });
  it("scopes throttling per browser, rejects duplicate content and honeypot spam", async () => {
    const f = await seed();
    const publicId = await enable(f);
    for (let i = 0; i < 3; i++)
      await f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        comment: "Different " + i,
        submissionKey: String(i).repeat(32),
      });
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        submissionKey: "e".repeat(32),
      }),
    ).rejects.toThrow(/Rate limit/);
    await f.t.mutation(api.reviews.submitPublic, {
      ...publicInput,
      publicId,
      browserKey: "f".repeat(32),
      submissionKey: "e".repeat(32),
    });
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        browserKey: "1".repeat(32),
        submissionKey: "5".repeat(32),
      }),
    ).rejects.toThrow(/already/);
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        website: "spam",
        browserKey: "3".repeat(32),
        submissionKey: "4".repeat(32),
      }),
    ).rejects.toThrow(/Invalid/);
  });
  it.each([
    { rating: 0 },
    { rating: 5.5 },
    { rating: NaN },
    { comment: "x".repeat(1001) },
    { contactName: " " },
    { contactEmail: "bad" },
    { publicationConsent: true },
    { ...consent, publicDisplayName: "email@test.dev" },
    { ...consent, publicDisplayName: "555 123 4567" },
    { browserKey: "invalid" },
    { submissionKey: "invalid" },
  ])("rejects malformed public input %j", async (fields) => {
    const f = await seed();
    const publicId = await enable(f);
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        ...fields,
      }),
    ).rejects.toThrow();
    expect(
      await f.t.run(({ db }) => db.query("clientFeedback").collect()),
    ).toEqual([]);
  });
  it.each(["", "not-an-id", "z".repeat(40), "a".repeat(1000)])(
    "rejects invalid identifiers %s",
    async (publicId) => {
      const f = await seed();
      expect(
        await f.t.query(api.reviews.getPublicCompany, { publicId }),
      ).toBeNull();
      await expect(
        f.t.mutation(api.reviews.submitPublic, { ...publicInput, publicId }),
      ).rejects.toThrow();
    },
  );
  it("authenticates approved-service attribution, prevents concurrent duplicates, and allows distinct occurrences", async () => {
    const f = await seed();
    const args = {
      clientUserId: f.client,
      sessionToken: "client",
      jobId: f.job,
      rating: 4,
      ...consent,
    };
    expect(
      (
        await f.t.query(api.queries.clientPortal.getClientServices, {
          clientUserId: f.client,
          sessionToken: "client",
        })
      ).recent[0].reviewAvailable,
    ).toBe(true);
    await Promise.all(
      [1, 2, 3].map(() => f.t.mutation(api.reviews.submitService, args)),
    );
    await f.t.mutation(api.reviews.submitService, {
      ...args,
      jobId: f.nextJob,
    });
    const rows = await f.t.run(({ db }) =>
      db.query("clientFeedback").collect(),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      companyId: f.company,
      source: "client_service",
      verification: "approved_service",
      authenticatedClientUserId: f.client,
      clientRelationshipId: f.relationship,
      contactName: "Private Customer",
      contactEmail: "client@test.dev",
    });
    expect(rows[0].clientRequestId).toBeUndefined();
    const services = await f.t.query(
      api.queries.clientPortal.getClientServices,
      { clientUserId: f.client, sessionToken: "client" },
    );
    expect(
      services.recent.every((j) => j.reviewSubmitted && !j.reviewAvailable),
    ).toBe(true);
    await f.t.mutation(
      api.mutations.clientRequests.toggleFeedbackFeaturedOnSite,
      {
        userId: f.owner,
        sessionToken: "owner",
        feedbackId: rows[0]._id,
        featured: true,
      },
    );
    await f.t.run(({ db }) => db.patch(f.site, { isPublished: true }));
    expect(
      await f.t.query(api.queries.companySites.getReviewedFeedbackBySlug, {
        slug: "cleaning-co",
      }),
    ).toHaveLength(1);
  });
  it.each([
    "scheduled",
    "confirmed",
    "in_progress",
    "submitted",
    "rework_requested",
    "cancelled",
  ] as const)("rejects unfinished/ineligible %s services", async (status) => {
    const f = await seed();
    await f.t.run(({ db }) => db.patch(f.job, { status }));
    await expect(
      f.t.mutation(api.reviews.submitService, {
        clientUserId: f.client,
        sessionToken: "client",
        jobId: f.job,
        rating: 5,
      }),
    ).rejects.toThrow(/unavailable/);
  });
  it("rejects forged principals, cross-client/company, inactive relationships, moved properties and missing approval evidence", async () => {
    const f = await seed();
    const args = {
      clientUserId: f.client,
      sessionToken: "client",
      jobId: f.job,
      rating: 5,
    };
    await expect(
      f.t.mutation(api.reviews.submitService, {
        ...args,
        clientUserId: f.stranger,
      }),
    ).rejects.toThrow(/does not match/);
    await expect(
      f.t.mutation(api.reviews.submitService, {
        ...args,
        clientUserId: f.stranger,
        sessionToken: "stranger",
      }),
    ).rejects.toThrow(/unavailable/);
    await f.t.run(({ db }) =>
      db.patch(f.job, { clientRelationshipId: f.foreignRelationship }),
    );
    await expect(f.t.mutation(api.reviews.submitService, args)).rejects.toThrow(
      /unavailable/,
    );
    await f.t.run(async ({ db }) => {
      await db.patch(f.job, { clientRelationshipId: f.relationship });
      await db.patch(f.relationship, { status: "inactive" });
    });
    await expect(f.t.mutation(api.reviews.submitService, args)).rejects.toThrow(
      /unavailable/,
    );
    await f.t.run(async ({ db }) => {
      await db.patch(f.relationship, { status: "active" });
      await db.patch(f.property, { companyId: f.otherCompany });
    });
    await expect(f.t.mutation(api.reviews.submitService, args)).rejects.toThrow(
      /unavailable/,
    );
    await f.t.run(async ({ db }) => {
      await db.patch(f.property, { companyId: f.company });
      await db.patch(f.job, { approvedAt: undefined });
    });
    await expect(f.t.mutation(api.reviews.submitService, args)).rejects.toThrow(
      /unavailable/,
    );
  });
  it("never attributes a copied partner job, even if it has a client relationship", async () => {
    const f = await seed();
    await f.t.run(({ db }) =>
      db.patch(f.job, {
        sharedFromJobId: f.nextJob,
        sharedFromCompanyName: "Partner",
      }),
    );
    await expect(
      f.t.mutation(api.reviews.submitService, {
        clientUserId: f.client,
        sessionToken: "client",
        jobId: f.job,
        rating: 5,
      }),
    ).rejects.toThrow(/unavailable/);
    const services = await f.t.query(
      api.queries.clientPortal.getClientServices,
      { clientUserId: f.client, sessionToken: "client" },
    );
    expect(services.recent.map((j) => j._id)).not.toContain(f.job);
  });
  it("preserves mixed legacy/new selection ordering and rejects mismatched request ownership", async () => {
    const f = await seed();
    const publicId = await enable(f);
    await f.t.mutation(api.reviews.submitPublic, {
      ...publicInput,
      ...consent,
      publicId,
    });
    const ids = await f.t.run(async ({ db }) => {
      await db.patch(f.site, { isPublished: true });
      const legacy = await db.insert("clientFeedback", {
        clientRequestId: f.request,
        createdAt: Date.now() + 1,
        rating: 4,
        comment: "Legacy consent unknown",
        status: "reviewed",
        featuredOnSite: true,
      });
      const mismatch = await db.insert("clientFeedback", {
        clientRequestId: f.request,
        companyId: f.otherCompany,
        createdAt: Date.now() + 2,
        rating: 5,
        status: "reviewed",
        featuredOnSite: true,
        publicationConsent: true,
        publicationConsentAt: 1,
        publicationConsentVersion: "testimonial-v1",
        publicationScope: "company_controlled_testimonial_displays",
        publicDisplayName: "No leak",
      });
      return { legacy, mismatch };
    });
    const rows = await f.t.query(
      api.queries.clientRequests.listClientFeedback,
      { userId: f.owner, sessionToken: "owner" },
    );
    expect(rows.map((r) => r._id)).toContain(ids.legacy);
    expect(rows.map((r) => r._id)).not.toContain(ids.mismatch);
    expect(
      (
        await f.t.query(api.queries.clientRequests.listClientFeedback, {
          userId: f.owner,
          sessionToken: "owner",
          source: "legacy",
        })
      ).map((r) => r._id),
    ).toEqual([ids.legacy]);
    expect(
      await f.t.query(api.queries.companySites.getReviewedFeedbackBySlug, {
        slug: "cleaning-co",
      }),
    ).toEqual([]);
    expect(
      (await f.t.run(({ db }) => db.get(ids.legacy)))?.featuredOnSite,
    ).toBe(true);
  });
  it("respects request-specific provenance and does not infer verification", async () => {
    const f = await seed();
    await f.t.mutation(
      api.mutations.clientRequests.submitClientFeedbackByToken,
      { token: "a".repeat(40), rating: 4 },
    );
    const rows = await f.t.query(
      api.queries.clientRequests.listClientFeedback,
      { userId: f.owner, sessionToken: "owner", source: "request_link" },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "request_link",
      verification: "unverified",
      clientRequestId: f.request,
    });
  });
  it("does not treat forged company/verification arguments as authoritative", async () => {
    const f = await seed();
    const publicId = await enable(f);
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        companyId: f.otherCompany,
      } as any),
    ).rejects.toThrow();
    await expect(
      f.t.mutation(api.reviews.submitService, {
        clientUserId: f.client,
        sessionToken: "client",
        jobId: f.job,
        rating: 5,
        verification: "approved_service",
      } as any),
    ).rejects.toThrow();
  });
  it("excludes copied sharedJobs records even when legacy copy markers are absent", async () => {
    const f = await seed();
    await f.t.run(({ db }) =>
      db.insert("sharedJobs", {
        originalJobId: f.nextJob,
        copiedJobId: f.job,
        fromCompanyId: f.company,
        toCompanyId: f.otherCompany,
        sharePackage: false,
        status: "completed",
      }),
    );
    await expect(
      f.t.mutation(api.reviews.submitService, {
        clientUserId: f.client,
        sessionToken: "client",
        jobId: f.job,
        rating: 5,
      }),
    ).rejects.toThrow(/unavailable/);
    await f.t.mutation(api.reviews.submitService, {
      clientUserId: f.client,
      sessionToken: "client",
      jobId: f.nextJob,
      rating: 5,
    });
    expect(
      (await f.t.run(({ db }) => db.query("clientFeedback").collect()))[0]
        .companyId,
    ).toBe(f.company);
  });

  it("expires review throttle counters without deleting reused windows or unrelated counters", async () => {
    const f = await seed();
    const publicId = await enable(f);
    await f.t.mutation(api.reviews.submitPublic, { ...publicInput, publicId });
    const row = (
      await f.t.run(({ db }) => db.query("rateLimits").collect())
    )[0];
    await f.t.mutation(internal.reviews.cleanupReviewRate, {
      key: row.key,
      windowStart: row.windowStartMs,
    });
    expect(await f.t.run(({ db }) => db.get(row._id))).not.toBeNull();
    await f.t.run(({ db }) =>
      db.patch(row._id, { windowStartMs: row.windowStartMs + 1 }),
    );
    await f.t.mutation(internal.reviews.cleanupReviewRate, {
      key: row.key,
      windowStart: row.windowStartMs,
    });
    expect(await f.t.run(({ db }) => db.get(row._id))).not.toBeNull();
    const expired = Date.now() - 600001;
    await f.t.run(({ db }) => db.patch(row._id, { windowStartMs: expired }));
    await f.t.mutation(internal.reviews.cleanupReviewRate, {
      key: row.key,
      windowStart: expired,
    });
    expect(await f.t.run(({ db }) => db.get(row._id))).toBeNull();
  });
  it("compares retries against canonical consent and ignores unused private display names for duplicate detection", async () => {
    const f = await seed();
    const publicId = await enable(f);
    await f.t.mutation(api.reviews.submitPublic, { ...publicInput, publicId });
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        ...consent,
        publicId,
      }),
    ).rejects.toThrow(/retry/);
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...publicInput,
        publicId,
        submissionKey: "e".repeat(32),
        publicDisplayName: "Ignored private name",
      }),
    ).rejects.toThrow(/already/);
  });
  it("acknowledges an identical normalized authenticated retry without rewriting content or profile/moderation snapshots", async () => {
    const f = await seed();
    const args = {
      clientUserId: f.client,
      sessionToken: "client",
      jobId: f.job,
      rating: 4,
      comment: " Written feedback ",
      ...consent,
    };
    await f.t.mutation(api.reviews.submitService, args);
    const review = (
      await f.t.run(({ db }) => db.query("clientFeedback").collect())
    )[0];
    await f.t.run(async ({ db }) => {
      await db.patch(f.client, {
        displayName: "Changed profile",
        email: "changed@test.dev",
      });
      await db.patch(review._id, { status: "reviewed", featuredOnSite: true });
    });
    const before = await f.t.run(({ db }) => db.get(review._id));
    expect(
      await f.t.mutation(api.reviews.submitService, {
        ...args,
        comment: "Written feedback",
      }),
    ).toEqual({ ok: true });
    expect(
      await f.t.run(({ db }) => db.query("clientFeedback").collect()),
    ).toEqual([before]);
  });
  it.each([
    { rating: 1 },
    { comment: "Different content" },
    { publicationConsent: false },
    { publicDisplayName: "Different name" },
  ])(
    "rejects materially different authenticated second submissions %j",
    async (change) => {
      const f = await seed();
      const args = {
        clientUserId: f.client,
        sessionToken: "client",
        jobId: f.job,
        rating: 4,
        comment: "Original",
        ...consent,
      };
      await f.t.mutation(api.reviews.submitService, args);
      const before = await f.t.run(({ db }) =>
        db.query("clientFeedback").collect(),
      );
      await expect(
        f.t.mutation(api.reviews.submitService, { ...args, ...change }),
      ).rejects.toMatchObject({
        data: expect.stringContaining("REVIEW_ALREADY_SUBMITTED"),
      });
      expect(
        await f.t.run(({ db }) => db.query("clientFeedback").collect()),
      ).toEqual(before);
    },
  );
  it("allows one winning authenticated submission and rejects a different concurrent payload", async () => {
    const f = await seed();
    const args = {
      clientUserId: f.client,
      sessionToken: "client",
      jobId: f.job,
      rating: 4,
    };
    const results = await Promise.allSettled([
      f.t.mutation(api.reviews.submitService, {
        ...args,
        comment: "First payload",
      }),
      f.t.mutation(api.reviews.submitService, {
        ...args,
        comment: "Second payload",
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(
      (results.find((r) => r.status === "rejected") as PromiseRejectedResult)
        .reason,
    ).toMatchObject({
      data: expect.stringContaining("REVIEW_ALREADY_SUBMITTED"),
    });
    const rows = await f.t.run(({ db }) =>
      db.query("clientFeedback").collect(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].comment).toBe(
      results[0].status === "fulfilled" ? "First payload" : "Second payload",
    );
  });
  it("keeps uncertain public retries idempotent and recovers changed content with a new key without bypassing dedupe or throttling", async () => {
    const f = await seed();
    const publicId = await enable(f);
    const args = { ...publicInput, publicId };
    await f.t.mutation(api.reviews.submitPublic, args);
    const before = await f.t.run(({ db }) =>
      db.query("clientFeedback").collect(),
    );
    expect(await f.t.mutation(api.reviews.submitPublic, args)).toEqual({
      ok: true,
    });
    expect(
      await f.t.run(({ db }) => db.query("clientFeedback").collect()),
    ).toEqual(before);
    await expect(
      f.t.mutation(api.reviews.submitPublic, { ...args, comment: "Changed" }),
    ).rejects.toMatchObject({
      data: expect.stringContaining("REVIEW_RETRY_MISMATCH"),
    });
    await f.t.mutation(api.reviews.submitPublic, {
      ...args,
      comment: "Changed",
      submissionKey: "d".repeat(32),
    });
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...args,
        comment: "Changed",
        submissionKey: "e".repeat(32),
      }),
    ).rejects.toThrow(/already/);
    expect(
      await f.t.run(({ db }) => db.query("clientFeedback").collect()),
    ).toHaveLength(2);
    await f.t.mutation(api.reviews.submitPublic, {
      ...args,
      comment: "Third",
      submissionKey: "f".repeat(32),
    });
    await expect(
      f.t.mutation(api.reviews.submitPublic, {
        ...args,
        comment: "Fourth",
        submissionKey: "0".repeat(32),
      }),
    ).rejects.toThrow(/Rate limit/);
  });
});

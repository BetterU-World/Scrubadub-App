import { describe, it, expect, vi, afterEach } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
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
    for (const [role, token, companyId] of [
      ["owner", "owner", company],
      ["manager", "manager", company],
      ["owner", "foreign", otherCompany],
    ] as const) {
      const userId = await db.insert("users", {
        companyId,
        role,
        name: token,
        email: token + "@test.dev",
        passwordHash: "unused",
        status: "active",
      });
      await db.insert("authSessions", {
        principalType: "staff",
        userId,
        tokenHash: hashToken(token),
        version: 1,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        expiresAt: Date.now() + 600000,
        idleExpiresAt: Date.now() + 600000,
      });
    }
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
      source: "manual",
      propertySnapshot: { address: "Synthetic home" },
    });
    return { company, otherCompany, site, request };
  });
  return { t, ...ids };
}
const options = {
  sessionToken: "owner",
  enabled: true,
  theme: "light" as const,
  layout: "cards" as const,
  limit: 6,
  height: 640,
};
const published = {
  createdAt: 10,
  rating: 5,
  status: "reviewed" as const,
  featuredOnSite: true,
  comment: "Excellent work",
  publicationConsent: true,
  publicationConsentAt: 1,
  publicationConsentVersion: "testimonial-v1",
  publicationScope: "company_controlled_testimonial_displays" as const,
  publicDisplayName: "A. Customer",
};
async function activate(f: Awaited<ReturnType<typeof seed>>) {
  return (await f.t.mutation(api.testimonialDisplays.configure, options))
    .publicId!;
}
afterEach(() => vi.unstubAllEnvs());
describe("SCRUB Connect public testimonial display", () => {
  it("defaults off, never provisions in reads or disabling, and keeps collection independent", async () => {
    const f = await seed();
    expect(
      await f.t.query(api.testimonialDisplays.getConfiguration, {
        sessionToken: "owner",
      }),
    ).toMatchObject({ publicId: null, enabled: false });
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, {
        publicId: "a".repeat(40),
      }),
    ).toBeNull();
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      enabled: false,
    });
    expect(
      await f.t.run(({ db }) => db.query("companyReviewLinks").collect()),
    ).toEqual([]);
    const publicId = await activate(f);
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId }),
    ).toBeNull();
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "owner",
      enabled: true,
    });
    await f.t.mutation(api.reviews.setCollectionEnabled, {
      sessionToken: "owner",
      enabled: false,
    });
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).not.toBeNull();
  });
  it("concurrent provisioning shares one immutable locator without losing either activation", async () => {
    const f = await seed();
    const [a, b] = await Promise.all([
      f.t.mutation(api.testimonialDisplays.configure, options),
      f.t.mutation(api.reviews.setCollectionEnabled, {
        sessionToken: "owner",
        enabled: true,
      }),
    ]);
    expect(a.publicId).toBe(b.publicId);
    expect(a.publicId).toMatch(/^[a-f0-9]{40}$/);
    expect(
      await f.t.run(({ db }) => db.query("companyReviewLinks").collect()),
    ).toHaveLength(1);
    expect(
      await f.t.query(api.reviews.getPublicCompany, { publicId: a.publicId! }),
    ).not.toBeNull();
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, {
        publicId: a.publicId!,
      }),
    ).not.toBeNull();
  });
  it("survives rename, slug, microsite publication and disable/re-enable", async () => {
    const f = await seed(),
      publicId = await activate(f);
    await f.t.run(async ({ db }) => {
      await db.patch(f.company, { name: "Renamed" });
      await db.patch(f.site, { slug: "new-slug", isPublished: false });
    });
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toMatchObject({ companyName: "Renamed", companyLogoUrl: null });
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      enabled: false,
    });
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toBeNull();
    expect(await activate(f)).toBe(publicId);
  });
  it("enforces owner controls and tenant isolation", async () => {
    const f = await seed(),
      publicId = await activate(f);
    for (const sessionToken of ["manager", "invalid"]) {
      await expect(
        f.t.query(api.testimonialDisplays.getConfiguration, { sessionToken }),
      ).rejects.toThrow();
      await expect(
        f.t.mutation(api.testimonialDisplays.configure, {
          ...options,
          sessionToken,
        }),
      ).rejects.toThrow();
    }
    expect(
      await f.t.query(api.testimonialDisplays.getConfiguration, {
        sessionToken: "foreign",
      }),
    ).toMatchObject({ publicId: null, enabled: false });
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      sessionToken: "foreign",
      enabled: false,
    });
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).not.toBeNull();
  });
  it("shares canonical ordering, rejects private/unknown/mismatched records and leaks no private fields", async () => {
    const f = await seed(),
      publicId = await activate(f);
    const id = await f.t.run(async ({ db }) => {
      const id = await db.insert("clientFeedback", {
        ...published,
        companyId: f.company,
      });
      await db.insert("clientFeedback", {
        ...published,
        createdAt: 11,
        clientRequestId: f.request,
        publicDisplayName: "Legacy authorized",
      });
      for (const patch of [
        { publicationConsent: false },
        { publicationConsentVersion: "wrong" },
        { publicationConsentAt: undefined },
        { publicationConsent: undefined },
        { featuredOnSite: false },
        { status: 'new' as const },
        { publicDisplayName: "secret@example.test" },
      ])
        await db.insert("clientFeedback", {
          ...published,
          companyId: f.company,
          ...patch,
        });
      await db.insert("clientFeedback", {
        ...published,
        companyId: f.otherCompany,
        clientRequestId: f.request,
      });
      await db.patch(f.site, { isPublished: true });
      return id;
    });
    const data = await f.t.query(api.testimonialDisplays.getPublic, {
      publicId,
    });
    expect(data?.testimonials).toEqual([
      {
        rating: 5,
        comment: "Excellent work",
        displayName: "Legacy authorized",
      },
      { rating: 5, comment: "Excellent work", displayName: "A. Customer" },
    ]);
    const micro = await f.t.query(
      api.queries.companySites.getReviewedFeedbackBySlug,
      { slug: "cleaning-co" },
    );
    expect(data?.testimonials).toEqual(
      micro.map((r) => ({
        rating: r.rating,
        comment: r.comment,
        displayName: r.displayName,
      })),
    );
    for (const row of data!.testimonials)
      expect(Object.keys(row).sort()).toEqual([
        "comment",
        "displayName",
        "rating",
      ]);
    expect(JSON.stringify(data)).not.toMatch(
      /Private|private@|clientRequestId|clientUserId|createdAt|verification|owner@test/,
    );
    await f.t.run(({ db }) => db.patch(id, { featuredOnSite: false }));
    expect(
      (await f.t.query(api.testimonialDisplays.getPublic, { publicId }))
        ?.testimonials,
    ).toHaveLength(1);
    expect(await f.t.run(({ db }) => db.get(id))).toMatchObject({
      ...published,
      featuredOnSite: false,
    });
  });
  it("only exposes published branding, without requiring a published site", async () => {
    const f = await seed(),
      publicId = await activate(f);
    await f.t.run(({ db }) =>
      db.patch(f.site, { logoUrl: "https://example.test/logo.png" }),
    );
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toMatchObject({ companyName: "Cleaning Co", companyLogoUrl: null });
    await f.t.run(({ db }) => db.patch(f.site, { isPublished: true }));
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toMatchObject({
      companyName: "Cleaning Brand",
      companyLogoUrl: "https://example.test/logo.png",
    });
    await f.t.run(({ db }) =>
      db.patch(f.site, { logoUrl: "javascript:alert(1)" }),
    );
    expect(
      (await f.t.query(api.testimonialDisplays.getPublic, { publicId }))
        ?.companyLogoUrl,
    ).toBeNull();
  });
  it("bounds appearance and payload", async () => {
    const f = await seed(),
      publicId = await activate(f);
    for (const limit of [0, 13, 1.5]) {
      await expect(
        f.t.mutation(api.testimonialDisplays.configure, { ...options, limit }),
      ).rejects.toThrow();
      expect(
        await f.t.query(api.testimonialDisplays.getPublic, { publicId, limit }),
      ).toBeNull();
    }
    for (const height of [239, 1201, 400.5])
      await expect(
        f.t.mutation(api.testimonialDisplays.configure, { ...options, height }),
      ).rejects.toThrow();
    await f.t.run(async ({ db }) => {
      for (let i = 0; i < 15; i++)
        await db.insert("clientFeedback", {
          ...published,
          companyId: f.company,
          createdAt: i,
          comment: "x".repeat(1500),
        });
    });
    const data = await f.t.query(api.testimonialDisplays.getPublic, {
      publicId,
      limit: 3,
    });
    expect(data?.testimonials).toHaveLength(3);
    expect(data?.testimonials[0].comment).toHaveLength(1000);
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, {
        publicId: "invalid",
      }),
    ).toBeNull();
  });
  it("fails closed on canonical eligibility changes and deleted companies", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    const f = await seed(),
      publicId = await activate(f);
    await f.t.run(({ db }) =>
      db.patch(f.company, { subscriptionStatus: "canceled" }),
    );
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toBeNull();
    await expect(
      f.t.mutation(api.testimonialDisplays.configure, options),
    ).rejects.toThrow();
    await f.t.run(({ db }) => db.delete(f.company));
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toBeNull();
  });
  it("fails closed rather than returning an incorrect partial legacy top-N when its read budget is exhausted", async () => {
    const f = await seed(),
      publicId = await activate(f);
    await f.t.run(async ({ db }) => {
      for (let i = 0; i < 4001; i++)
        await db.insert("clientRequests", {
          companyId: f.company,
          status: "new",
          createdAt: i,
          requesterName: "Synthetic customer",
          requesterEmail: "synthetic@example.test",
          source: "manual",
          propertySnapshot: { address: "Synthetic home" },
        });
    });
    expect(
      await f.t.query(api.testimonialDisplays.getPublic, { publicId }),
    ).toBeNull();
  }, 60000);
});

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

const save = (f, selection, extra = {}) =>
  f.t.mutation(api.mutations.companySites.upsertSite, {
    sessionToken: "owner",
    companyId: f.company,
    slug: "cleaning-co",
    templateId: "A",
    brandName: "Cleaning Brand",
    bio: "Cleaning",
    serviceArea: "Here",
    isPublished: true,
    ...(selection === undefined ? {} : { testimonialSelection: selection }),
    ...extra,
  });
const microsite = (f) =>
  f.t.query(api.queries.companySites.getReviewedFeedbackBySlug, {
    slug: "cleaning-co",
  });
async function ready() {
  const f = await seed();
  const ids = await f.t.run(async ({ db }) => {
    const a = await db.insert("clientFeedback", {
      ...published,
      companyId: f.company,
      publicDisplayName: "A. Customer",
    });
    const b = await db.insert("clientFeedback", {
      ...published,
      createdAt: 20,
      companyId: f.company,
      publicDisplayName: "B. Customer",
    });
    const privateId = await db.insert("clientFeedback", {
      ...published,
      companyId: f.company,
      publicationConsent: false,
    });
    const foreign = await db.insert("clientFeedback", {
      ...published,
      companyId: f.otherCompany,
    });
    return { a, b, privateId, foreign };
  });
  await save(f, undefined);
  const { publicId } = await f.t.mutation(
    api.testimonialDisplays.configure,
    options,
  );
  return { ...f, ...ids, publicId: publicId! };
}
const external = (f) =>
  f.t.query(api.testimonialDisplays.getPublic, { publicId: f.publicId });
describe("surface-specific testimonial presentation", () => {
  it("preserves automatic website and existing embeds with no selection configured", async () => {
    const f = await ready();
    expect((await microsite(f)).map((r) => r.id)).toEqual([f.b, f.a]);
    expect((await external(f))?.testimonials.map((r) => r.displayName)).toEqual(
      ["B. Customer", "A. Customer"],
    );
    expect(
      (
        await f.t.query(api.queries.companySites.getMySite, {
          sessionToken: "owner",
          companyId: f.company,
        })
      )?.testimonialSelection,
    ).toBeUndefined();
  });
  it("saves independent ordered website and external subsets and survives reload/omitted writes", async () => {
    const f = await ready();
    await save(f, [f.a, f.b]);
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      selection: [f.b],
    });
    expect((await microsite(f)).map((r) => r.id)).toEqual([f.a, f.b]);
    expect((await external(f))?.testimonials.map((r) => r.displayName)).toEqual(
      ["B. Customer"],
    );
    await save(f, undefined, { bio: "Updated" });
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      theme: "dark",
    });
    expect((await microsite(f)).map((r) => r.id)).toEqual([f.a, f.b]);
    expect(
      (
        await f.t.query(api.testimonialDisplays.getConfiguration, {
          sessionToken: "owner",
        })
      ).selection,
    ).toEqual([f.b]);
    expect(
      (
        await f.t.query(api.queries.companySites.getMySite, {
          sessionToken: "owner",
          companyId: f.company,
        })
      )?.testimonialSelection,
    ).toEqual([f.a, f.b]);
  });
  it("distinguishes explicitly empty from legacy automatic and can restore automatic", async () => {
    const f = await ready();
    await save(f, []);
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      selection: [],
    });
    expect(await microsite(f)).toEqual([]);
    expect((await external(f))?.testimonials).toEqual([]);
    await save(f, null);
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      selection: null,
    });
    expect(await microsite(f)).toHaveLength(2);
    expect((await external(f))?.testimonials).toHaveLength(2);
  });
  it("preview rechecks unsaved ordered selections exactly like saved public rendering", async () => {
    const f = await ready();
    const preview = await f.t.query(
      api.queries.companySites.getPreviewContent,
      {
        sessionToken: "owner",
        includeAddOns: false,
        includeReviews: true,
        testimonialSelection: [f.a, f.b],
      },
    );
    await save(f, [f.a, f.b]);
    expect(preview.reviews).toEqual(await microsite(f));
    const saved = await f.t.query(api.queries.companySites.getPreviewContent, {
      sessionToken: "owner",
      includeAddOns: false,
      includeReviews: true,
    });
    expect(saved.reviews).toEqual(preview.reviews);
    expect(
      (
        await f.t.query(api.queries.companySites.getPreviewContent, {
          sessionToken: "owner",
          includeAddOns: false,
          includeReviews: true,
          testimonialSelection: [],
        })
      ).reviews,
    ).toEqual([]);
  });
  it("global unpublication and consent revocation remove selected content from every projection", async () => {
    const f = await ready();
    await save(f, [f.a, f.b]);
    await f.t.mutation(api.testimonialDisplays.configure, {
      ...options,
      selection: [f.b, f.a],
    });
    await f.t.run(({ db }) => db.patch(f.a, { featuredOnSite: false }));
    expect((await microsite(f)).map((r) => r.id)).toEqual([f.b]);
    expect((await external(f))?.testimonials.map((r) => r.displayName)).toEqual(
      ["B. Customer"],
    );
    await f.t.run(({ db }) => db.patch(f.b, { publicationConsent: false }));
    expect(await microsite(f)).toEqual([]);
    expect((await external(f))?.testimonials).toEqual([]);
    await save(f, [f.a, f.b], { bio: "Save other edits" });
    expect((await f.t.run(({ db }) => db.get(f.a)))?.featuredOnSite).toBe(
      false,
    );
    const picker = await f.t.query(api.testimonialSelections.options, {
      sessionToken: "owner",
      selected: [f.a, f.b],
    });
    expect(picker.items).toEqual([]);
  });
  it("rejects new private, foreign, duplicate and excessive selections; owner query and writes deny managers", async () => {
    const f = await ready();
    for (const ids of [
      [f.privateId],
      [f.foreign],
      [f.a, f.a],
      Array(25).fill(f.a),
    ]) {
      await expect(save(f, ids)).rejects.toThrow();
      await expect(
        f.t.mutation(api.testimonialDisplays.configure, {
          ...options,
          selection: ids,
        }),
      ).rejects.toThrow();
    }
    await expect(
      f.t.query(api.testimonialSelections.options, { sessionToken: "manager" }),
    ).rejects.toThrow();
    await expect(save(f, [f.a], { sessionToken: "manager" })).rejects.toThrow();
    expect(
      (
        await f.t.query(api.testimonialSelections.options, {
          sessionToken: "owner",
          selected: [f.foreign],
        })
      ).items.map((r) => r.id),
    ).not.toContain(f.foreign);
    expect(
      (
        await f.t.query(api.queries.companySites.getPreviewContent, {
          sessionToken: "owner",
          includeAddOns: false,
          includeReviews: true,
          testimonialSelection: [f.foreign, f.privateId],
        })
      ).reviews,
    ).toEqual([]);
  });
  it("keeps website visibility/order and Connect settings independent", async () => {
    const f = await ready();
    await save(f, [f.a], {
      sections: [
        { id: "gallery", enabled: false },
        { id: "reviews", enabled: false, heading: "Our clients" },
        { id: "services", enabled: true },
      ],
      presentation: { testimonialLayout: "list" },
    });
    expect(await microsite(f)).toEqual([]);
    expect((await external(f))?.testimonials).toHaveLength(2);
    await save(f, [f.a], {
      sections: [
        { id: "reviews", enabled: true, heading: "Our clients" },
        { id: "services", enabled: true },
      ],
      presentation: { testimonialLayout: "list" },
    });
    const site = await f.t.query(api.queries.companySites.getBySlug, {
      slug: "cleaning-co",
    });
    expect(site?.sections[0]).toEqual({
      id: "reviews",
      heading: "Our clients",
    });
    expect(site?.presentation?.testimonialLayout).toBe("list");
    expect(site).not.toHaveProperty("testimonialSelection");
  });
});

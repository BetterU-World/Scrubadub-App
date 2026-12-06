import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashToken } from "../tokens";
import {
  FEEDBACK_CONSENT_VERSION,
  FEEDBACK_PUBLICATION_SCOPE,
} from "../feedbackConsent";
const modules = import.meta.glob("../../**/*.ts");
async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const companyId = await db.insert("companies", {
      name: "Cleaning company",
      timezone: "UTC",
    });
    const otherCompanyId = await db.insert("companies", {
      name: "Other company",
      timezone: "UTC",
    });
    const owner = await db.insert("users", {
      companyId,
      name: "Owner",
      email: "owner@example.test",
      role: "owner",
      status: "active",
      passwordHash: "unused",
    });
    const otherOwner = await db.insert("users", {
      companyId: otherCompanyId,
      name: "Other",
      email: "other@example.test",
      role: "owner",
      status: "active",
      passwordHash: "unused",
    });
    const manager = await db.insert("users", {
      companyId,
      name: "Manager",
      email: "manager@example.test",
      role: "manager",
      status: "active",
      passwordHash: "unused",
      canManageSalesAndCommercial: true,
    });
    for (const [userId, token] of [
      [owner, "owner"],
      [otherOwner, "other"],
      [manager, "manager"],
    ] as const) {
      const now = Date.now();
      await db.insert("authSessions", {
        principalType: "staff",
        userId,
        tokenHash: hashToken(token),
        version: 1,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + 600000,
        idleExpiresAt: now + 600000,
      });
    }
    const requestId = await db.insert("clientRequests", {
      companyId,
      createdAt: 1,
      status: "new",
      requesterName: "Private Client",
      requesterEmail: "secret@example.test",
      requesterPhone: "5555555555",
      source: "manual",
      notes: "Secret operational notes",
      clientNotes: "Secret gate code",
      propertySnapshot: { address: "Secret address", name: "Secret property" },
      portalToken: "a".repeat(40),
      portalEnabled: true,
    });
    await db.insert("companySites", {
      companyId,
      slug: "cleaning-company",
      templateId: "A",
      brandName: "Cleaning brand",
      bio: "Cleaning",
      serviceArea: "Here",
      isPublished: true,
    });
    return { companyId, owner, otherOwner, manager, requestId };
  });
  return { t, ...ids, token: "a".repeat(40) };
}
const submit = api.mutations.clientRequests.submitClientFeedbackByToken;
const toggle = api.mutations.clientRequests.toggleFeedbackFeaturedOnSite;
const publicReviews = api.queries.companySites.getReviewedFeedbackBySlug;

describe("feedback foundation", () => {
  it("preserves existing tokens, owner and authorized manager link generation, and minimal public branding", async () => {
    const f = await fixture();
    for (const [userId, sessionToken] of [
      [f.owner, "owner"],
      [f.manager, "manager"],
    ] as const) {
      expect(
        await f.t.mutation(
          api.mutations.clientRequests.generateClientPortalLink,
          { userId, sessionToken, clientRequestId: f.requestId },
        ),
      ).toEqual({ token: f.token });
    }
    expect(
      await f.t.query(api.queries.clientRequests.getClientPortalByToken, {
        token: f.token,
      }),
    ).toEqual({ companyName: "Cleaning brand", companyLogoUrl: null });
    expect(
      await f.t.query(api.queries.clientRequests.getClientPortalByToken, {
        token: "invalid",
      }),
    ).toBeNull();
    await f.t.run(({ db }) => db.patch(f.requestId, { portalEnabled: false }));
    expect(
      await f.t.query(api.queries.clientRequests.getClientPortalByToken, {
        token: f.token,
      }),
    ).toBeNull();
    await expect(
      f.t.mutation(submit, { token: f.token, rating: 5 }),
    ).rejects.toThrow();
  });
  it("accepts private feedback and captures only server-authored consent metadata when explicitly granted", async () => {
    const f = await fixture();
    await f.t.mutation(submit, {
      token: f.token,
      rating: 2,
      comment: " Private feedback ",
    });
    await f.t.mutation(submit, {
      token: f.token,
      rating: 5,
      comment: "Literal <script>text</script>",
      publicationConsent: true,
      publicDisplayName: " A. Customer ",
    });
    const rows = await f.t.run(({ db }) =>
      db.query("clientFeedback").collect(),
    );
    expect(rows[0]).toMatchObject({
      publicationConsent: false,
      comment: "Private feedback",
      status: "new",
    });
    expect(rows[0].publicationConsentAt).toBeUndefined();
    expect(rows[0].publicDisplayName).toBeUndefined();
    expect(rows[1]).toMatchObject({
      publicationConsent: true,
      publicationConsentVersion: FEEDBACK_CONSENT_VERSION,
      publicationScope: FEEDBACK_PUBLICATION_SCOPE,
      publicDisplayName: "A. Customer",
    });
    expect(rows[1].publicationConsentAt).toBeGreaterThan(0);
    expect(
      await f.t.query(publicReviews, { slug: "cleaning-company" }),
    ).toEqual([]);
    await expect(
      f.t.mutation(toggle, {
        userId: f.owner,
        sessionToken: "owner",
        feedbackId: rows[0]._id,
        featured: true,
      }),
    ).rejects.toThrow(/consent/);
    await f.t.mutation(toggle, {
      userId: f.owner,
      sessionToken: "owner",
      feedbackId: rows[1]._id,
      featured: true,
    });
    expect(
      await f.t.query(publicReviews, { slug: "cleaning-company" }),
    ).toEqual([
      {
        id: rows[1]._id,
        rating: 5,
        comment: rows[1].comment,
        displayName: "A. Customer",
        createdAt: rows[1].createdAt,
      },
    ]);
    await f.t.mutation(toggle, {
      userId: f.owner,
      sessionToken: "owner",
      feedbackId: rows[1]._id,
      featured: false,
    });
    expect(
      await f.t.query(publicReviews, { slug: "cleaning-company" }),
    ).toEqual([]);
    expect((await f.t.run(({ db }) => db.get(rows[1]._id)))?.comment).toBe(
      rows[1].comment,
    );
  });
  it("retains legacy content/selections but excludes unknown, private and incomplete consent in public and preview queries", async () => {
    const f = await fixture();
    const legacyId = await f.t.run(async ({ db }) => {
      const base = {
        clientRequestId: f.requestId,
        createdAt: 1,
        rating: 5,
        comment: "Original legacy text",
        status: "reviewed" as const,
        featuredOnSite: true,
      };
      const id = await db.insert("clientFeedback", base);
      await db.insert("clientFeedback", { ...base, publicationConsent: false });
      await db.insert("clientFeedback", { ...base, publicationConsent: true });
      return id;
    });
    expect(
      await f.t.query(publicReviews, { slug: "cleaning-company" }),
    ).toEqual([]);
    expect(
      (
        await f.t.query(api.queries.companySites.getPreviewContent, {
          userId: f.owner,
          sessionToken: "owner",
          includeAddOns: false,
          includeReviews: true,
        })
      ).reviews,
    ).toEqual([]);
    await expect(
      f.t.mutation(toggle, {
        userId: f.owner,
        sessionToken: "owner",
        feedbackId: legacyId,
        featured: true,
      }),
    ).rejects.toThrow(/consent/);
    expect(await f.t.run(({ db }) => db.get(legacyId))).toMatchObject({
      comment: "Original legacy text",
      featuredOnSite: true,
      status: "reviewed",
    });
    await expect(
      f.t.mutation(toggle, {
        userId: f.otherOwner,
        sessionToken: "other",
        feedbackId: legacyId,
        featured: false,
      }),
    ).rejects.toThrow(/Access denied/);
    await expect(
      f.t.mutation(api.mutations.clientRequests.markFeedbackReviewed, {
        userId: f.otherOwner,
        sessionToken: "other",
        feedbackId: legacyId,
      }),
    ).rejects.toThrow(/Access denied/);
    await expect(
      f.t.query(api.queries.clientRequests.listClientFeedback, {
        userId: f.manager,
        sessionToken: "manager",
      }),
    ).rejects.toThrow(/Owner session/);
  });
  it.each([
    { rating: 0 },
    { rating: 6 },
    { rating: 2.5 },
    { rating: NaN },
    { comment: "x".repeat(1001) },
    { contactEmail: "invalid" },
    { publicationConsent: true },
    { publicationConsent: true, publicDisplayName: "private@example.test" },
    { publicationConsent: true, publicDisplayName: "1234567890" },
    { publicDisplayName: "x".repeat(81) },
  ])("rejects malformed feedback %j", async (fields) => {
    const f = await fixture();
    await expect(
      f.t.mutation(submit, { token: f.token, rating: 5, ...fields }),
    ).rejects.toThrow();
    expect(
      await f.t.run(({ db }) => db.query("clientFeedback").collect()),
    ).toEqual([]);
  });
  it("retains token throttling and disables legacy notes writes without changing instructions", async () => {
    const f = await fixture();
    for (let i = 0; i < 3; i++)
      await f.t.mutation(submit, { token: f.token, rating: 4 });
    await expect(
      f.t.mutation(submit, { token: f.token, rating: 4 }),
    ).rejects.toThrow(/Rate limit/);
    expect(
      await f.t.mutation(
        api.mutations.clientRequests.updateClientNotesByToken,
        { token: f.token, clientNotes: "Overwrite" },
      ),
    ).toEqual({ ok: false, reason: "client_note_editing_disabled" });
    expect((await f.t.run(({ db }) => db.get(f.requestId)))?.clientNotes).toBe(
      "Secret gate code",
    );
  });
});

import { MINI_SITE_TEMPLATE_IDS, type MiniSiteTemplateId } from "../miniSiteTemplates";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import schema from "../../schema";
import { MINI_SITE_SECTIONS, publicMiniSiteSections, resolveMiniSiteSections, SECTION_LIMITS } from "../miniSiteSections";
import { hashToken } from "../tokens";
import { safeMiniSiteProfile, SITE_CONTENT_LIMITS, type MiniSitePresentation, type MiniSiteProfile } from "../miniSitePresentation";
import { EMPTY_MEDIA, MEDIA_LIMITS, type MediaConfig, type MediaPurpose } from "../micrositeMediaModel";
import { PDF_INSPECTOR, PDF_POLICY, PDF_LIMITS, type ResourceEntry } from "../micrositeResourcesModel";

const modules = import.meta.glob("../../**/*.ts");
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const siteFields = {
  slug: "bright-homes",
  templateId: "A" as const,
  brandName: "Bright Homes",
  bio: "Local cleaners",
  serviceArea: "Tampa",
  additionalServiceAreas: ["Brandon"],
  isPublished: true,
  services: ["Deep cleaning"],
};

async function fixture() {
  const test = convexTest(schema, modules);
  const data = await test.run(async ({ db }) => {
    const companyId = await db.insert("companies", { name: "Bright Homes", timezone: "America/New_York", publicRequestToken: "bright-token" });
    const otherCompany = await db.insert("companies", { name: "Other Company", timezone: "America/New_York" });
    const siteId = await db.insert("companySites", { ...siteFields, companyId });
    const staff = async (sessionToken: string, role: "owner" | "manager", company = companyId) => {
      const userId = await db.insert("users", {
        email: `${sessionToken}@test.example`, name: role, role, companyId: company,
        passwordHash: "unused-test-hash", status: "active", canManageBusinessConfiguration: true,
      });
      const now = Date.now();
      await db.insert("authSessions", {
        principalType: "staff", userId, tokenHash: hashToken(sessionToken), version: 1,
        createdAt: now, lastUsedAt: now, expiresAt: now + 60_000, idleExpiresAt: now + 60_000,
      });
      return { userId, sessionToken };
    };
    const owner = await staff("owner", "owner");
    const manager = await staff("manager", "manager");
    const otherOwner = await staff("other-owner", "owner", otherCompany);
    for (const [name, isPublic, company, createdByUserId] of [
      ["Window cleaning", true, companyId, owner.userId],
      ["Private catalog entry", false, companyId, owner.userId],
      ["Other company's add-on", true, otherCompany, otherOwner.userId],
    ] as const) {
      await db.insert("companyAddOns", {
        companyId: company, name, isPublic, isActive: true, pricingMethod: "flat", priceCents: 2500,
        displayOrder: 0, createdAt: 1, updatedAt: 1, createdByUserId, internalNotes: "Private catalog notes",
      });
    }
    return { companyId, otherCompany, siteId, owner, manager, otherOwner };
  });
  return { test, ...data };
}

describe("microsite section configuration", () => {
  it("keeps legacy order and steps while new sites start without optional marketing content", async () => {
    const { test, owner, companyId, otherOwner, otherCompany } = await fixture();
    const query = api.queries.companySites.getBySlug;
    const legacy = (await test.query(query, { slug: siteFields.slug }))!;
    expect(legacy.sections.map(({ id }) => id)).toEqual(["services", "addOns", "howItWorks", "serviceArea", "reviews"]);
    expect(legacy.sections[2]).toEqual({ id: "howItWorks", legacyProcess: true });
    await test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, companyId, ...owner });
    expect((await test.query(query, { slug: siteFields.slug }))?.sections).toEqual(legacy.sections);
    await test.mutation(api.mutations.companySites.upsertSite, {
      ...siteFields, slug: "new-cleaning-site", companyId: otherCompany, ...otherOwner,
    });
    const fresh = (await test.query(query, { slug: "new-cleaning-site" }))!;
    expect(fresh.sections.map(({ id }) => id)).toEqual(["services", "addOns", "serviceArea", "reviews"]);
  });

  it("round-trips ordered private settings and publishes only eligible text and supported icons", async () => {
    const { test, owner, companyId } = await fixture();
    const entries = [
      { id: "visible-2", title: "Second question?", body: "Answer two.", enabled: true },
      { id: "private", title: "Private question", body: "Private answer", enabled: false },
      { id: "draft", title: "Incomplete question", body: "  ", enabled: true },
      { id: "visible-1", title: "First question?", body: "Answer one.", enabled: true },
    ];
    const sections = [
      { id: "faq", enabled: true, heading: "Before your visit", entries },
      { id: "services", enabled: false },
      { id: "addOns", enabled: false },
      { id: "serviceArea", enabled: false },
      { id: "reviews", enabled: false },
      { id: "howItWorks", enabled: true, entries: [] },
      { id: "highlights", enabled: true, entries: [
        { id: "highlight-1", title: "Flexible visits", body: "Ask us about recurring visits.", enabled: true, icon: "calendar" },
      ] },
    ];
    await test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, ...owner, companyId, sections });
    expect(await test.query(api.queries.companySites.getMySite, { ...owner, companyId })).toMatchObject({ sections });
    expect(await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug })).toMatchObject({
      services: [], additionalServiceAreas: [], serviceArea: "Tampa", publicRequestToken: "bright-token",
      sections: [
        { id: "faq", heading: "Before your visit", entries: [
          { title: "Second question?", body: "Answer two." },
          { title: "First question?", body: "Answer one." },
        ] },
        { id: "highlights", entries: [{ title: "Flexible visits", body: "Ask us about recurring visits.", icon: "calendar" }] },
      ],
    });
    const publicSite = await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    expect(JSON.stringify(publicSite)).not.toMatch(/private|Incomplete question|visible-1|"enabled"|Deep cleaning|Brandon/i);
    const addOns = api.queries.companyAddOns.listPublic;
    expect(await test.query(addOns, { slug: siteFields.slug })).toEqual([]);
    expect((await test.query(addOns, { publicRequestToken: "bright-token" })).map(({ name }) => name)).toEqual(["Window cleaning"]);
  });

  it("enforces owner and tenant scope for reads, writes and preview data", async () => {
    const { test, owner, manager, otherOwner, companyId, otherCompany } = await fixture();
    const upsert = api.mutations.companySites.upsertSite;
    const get = api.queries.companySites.getMySite;
    const preview = api.queries.companySites.getPreviewContent;
    const previewOptions = { includeAddOns: true, includeReviews: true };
    await expect(test.mutation(upsert, { ...siteFields, ...manager, companyId })).rejects.toThrow("Owner session required");
    await expect(test.mutation(upsert, { ...siteFields, ...owner, companyId: otherCompany })).rejects.toThrow("Access denied");
    await expect(test.query(get, { ...otherOwner, companyId })).rejects.toThrow("Access denied");
    await expect(test.query(get, { ...manager, companyId })).rejects.toThrow("Owner session required");
    await expect(test.query(preview, { ...manager, ...previewOptions })).rejects.toThrow("Owner session required");
    await expect(test.query(preview, { sessionToken: "invalid", ...previewOptions })).rejects.toThrow();
    await expect(test.query(preview, { ...otherOwner, userId: owner.userId, ...previewOptions })).rejects.toThrow("does not match");
    const result = await test.query(preview, { ...owner, ...previewOptions });
    expect(result.addOns.map(({ name }) => name)).toEqual(["Window cleaning"]);
    expect(JSON.stringify(result)).not.toContain("Private catalog notes");
  });

  it("rejects unsupported identifiers, icons, duplicate entries and excess content on write", async () => {
    const { test, owner, companyId } = await fixture();
    const write = api.mutations.companySites.upsertSite;
    const entry = { id: "entry-1", enabled: true, title: "Title", body: "Body" };
    for (const sections of [
      [{ id: "retired", enabled: true }],
      [{ id: "services", enabled: true }, { id: "services", enabled: false }],
      [{ id: "services", enabled: true, entries: [entry] }],
      [{ id: "faq", enabled: true, heading: "x".repeat(SECTION_LIMITS.heading + 1) }],
      [{ id: "faq", enabled: true, entries: [entry, entry] }],
      [{ id: "faq", enabled: true, entries: [{ ...entry, id: "invalid id" }] }],
      [{ id: "faq", enabled: true, entries: [{ ...entry, body: "x".repeat(MINI_SITE_SECTIONS.faq.entryBodyLimit + 1) }] }],
      [{ id: "faq", enabled: true, entries: Array.from({ length: SECTION_LIMITS.entries + 1 }, (_, i) => ({ ...entry, id: `entry-${i}` })) }],
      [{ id: "highlights", enabled: true, entries: [{ ...entry, icon: "<svg>" }] }],
    ]) {
      await expect(test.mutation(write, { ...siteFields, ...owner, companyId, sections }))
        .rejects.toThrow("INVALID_MINI_SITE_SECTIONS");
    }
  });

  it("ignores retired section IDs and falls back safely for unknown icons and omitted settings", () => {
    const outdated = [
      { id: "retired", enabled: true },
      { id: "highlights", enabled: true, entries: [{ id: "one", enabled: true, title: "Title", body: "Body", icon: "old-icon" }] },
      { id: "highlights", enabled: false },
    ];
    expect(resolveMiniSiteSections(outdated).map(({ id }) => id)).toEqual([
      "highlights", "services", "addOns", "howItWorks", "serviceArea", "reviews", "faq",
      "businessHours", "socialProfiles", "policies", "gallery", "team", "resources",
    ]);
    expect(publicMiniSiteSections(outdated)[0]).toEqual({ id: "highlights", entries: [{ title: "Title", body: "Body" }] });
  });
});

describe("canonical public PDFs", () => {
  async function diagnosticFixture() {
    const s = await fixture();
    const text = "%PDF-1.4\nfictional\n%%EOF";
    const storageId = await s.test.run(ctx => ctx.storage.store(new Blob([text])));
    const resourceId = await s.test.run(ctx => ctx.db.insert("companyResources", {
      companyId: s.companyId, storageId, title: "Fictional private PDF", originalFileName: "fictional.pdf", mimeType: "application/pdf", sizeBytes: text.length,
      status: "active", createdAt: 1, updatedAt: 1, createdByUserId: s.owner.userId, updatedByUserId: s.owner.userId, lastUploadRequestId: "diagnostics",
      publicDesignation: { storageId, key: "exact-version", changesAt: 1, policy: PDF_POLICY, inspector: PDF_INSPECTOR },
    }));
    const nonce = crypto.randomUUID();
    const jobId = await s.test.run(ctx => ctx.db.insert("micrositePdfInspections", {
      companyId: s.companyId, resourceId, storageId, policy: PDF_POLICY, inspector: PDF_INSPECTOR, status: "checking",
      attempts: 1, checkedAt: Date.now(), leaseUntil: Date.now() + 120000, claimed: true, nonce,
    }));
    return { ...s, resourceId, jobId, nonce };
  }

  it("stores bounded rejection diagnostics, scopes owner reads and keeps rejected PDFs private", async () => {
    const s = await diagnosticFixture();
    await s.test.mutation(internal.micrositeResources.finish, { jobId: s.jobId, nonce: s.nonce, status: "rejected",
      diagnostics: { version: 1, stage: "features", reason: "UNSUPPORTED_FORM", inputBytes: 25, objectCount: 6 } });
    const [row] = await s.test.query(api.micrositeResources.list, { sessionToken: s.owner.sessionToken });
    expect(row).toMatchObject({ state: "rejected", reason: "UNSUPPORTED_FORM" });
    expect(await s.test.query(api.micrositeResources.list, { sessionToken: s.otherOwner.sessionToken, selected: [s.resourceId] })).toEqual([]);
    await expect(s.test.query(api.micrositeResources.list, { sessionToken: "invalid" })).rejects.toThrow();
    await expect(s.test.mutation(api.micrositeResources.approve, { sessionToken: s.owner.sessionToken, resourceId: s.resourceId,
      expectedVersion: "exact-version", acknowledged: true })).rejects.toThrow();
    expect((await s.test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug }))?.resources).toBeUndefined();
  });

  it("leaves legacy reasons unstored and derives an honest display fallback", async () => {
    const s = await diagnosticFixture();
    await s.test.mutation(internal.micrositeResources.finish, { jobId: s.jobId, nonce: s.nonce, status: "rejected" });
    expect(await s.test.run(ctx => ctx.db.get(s.jobId))).not.toHaveProperty("diagnostics");
    expect(await s.test.query(api.micrositeResources.list, { sessionToken: s.owner.sessionToken })).toMatchObject([{ reason: "LEGACY_REJECTION" }]);
  });

  it("rejects oversized or contradictory internal measurements and classifies expired leases", async () => {
    const s = await diagnosticFixture();
    await s.test.mutation(internal.micrositeResources.finish, { jobId: s.jobId, nonce: s.nonce, status: "passed",
      diagnostics: { version: 1, stage: "features", nodeCount: 999999 } });
    expect(await s.test.run(ctx => ctx.db.get(s.jobId))).toMatchObject({ status: "unavailable", diagnostics: { reason: "CHECK_UNAVAILABLE" } });
    await s.test.run(ctx => ctx.db.patch(s.jobId, { status: "checking", nonce: s.nonce, leaseUntil: Date.now() - 1 }));
    await s.test.mutation(internal.micrositeResources.expireInspection, { jobId: s.jobId, nonce: "stale" });
    expect(await s.test.run(ctx => ctx.db.get(s.jobId))).toMatchObject({ status: "checking" });
    await s.test.mutation(internal.micrositeResources.expireInspection, { jobId: s.jobId, nonce: s.nonce });
    expect(await s.test.run(ctx => ctx.db.get(s.jobId))).toMatchObject({ status: "unavailable", diagnostics: { stage: "lease", reason: "CHECK_TIMEOUT" } });
  });

  it("classifies replacement during inspection without authorizing the changed file", async () => {
    const s = await diagnosticFixture();
    await s.test.run(ctx => ctx.db.patch(s.resourceId, { publicDesignation: undefined }));
    await s.test.mutation(internal.micrositeResources.finish, { jobId: s.jobId, nonce: s.nonce, status: "passed" });
    expect(await s.test.run(ctx => ctx.db.get(s.jobId))).toMatchObject({ status: "unavailable", diagnostics: { reason: "VERSION_CHANGED" } });
  });

  it("clears transient diagnostics for a bounded retry and retains retry/capacity guards", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const s = await diagnosticFixture();
      const finish = { jobId: s.jobId, nonce: s.nonce, status: "unavailable" as const,
        diagnostics: { version: 1 as const, stage: "worker" as const, reason: "CHECK_TIMEOUT" as const } };
      await s.test.mutation(internal.micrositeResources.finish, finish);
      const request = { resourceId: s.resourceId, sessionToken: s.owner.sessionToken, designate: true as const };
      await s.test.mutation(internal.micrositeResources.setInspectionSuspension, { suspended: true });
      await expect(s.test.mutation(api.micrositeResources.requestInspection, request)).rejects.toThrow("PDF_CHECK_CAPACITY");
      await s.test.mutation(internal.micrositeResources.setInspectionSuspension, { suspended: false });
      await s.test.mutation(api.micrositeResources.requestInspection, request);
      const job = (await s.test.run(ctx => ctx.db.get(s.jobId)))!;
      expect(job).toMatchObject({ status: "checking", attempts: 2, claimed: false });
      expect(job).not.toHaveProperty("diagnostics");
      await s.test.run(ctx => ctx.db.patch(s.jobId, { claimed: true }));
      await s.test.mutation(internal.micrositeResources.finish, { ...finish, nonce: job.nonce! });
      await expect(s.test.mutation(api.micrositeResources.requestInspection, request)).rejects.toThrow("PDF_RETRY_LIMIT");
    } finally { vi.useRealTimers(); }
  });

  it.each([
    [{ status: "rejected" }, "rejected", "LEGACY_REJECTION"],
    [{ status: "passed" }, "passed", undefined],
    [{ status: "rejected", diagnostics: { version: 1, stage: "features", reason: "UNSUPPORTED_FEATURE" } }, "rejected", "UNSUPPORTED_FEATURE"],
    [{ status: "passed", diagnostics: { version: 1, stage: "features", reason: "ACTIVE_CONTENT" } }, "unavailable", "CHECK_UNAVAILABLE"],
    [{ status: "passed", raw: "untrusted parser text" }, "unavailable", "CHECK_UNAVAILABLE"],
  ] as const)("accepts compatible worker contracts and fails closed on malformed responses %#", async (payload, status, reason) => {
    const s = await diagnosticFixture();
    vi.stubEnv("MICROSITE_PDF_WORKER_URL", "https://worker.example.test/api/microsite-pdf-inspect");
    vi.stubEnv("MICROSITE_PDF_WORKER_KEY", "fictional-worker-credential-at-least-32-characters");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ policy: PDF_POLICY, inspector: PDF_INSPECTOR, ...payload }))));
    await s.test.action(internal.micrositeResources.inspect, { jobId: s.jobId, nonce: s.nonce });
    const [row] = await s.test.query(api.micrositeResources.list, { sessionToken: s.owner.sessionToken });
    expect(row.state).toBe(status); expect(row.reason).toBe(reason);
  });
  it("reselects a currently approved version and revokes both its public projection and old download URL", async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://test.convex.site");
    const { test, owner, otherOwner, companyId } = await fixture();
    const bytes = "%PDF-1.4\ncontrolled resource lifecycle fixture\n%%EOF";
    const storageId = await test.run(ctx => ctx.storage.store(new Blob([bytes], { type: "application/pdf" })));
    const resourceId = await test.run(ctx => ctx.db.insert("companyResources", {
      companyId, title: "Private original", storageId, originalFileName: "private.pdf", mimeType: "application/pdf", sizeBytes: bytes.length,
      status: "active", createdAt: 1, updatedAt: 1, createdByUserId: owner.userId, updatedByUserId: owner.userId, lastUploadRequestId: "controlled",
      publicDesignation: { storageId, key: "checked-version", changesAt: 1, policy: PDF_POLICY, inspector: PDF_INSPECTOR },
    }));
    // A controlled passed inspection; the real worker is covered by its policy/worker tests.
    await test.run(ctx => ctx.db.insert("micrositePdfInspections", { companyId, resourceId, storageId,
      policy: PDF_POLICY, inspector: PDF_INSPECTOR, status: "passed", attempts: 1, checkedAt: 1, leaseUntil: 0, claimed: true }));
    const staff = { resourceId, sessionToken: owner.sessionToken };
    const approval = await test.mutation(api.micrositeResources.approve, { ...staff, expectedVersion: "checked-version", acknowledged: true });
    const [selected] = await test.query(api.micrositeResources.list, { sessionToken: owner.sessionToken, selected: [resourceId] });
    expect(selected).toMatchObject({ state: "passed", version: "checked-version", approval });
    expect(await test.query(api.micrositeResources.list, { sessionToken: otherOwner.sessionToken, selected: [resourceId] })).toEqual([]);
    const entry = { id: "reselected", resourceId, title: "Public guide", description: "", enabled: true, approval: selected.approval };
    await test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, ...owner, companyId,
      resources: [entry], sections: [{ id: "resources", enabled: true }] });
    const site = await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    const url = new URL(site!.resources![0].url!).pathname;
    expect(await (await test.fetch(url)).text()).toBe(bytes);
    await expect(test.mutation(api.micrositeResources.revokeDesignation, { resourceId, sessionToken: otherOwner.sessionToken })).rejects.toThrow();
    await test.mutation(api.micrositeResources.revokeDesignation, staff);
    const revoked = await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    expect(revoked?.resources).toBeUndefined();
    expect(revoked?.sections.some(({ id }) => id === "resources")).toBe(false);
    expect((await test.fetch(url)).status).toBe(404);
    const [row] = await test.query(api.micrositeResources.list, { sessionToken: owner.sessionToken });
    expect(row.approval).toBeUndefined();
    expect(row.version).toBeUndefined();
    expect(await test.run(async ctx => (await ctx.storage.get(storageId)) !== null)).toBe(true);
  });
  it("gates larger inspections during rollout and preserves their exact approved bytes after closing admission", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubEnv("CONVEX_SITE_URL", "https://test.convex.site");
    vi.stubEnv("MICROSITE_PDF_ENABLE_LARGER_FILES", undefined);
    try {
      const { test, owner, otherOwner, companyId } = await fixture();
      const pub = api.micrositeResources;
      const ops = internal.micrositeResources;
      const session = { sessionToken: owner.sessionToken };
      const content = Buffer.alloc(PDF_LIMITS.bytes, 0x20);
      content.write("%PDF-1.4\n");
      content.write("%%EOF\n", content.length - 6);
      const storageId = await test.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(content)], { type: "application/pdf" })));
      const resourceId = await test.run((ctx) => ctx.db.insert("companyResources", {
        companyId, storageId, title: "Welcome packet", originalFileName: "welcome.pdf", mimeType: "application/pdf",
        sizeBytes: content.length, createdAt: 1, updatedAt: 1, status: "active", createdByUserId: owner.userId,
        updatedByUserId: owner.userId, lastUploadRequestId: "large-pdf",
      }));
      const args = { ...session, resourceId, designate: true as const };
      expect(await test.query(pub.uploadLimit, session)).toBe(10 * 1024 * 1024);
      expect(await test.query(pub.list, session)).toMatchObject([{ id: resourceId, eligible: false }]);
      await expect(test.mutation(pub.requestInspection, args)).rejects.toThrow("PDF_SIZE_UNAVAILABLE");
      expect(await test.run((ctx) => ctx.db.query("micrositePdfInspections").collect())).toHaveLength(0);
      vi.stubEnv("MICROSITE_PDF_ENABLE_LARGER_FILES", "true");
      expect(await test.query(pub.uploadLimit, session)).toBe(PDF_LIMITS.bytes);
      expect(await test.query(pub.list, session)).toMatchObject([{ id: resourceId, eligible: true }]);
      await expect(test.mutation(pub.requestInspection, { ...args, sessionToken: otherOwner.sessionToken })).rejects.toThrow("PDF_VERSION_UNAVAILABLE");
      await test.run((ctx) => ctx.db.patch(resourceId, { sizeBytes: content.length + 1 }));
      await expect(test.mutation(pub.requestInspection, args)).rejects.toThrow("PDF_VERSION_UNAVAILABLE");
      await test.run((ctx) => ctx.db.patch(resourceId, { sizeBytes: content.length }));
      await test.mutation(pub.requestInspection, args);
      const job = (await test.run((ctx) => ctx.db.query("micrositePdfInspections").first()))!;
      const claim = { jobId: job._id, nonce: job.nonce! };
      expect(await test.mutation(ops.claimTransfer, claim)).toEqual({ storageId, bytes: content.length });
      await test.mutation(ops.finish, { ...claim, status: "passed" });
      const [row] = await test.query(pub.list, session);
      const approval = await test.mutation(pub.approve, { ...session, resourceId, expectedVersion: row.version!, acknowledged: true });
      await test.mutation(api.mutations.companySites.upsertSite, {
        ...siteFields, ...owner, companyId, isPublished: true, sections: [{ id: "resources", enabled: true }],
        resources: [{ id: "packet", title: "Welcome packet", description: "", resourceId, enabled: true, approval }],
      });
      vi.stubEnv("MICROSITE_PDF_ENABLE_LARGER_FILES", undefined);
      const site = (await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug }))!;
      const response = await test.fetch(new URL(site.resources![0].url!).pathname);
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
      expect(Buffer.from(await response.arrayBuffer()).equals(content)).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("requires owner designation, a passed check, version approval, and a visible saved entry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubEnv("CONVEX_SITE_URL", "https://test.convex.site");
    try {
      const { test, owner, manager, otherOwner, companyId, siteId } = await fixture();
      const bytes = "%PDF-1.4\nsynthetic checked fixture\n%%EOF";
      const storageId = await test.run((ctx) => ctx.storage.store(new Blob([bytes], { type: "application/pdf" })));
      const resourceId = await test.run((ctx) => ctx.db.insert("companyResources", {
        companyId, title: "Private name", storageId, originalFileName: "private-name.pdf", mimeType: "application/pdf",
        sizeBytes: bytes.length, status: "active", createdAt: 1, updatedAt: 1,
        createdByUserId: owner.userId, updatedByUserId: owner.userId, lastUploadRequestId: "canonical",
      }));
      const pub = api.micrositeResources;
      const ops = internal.micrositeResources;
      const staff = { resourceId, sessionToken: owner.sessionToken };
      const enable = [{ id: "resources", enabled: true }];
      const entry: ResourceEntry = { id: "guide", title: "Public guide", description: "Getting ready", resourceId, enabled: true };
      const save = (resources: ResourceEntry[], sections = enable, isPublished = true, templateId = siteFields.templateId as MiniSiteTemplateId) =>
        test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, ...owner, companyId, resources, sections, isPublished, templateId });
      const publicSite = () => test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
      await save([entry]);
      expect((await publicSite())?.resources).toBeUndefined();
      for (const sessionToken of ["invalid", manager.sessionToken, otherOwner.sessionToken]) {
        await expect(test.mutation(pub.requestInspection, { resourceId, sessionToken, designate: true })).rejects.toThrow();
      }
      await Promise.all(Array.from({ length: 3 }, () => test.mutation(pub.requestInspection, { ...staff, designate: true })));
      const jobs = await test.run((ctx) => ctx.db.query("micrositePdfInspections").collect());
      expect(jobs).toHaveLength(1);
      const job = { jobId: jobs[0]._id, nonce: jobs[0].nonce! };
      await expect(test.mutation(pub.approve, { ...staff, expectedVersion: "forged", acknowledged: true })).rejects.toThrow();
      await expect(test.mutation(ops.claimTransfer, job)).resolves.toEqual({ storageId, bytes: bytes.length });
      await expect(test.mutation(ops.claimTransfer, job)).resolves.toBe(null);
      await test.mutation(ops.finish, { ...job, status: "passed" });
      const [row] = await test.query(pub.list, { sessionToken: owner.sessionToken });
      expect(row.state).toBe("passed");
      const approval = await test.mutation(pub.approve, { ...staff, expectedVersion: row.version!, acknowledged: true });
      expect((await publicSite())?.resources).toBeUndefined();
      await save([{ ...entry, approval }]);
      const site = (await publicSite())!;
      expect(site.resources?.[0]).toMatchObject({ title: entry.title, description: entry.description, bytes: bytes.length });
      expect(JSON.stringify(site)).not.toContain("private-name.pdf");
      expect(JSON.stringify(site)).not.toContain(storageId);
      expect(JSON.stringify(site)).not.toContain(resourceId);
      const path = new URL(site.resources![0].url!).pathname;
      for (const templateId of MINI_SITE_TEMPLATE_IDS) {
        await save([{ ...entry, approval }], enable, true, templateId);
        expect(await publicSite()).toMatchObject({ templateId, resources: site.resources });
        expect(await (await test.fetch(path)).text()).toBe(bytes);
      }
      const download = await test.fetch(path);
      expect(await download.text()).toBe(bytes);
      expect(download.headers.get("Content-Disposition")).toMatch(/^attachment/);
      expect(download.headers.get("Cache-Control")).toBe("no-store");
      expect(download.headers.get("X-Content-Type-Options")).toBe("nosniff");

      await test.run((ctx) => ctx.db.patch(resourceId, { title: "Renamed internally" }));
      expect((await publicSite())?.resources?.[0].title).toBe(entry.title);
      for (const [entries, sections, published] of [
        [[{ ...entry, approval, enabled: false }], enable, true],
        [[{ ...entry, approval }], [{ id: "resources", enabled: false }], true],
        [[{ ...entry, approval }], enable, false],
      ] as const) {
        await save([...entries], [...sections], published);
        expect((await test.fetch(path)).status).toBe(404);
      }
      await save([{ ...entry, approval }]);
      await test.run(async (ctx) => {
        const budget = await ctx.db.query("micrositePdfDelivery").first();
        await ctx.db.patch(budget!._id, { bytes: PDF_LIMITS.downloadBytesHourly });
      });
      expect((await test.fetch(path)).status).toBe(429);
      await test.run((ctx) => ctx.db.patch(siteId, { mediaDeliverySuspended: true }));
      expect((await test.fetch(path)).status).toBe(404);
      await test.run((ctx) => ctx.db.patch(siteId, { mediaDeliverySuspended: false }));
      expect(await test.run((ctx) => ctx.db.query("micrositePdfInspections").collect())).toHaveLength(1);

      const replacement = await test.run((ctx) => ctx.storage.store(new Blob([bytes + "new"])));
      await test.run((ctx) => ctx.db.patch(resourceId, { storageId: replacement, sizeBytes: bytes.length + 3 }));
      expect((await test.fetch(path)).status).toBe(404);
      await expect(test.mutation(pub.approve, { ...staff, expectedVersion: row.version!, acknowledged: true })).rejects.toThrow();
      await test.mutation(ops.setInspectionSuspension, { suspended: true });
      await expect(test.mutation(pub.requestInspection, { ...staff, designate: true })).rejects.toThrow("PDF_CHECK_CAPACITY");
      await test.mutation(ops.setInspectionSuspension, { suspended: false });
      await test.mutation(pub.requestInspection, { ...staff, designate: true });
      const newJob = (await test.run((ctx) => ctx.db.query("micrositePdfInspections").collect()))
        .find(({ storageId }) => storageId === replacement)!;
      const replacementJob = { jobId: newJob._id, nonce: newJob.nonce! };
      await expect(test.mutation(ops.claimTransfer, replacementJob)).resolves.toEqual({ storageId: replacement, bytes: bytes.length + 3 });
      await test.mutation(api.mutations.companyResources.archive, staff);
      await test.mutation(ops.finish, { ...replacementJob, status: "passed" });
      expect((await test.run((ctx) => ctx.db.get(newJob._id)))?.status).toBe("unavailable");
      expect((await test.fetch(path)).status).toBe(404);
      await save([]);
      expect(await test.run((ctx) => ctx.db.system.get("_storage", replacement))).not.toBeNull();
      expect(await test.run((ctx) => ctx.db.get(resourceId))).not.toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe("managed microsite media", () => {
  const sections = [{ id: "gallery", enabled: true }, { id: "team", enabled: true }];
  const mediaApi = api.micrositeMedia;
  const ops = internal.micrositeMedia;
  const bytes = new Uint8Array([1, 2, 3]);
  const mime = "image/webp" as const;

  async function stage(test: Awaited<ReturnType<typeof fixture>>["test"], sessionToken: string, requestId: string, purpose: MediaPurpose = "gallery") {
    const ticket = await test.mutation(mediaApi.begin, { sessionToken, requestId, purpose, bytes: bytes.length, mime });
    const claim = await test.mutation(ops.claim, { sessionToken, assetId: ticket.assetId, bytes: bytes.length });
    if ("ready" in claim) throw new Error("Unexpected replay");
    const storageId = await test.run((ctx) => ctx.storage.store(new Blob([bytes], { type: `${mime}; scrub-site-media=${claim.tag}` })));
    await test.run((ctx) => ctx.db.patch(storageId, { contentType: `${mime}; scrub-site-media=${claim.tag}` }));
    await test.mutation(ops.finish, { assetId: ticket.assetId, lease: claim.lease, storageId, width: 20, height: 16, bytes: bytes.length, mime });
    return { assetId: ticket.assetId, storageId, tag: claim.tag };
  }

  it("uploads and revokes isolated branding slots while retaining legacy URL and ordinary edit behavior", async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://media.example.test");
    const { test, owner, otherOwner, companyId } = await fixture();
    const save = (changes: Partial<{ isPublished: boolean; media: MediaConfig; logoUrl: string; heroImageUrl: string; templateId: MiniSiteTemplateId }> = {}) =>
      test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, ...owner, companyId, ...changes });
    const lookup = () => test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    const legacyLogo = "https://images.example.test/logo.png";
    const legacyHero = "https://images.example.test/hero.jpg";
    await save({ logoUrl: legacyLogo, heroImageUrl: legacyHero });
    expect(await lookup()).toMatchObject({ logoUrl: legacyLogo, heroImageUrl: legacyHero });

    const upload = async (purpose: "logo" | "hero", requestId: string) => {
      const { assetId } = await stage(test, owner.sessionToken, requestId, purpose);
      return { assetId, alt: "" };
    };
    const logo = await upload("logo", "branding-logo");
    const hero = await upload("hero", "branding-hero");
    const stagedLogo = await test.run((ctx) => ctx.db.get(logo.assetId));
    const stagedLogoPath = `/microsite-media/${siteFields.slug}/branding/brand/logo/${stagedLogo!.publicKey}`;
    expect((await test.fetch(stagedLogoPath)).status).toBe(404);
    expect(await lookup()).toMatchObject({ logoUrl: legacyLogo, heroImageUrl: legacyHero });
    expect(await test.action(api.micrositeMediaFiles.preview, { sessionToken: otherOwner.sessionToken, assetId: logo.assetId })).toBeNull();
    await expect(save({ media: { ...EMPTY_MEDIA, branding: { logo: hero } } })).rejects.toThrow("unavailable");
    await save({ isPublished: false, media: { ...EMPTY_MEDIA, branding: { logo, hero } } });
    expect(await lookup()).toBeNull();
    expect(await test.query(api.queries.companySites.getMySite, { companyId, ...owner })).toMatchObject({ media: { branding: { logo, hero } } });
    await save({ templateId: "B", media: EMPTY_MEDIA });
    const view = (await lookup())!;
    expect(view).toMatchObject({ managedLogo: true, templateId: "B" });
    const logoPath = new URL(view.logoUrl!).pathname;
    const heroPath = new URL(view.heroImageUrl!).pathname;
    expect((await test.fetch(logoPath)).status).toBe(200);
    expect((await test.fetch(heroPath)).status).toBe(200);
    expect((await test.fetch(heroPath.replace("/hero/", "/logo/"))).status).toBe(404);
    for (const templateId of MINI_SITE_TEMPLATE_IDS) {
      await save({ templateId });
      expect(await lookup()).toMatchObject({ templateId, logoUrl: view.logoUrl, heroImageUrl: view.heroImageUrl });
    }
    await save({ isPublished: false });
    expect((await test.fetch(logoPath)).status).toBe(404);
    expect((await test.fetch(heroPath)).status).toBe(404);
    await save({ isPublished: true });

    const newLogo = await upload("logo", "new-branding-logo");
    expect((await test.fetch(logoPath)).status).toBe(200);
    await save({ media: { ...EMPTY_MEDIA, branding: { logo: newLogo, hero } } });
    expect((await test.fetch(logoPath)).status).toBe(404);
    expect((await test.fetch(heroPath)).status).toBe(200);
    const newLogoPath = new URL((await lookup())!.logoUrl!).pathname;
    await test.mutation(ops.setDeliverySuspension, { companyId, suspended: true });
    expect(await lookup()).toMatchObject({ logoUrl: null, heroImageUrl: null });
    expect((await test.fetch(newLogoPath)).status).toBe(404);
    await test.mutation(ops.setDeliverySuspension, { companyId, suspended: false });
    await save({ media: { ...EMPTY_MEDIA, branding: { hero } }, logoUrl: legacyLogo });
    expect(await lookup()).toMatchObject({ logoUrl: legacyLogo, heroImageUrl: view.heroImageUrl });
    expect((await test.fetch(newLogoPath)).status).toBe(404);
    await save({ media: { ...EMPTY_MEDIA, branding: {} } });
    expect(await lookup()).toMatchObject({ logoUrl: null, heroImageUrl: null });
    expect((await test.fetch(heroPath)).status).toBe(404);
    const retired = await test.run((ctx) => ctx.db.get(hero.assetId));
    expect(retired?.state).toBe("retired");
    await test.run((ctx) => ctx.db.patch(hero.assetId, { expiresAt: 0 }));
    await test.mutation(ops.cleanup, {});
    expect(await test.run((ctx) => ctx.db.system.get("_storage", retired!.storageId!))).toBeNull();
  });

  it.each([
    { slot: "logo", field: "logoUrl", opposite: "hero", oppositeField: "heroImageUrl" },
    { slot: "hero", field: "heroImageUrl", opposite: "logo", oppositeField: "logoUrl" },
  ] as const)("preserves $slot source precedence across legacy editor saves", async ({ slot, field, opposite, oppositeField }) => {
    vi.stubEnv("CONVEX_SITE_URL", "https://media.example.test");
    const { test, owner, companyId } = await fixture();
    const save = (changes: { media?: MediaConfig; logoUrl?: string; heroImageUrl?: string; isPublished?: boolean; templateId?: "A" | "B" }) =>
      test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, ...owner, companyId, ...changes });
    const lookup = () => test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    const editor = () => test.query(api.queries.companySites.getMySite, { companyId, ...owner });
    const upload = async (purpose: "logo" | "hero", requestId: string) => {
      const { assetId } = await stage(test, owner.sessionToken, requestId, purpose);
      return { assetId, alt: "" };
    };
    const first = await upload(slot, "precedence-first");
    const other = await upload(opposite, "precedence-opposite");
    const both = { [slot]: first, [opposite]: other };
    const onlyOther = { [opposite]: other };
    const legacyUrl = `https://images.example.test/${slot}.png`;
    const staleOppositeUrl = `https://images.example.test/${opposite}.png`;
    await save({ isPublished: false, media: { ...EMPTY_MEDIA, branding: both } });
    expect(await lookup()).toBeNull();
    await save({ isPublished: true });
    const published = (await lookup())!;
    const oldPath = new URL(published[field]!).pathname;
    const otherPath = new URL(published[oppositeField]!).pathname;
    expect((await test.fetch(oldPath)).status).toBe(200);

    await save({ templateId: "B", media: EMPTY_MEDIA, [field]: legacyUrl, [oppositeField]: staleOppositeUrl });
    expect(await lookup()).toMatchObject({ [field]: published[field], [oppositeField]: published[oppositeField] });
    expect(await editor()).toMatchObject({ media: { branding: both } });

    await save({ media: { ...EMPTY_MEDIA, branding: onlyOther }, [field]: legacyUrl });
    expect(await lookup()).toMatchObject({ [field]: legacyUrl, [oppositeField]: published[oppositeField] });
    expect((await test.fetch(oldPath)).status).toBe(404);
    await save({ media: { ...EMPTY_MEDIA, branding: onlyOther } });
    await save({ templateId: "A", media: EMPTY_MEDIA, [oppositeField]: staleOppositeUrl });
    expect(await lookup()).toMatchObject({ [field]: null, [oppositeField]: published[oppositeField] });
    expect((await editor())?.media?.branding?.[slot]).toBeUndefined();
    expect((await test.fetch(oldPath)).status).toBe(404);

    await save({ [field]: legacyUrl });
    const replacement = await upload(slot, "precedence-replacement");
    await save({ media: { ...EMPTY_MEDIA, branding: { ...onlyOther, [slot]: replacement } }, [field]: legacyUrl });
    const updated = (await lookup())!;
    const newPath = new URL(updated[field]!).pathname;
    expect(newPath).not.toBe(oldPath);
    expect(updated[oppositeField]).toBe(published[oppositeField]);
    expect((await editor())?.[field]).toBeUndefined();
    await save({ templateId: "B", [field]: legacyUrl, [oppositeField]: staleOppositeUrl });
    expect(await lookup()).toMatchObject({ [field]: updated[field], [oppositeField]: published[oppositeField] });
    expect((await test.fetch(newPath)).status).toBe(200);
    expect((await test.fetch(otherPath)).status).toBe(200);
    expect((await test.fetch(oldPath)).status).toBe(404);
  });

  it("publishes ordered mixed entries, hides incomplete and disabled entries, and checks the exact slot on delivery", async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://media.example.test");
    const { test, owner, companyId } = await fixture();
    const first = await stage(test, owner.sessionToken, "photo-one");
    const before = await stage(test, owner.sessionToken, "pair-before");
    const after = await stage(test, owner.sessionToken, "pair-after");
    const portrait = await stage(test, owner.sessionToken, "team-portrait", "portrait");
    const p = (assetId: Id<"micrositeMediaAssets">, alt: string) => ({ assetId, alt });
    const media: MediaConfig = {
      gallery: [
        { id: "pair", kind: "pair", title: "Kitchen", caption: "A fresh start", enabled: true, before: p(before.assetId, "Before"), after: p(after.assetId, "After") },
        { id: "photo", kind: "photo", title: "Sink", caption: "", enabled: true, image: p(first.assetId, "Clean sink") },
        { id: "incomplete", kind: "pair", title: "Incomplete", caption: "", enabled: true, before: p(before.assetId, "Not finished") },
        { id: "hidden", kind: "photo", title: "Hidden", caption: "", enabled: false, image: p(first.assetId, "Hidden") },
      ],
      team: [
        { id: "person", name: "Alex", role: "Owner", bio: "Local cleaner", enabled: true, portrait: p(portrait.assetId, "") },
        { id: "no-portrait", name: "Jo", role: "Cleaner", bio: "", enabled: true },
      ],
    };
    const write = api.mutations.companySites.upsertSite;
    const lookup = () => test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    const save = (change: Partial<{ media: MediaConfig; sections: typeof sections; isPublished: boolean }> = {}) =>
      test.mutation(write, { ...siteFields, companyId, ...owner, sections, media, ...change });
    expect(await lookup()).not.toHaveProperty("media");
    expect((await test.fetch("/microsite-media/bright-homes/gallery/pair/before/unknown")).status).toBe(404);
    await save();
    const view = (await lookup())!.media!;
    expect(view.gallery.map(({ id }) => id)).toEqual(["pair", "photo"]);
    expect(view.team[0].portrait?.alt).toBe("Alex");
    expect(view.team[1]).not.toHaveProperty("portrait");
    expect(JSON.stringify(view)).not.toMatch(/_storage|storageId|assetId|Incomplete|Hidden/);
    expect(await test.query(api.queries.companySites.getMySite, { companyId, ...owner })).toMatchObject({ media });
    const pair = view.gallery[0];
    if (pair.kind !== "pair") throw new Error("Pair missing");
    const beforePath = new URL(pair.before.url).pathname;
    const response = await test.fetch(beforePath);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toBe(mime);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(Array.from(bytes));
    expect((await test.fetch(beforePath.replace("/before/", "/after/"))).status).toBe(404);
    await test.mutation(ops.setDeliverySuspension, { companyId, suspended: true });
    expect((await test.fetch(beforePath)).status).toBe(404);
    expect((await lookup())?.media?.team[0]).not.toHaveProperty("portrait");
    await test.mutation(ops.setDeliverySuspension, { companyId, suspended: false });
    await save({ isPublished: false });
    expect((await test.fetch(beforePath)).status).toBe(404);
    await save({ sections: [{ id: "gallery", enabled: false }, sections[1]] });
    expect((await test.fetch(beforePath)).status).toBe(404);
    await save({ media: { ...media, gallery: [{ ...media.gallery[0], enabled: false }] } });
    expect((await test.fetch(beforePath)).status).toBe(404);
    const original = media.gallery[0];
    if (original.kind !== "pair") throw new Error("Pair missing");
    await save({ media: { ...media, gallery: [{ ...original, before: original.after, after: original.before }] } });
    expect((await test.fetch(beforePath)).status).toBe(404);
    const swapped = (await lookup())!.media!.gallery[0];
    expect(swapped.kind === "pair" && swapped.before.alt).toBe("After");
  });

  it("rejects unauthorized uploads, preview, cross-tenant references and over-quota reservations", async () => {
    const { test, owner, manager, otherOwner, otherCompany, companyId } = await fixture();
    const request = { requestId: "auth-check", bytes: 200_000, mime, purpose: "gallery" as const };
    await expect(test.mutation(mediaApi.begin, { ...request, sessionToken: "" })).rejects.toThrow();
    await expect(test.mutation(mediaApi.begin, { ...request, sessionToken: manager.sessionToken })).rejects.toThrow("Owner session required");
    await expect(test.mutation(mediaApi.begin, { ...request, sessionToken: owner.sessionToken, bytes: 600_001 })).rejects.toThrow("Invalid image size");
    const outside = await stage(test, otherOwner.sessionToken, "outside-photo");
    expect(await test.query(ops.previewFile, { sessionToken: owner.sessionToken, assetId: outside.assetId })).toBeNull();
    await expect(test.mutation(api.mutations.companySites.upsertSite, {
      ...siteFields, ...owner, companyId, sections,
      media: { gallery: [{ id: "photo", kind: "photo", enabled: true, title: "", caption: "", image: { assetId: outside.assetId, alt: "Photo" } }], team: [] },
    })).rejects.toThrow("image is unavailable");
    await expect(test.mutation(api.mutations.companySites.upsertSite, {
      ...siteFields, ...manager, companyId, sections, media: EMPTY_MEDIA,
    })).rejects.toThrow("Owner session required");
    await expect(test.mutation(api.mutations.companySites.upsertSite, {
      ...siteFields, ...owner, companyId: otherCompany, sections, media: EMPTY_MEDIA,
    })).rejects.toThrow("Access denied");
    for (let i = 0; i < 8; i++) await test.mutation(mediaApi.begin, { ...request, sessionToken: owner.sessionToken, requestId: `reserve-${i}` });
    await expect(test.mutation(mediaApi.begin, { ...request, sessionToken: owner.sessionToken })).rejects.toThrow("pending images");
    const replay = await test.mutation(mediaApi.begin, { ...request, sessionToken: owner.sessionToken, requestId: "reserve-0" });
    expect(replay.ready).toBeNull();
    const claimArgs = { sessionToken: owner.sessionToken, assetId: replay.assetId, bytes: request.bytes };
    for (let attempt = 0; attempt < 3; attempt++) {
      const claim = await test.mutation(ops.claim, claimArgs);
      if (!claim.lease) throw new Error("Expected an upload lease");
      await test.mutation(ops.release, { assetId: replay.assetId, lease: claim.lease });
    }
    await expect(test.mutation(ops.claim, claimArgs)).rejects.toThrow("retry limit");
    await test.run(async (ctx) => {
      const pending = await ctx.db.query("micrositeMediaAssets").withIndex("by_company_state_expiry", (q) => q.eq("companyId", companyId).eq("state", "pending")).take(8);
      for (const asset of pending) await ctx.db.patch(asset._id, { expiresAt: 0 });
      const hour = await ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", `microsite-media-hour:${companyId}`)).first();
      await ctx.db.patch(hour!._id, { count: MEDIA_LIMITS.uploadsPerHour });
    });
    await expect(test.mutation(mediaApi.begin, { ...request, sessionToken: owner.sessionToken })).rejects.toThrow("Rate limit exceeded");
  });

  it("settles a cancelled upload after storage, preserving unrelated and already registered files", async () => {
    const { test, owner } = await fixture();
    const { assetId } = await test.mutation(mediaApi.begin, {
      sessionToken: owner.sessionToken, requestId: "cancel-active-upload", purpose: "gallery", bytes: bytes.length, mime,
    });
    const claim = await test.mutation(ops.claim, { sessionToken: owner.sessionToken, assetId, bytes: bytes.length });
    if (!claim.lease) throw new Error("Expected an upload lease");
    await test.mutation(mediaApi.discard, { sessionToken: owner.sessionToken, assetId });
    const candidate = await test.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob([bytes], { type: mime }));
      await ctx.db.patch(id, { contentType: `${mime}; scrub-site-media=${claim.tag}` });
      return id;
    });
    const registered = await stage(test, owner.sessionToken, "registered-other");
    const finish = { assetId, lease: claim.lease, storageId: candidate, width: 10, height: 10, mime, bytes: bytes.length };
    await expect(test.mutation(ops.finish, finish)).rejects.toThrow("could not be registered");
    await test.mutation(ops.release, { assetId, lease: claim.lease, candidate: registered.storageId });
    expect(await test.run((ctx) => ctx.db.system.get("_storage", registered.storageId))).not.toBeNull();
    await test.mutation(ops.release, { assetId, lease: claim.lease, candidate });
    await test.mutation(ops.release, { assetId, lease: claim.lease, candidate });
    expect(await test.run((ctx) => ctx.db.system.get("_storage", candidate))).toBeNull();
    expect(await test.run((ctx) => ctx.db.get(assetId))).toMatchObject({ state: "retired" });

    const registeredAsset = await test.run((ctx) => ctx.db.get(registered.assetId));
    await test.mutation(ops.release, { assetId: registered.assetId, lease: "old-lease", candidate: registered.storageId });
    expect(await test.run((ctx) => ctx.db.get(registered.assetId))).toEqual(registeredAsset);
    expect(await test.run((ctx) => ctx.db.system.get("_storage", registered.storageId))).not.toBeNull();

    const abandoned = await test.mutation(mediaApi.begin, {
      sessionToken: owner.sessionToken, requestId: "abandoned-reservation", purpose: "gallery", bytes: bytes.length, mime,
    });
    await test.run((ctx) => ctx.db.patch(abandoned.assetId, { expiresAt: 0 }));
    await test.mutation(ops.cleanup, {});
    expect(await test.run((ctx) => ctx.db.get(abandoned.assetId))).toMatchObject({ state: "deleted" });
    expect(await test.run((ctx) => ctx.db.system.get("_storage", registered.storageId))).not.toBeNull();
  });

  it("keeps saved bytes through failed changes and discards only unreferenced or verified expired candidates", async () => {
    vi.stubEnv("CONVEX_SITE_URL", "https://media.example.test");
    const { test, owner, companyId } = await fixture();
    const old = await stage(test, owner.sessionToken, "saved-photo");
    const incoming = await stage(test, owner.sessionToken, "incoming-photo");
    const abandoned = await stage(test, owner.sessionToken, "abandoned-photo");
    const draft = (assetId: Id<"micrositeMediaAssets">): MediaConfig => ({
      gallery: [{ id: "photo", enabled: true, kind: "photo", title: "", caption: "", image: { assetId, alt: "Photo" } }], team: [],
    });
    const save = (media: MediaConfig) => test.mutation(api.mutations.companySites.upsertSite, { ...siteFields, ...owner, companyId, sections, media });
    await save(draft(old.assetId));
    const image = (await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug }))!.media!.gallery[0];
    if (image.kind !== "photo") throw new Error("Photo missing");
    const path = new URL(image.image.url).pathname;
    const invalid = draft(incoming.assetId);
    invalid.gallery.push(invalid.gallery[0]);
    await expect(save(invalid)).rejects.toThrow("identifier");
    await test.mutation(mediaApi.discard, { sessionToken: owner.sessionToken, assetId: old.assetId });
    expect((await test.fetch(path)).status).toBe(200);
    // Race a valid replacement with cleanup of another, expired staged image.
    await test.run((ctx) => ctx.db.patch(abandoned.assetId, { expiresAt: 0 }));
    await Promise.all([save(draft(incoming.assetId)), test.mutation(ops.cleanup, {})]);
    expect((await test.fetch(path)).status).toBe(404);
    expect(await test.run((ctx) => ctx.db.system.get("_storage", old.storageId))).not.toBeNull();
    expect(await test.run((ctx) => ctx.db.system.get("_storage", abandoned.storageId))).toBeNull();
    expect(await test.run((ctx) => ctx.db.system.get("_storage", incoming.storageId))).not.toBeNull();
    const orphan = await test.run((ctx) => ctx.storage.store(new Blob([bytes], { type: `${mime}; scrub-site-media=${abandoned.tag}` })));
    await test.run((ctx) => ctx.db.patch(orphan, { contentType: `${mime}; scrub-site-media=${abandoned.tag}` }));
    await expect(test.mutation(ops.reconcileOrphan, { assetId: abandoned.assetId, storageId: incoming.storageId })).rejects.toThrow("verified orphan");
    await expect(test.mutation(ops.reconcileOrphan, { assetId: abandoned.assetId, storageId: orphan })).resolves.toBe(true);
    await expect(test.mutation(ops.reconcileOrphan, { assetId: abandoned.assetId, storageId: orphan })).resolves.toBe(false);
  });
});

describe("microsite business presentation", () => {
  const description = "Dusting, floors, and kitchen surfaces.";
  const presentation: MiniSitePresentation = {
    serviceDetails: [{ index: 0, name: "Deep cleaning", description, included: "Kitchen", excluded: "Attic" }],
    hours: [{ day: "sunday", status: "closed" }, { day: "monday", status: "open", opens: "09:00", closes: "17:30" }, { day: "tuesday", status: "appointment" }],
    socials: [{ platform: "instagram", url: "https://www.instagram.com/bright.homes/" }],
    externalReviewsEnabled: true,
    externalReviews: [{ platform: "google", url: "https://www.google.com/maps/place/Bright+Homes" }],
    quote: { label: "Tell Us About Your Cleaning Needs", text: "Tell us how we can help." },
  };

  it("round-trips Phase 1 ordering and Phase 2 content, withholding hidden and incomplete entries", async () => {
    const { test, owner, companyId } = await fixture();
    const write = api.mutations.companySites.upsertSite;
    const publicQuery = api.queries.companySites.getBySlug;
    const phaseOne = [{ id: "faq", enabled: true, heading: "Your questions", entries: [{ id: "q", enabled: true, title: "Where?", body: "Tampa" }] }];
    await test.mutation(write, { ...siteFields, ...owner, companyId, sections: phaseOne });
    const settings = (await test.query(api.queries.companySites.getMySite, { ...owner, companyId }))!;
    const sections = [
      ...settings.sections!,
      { id: "businessHours", enabled: true },
      { id: "socialProfiles", enabled: true },
      { id: "policies", enabled: true, entries: [
        { id: "second", title: "Rescheduling", body: "Contact us to discuss changes.", enabled: true },
        { id: "hidden", title: "Hidden policy", body: "Private", enabled: false },
        { id: "incomplete", title: "Incomplete policy", body: "", enabled: true },
        { id: "first", title: "Access", body: "Tell us how to enter.", enabled: true },
      ] },
    ];
    await test.mutation(write, { ...siteFields, ...owner, companyId, sections, presentation });
    expect(await test.query(api.queries.companySites.getMySite, { ...owner, companyId })).toMatchObject({ sections, presentation });
    let site = (await test.query(publicQuery, { slug: siteFields.slug }))!;
    expect(site.publicRequestToken).toBe("bright-token");
    expect(site.sections[0]).toMatchObject({ id: "faq", heading: "Your questions" });
    expect(site.sections.find(({ id }) => id === "policies")?.entries?.map(({ title }) => title)).toEqual(["Rescheduling", "Access"]);
    expect(site.presentation?.hours?.map(({ day }) => day)).toEqual(["monday", "tuesday", "sunday"]);
    expect(site.presentation?.serviceDetails).toEqual([{ index: 0, description, included: "Kitchen", excluded: "Attic" }]);
    expect(site.presentation?.quote).toEqual(presentation.quote);
    expect(site.presentation?.socials).toEqual(presentation.socials);
    expect(site.presentation?.externalReviews).toEqual(presentation.externalReviews);

    const hiddenTypes = ["businessHours", "socialProfiles", "policies", "reviews", "services"];
    await test.mutation(write, { ...siteFields, ...owner, companyId, sections: [
      ...sections.filter(({ id }) => !hiddenTypes.includes(id)), ...hiddenTypes.map((id) => ({ id, enabled: false })),
    ], presentation });
    site = (await test.query(publicQuery, { slug: siteFields.slug }))!;
    expect(site.sections.some(({ id }) => hiddenTypes.includes(id))).toBe(false);
    expect(site.presentation).toEqual({ quote: presentation.quote });
    expect(JSON.stringify(site)).not.toMatch(/17:30|instagram|google.com|Hidden policy|Incomplete policy|Dusting/);
  });

  it("keeps presentation with legacy writes and removes details attached to a renamed service", async () => {
    const { test, owner, companyId } = await fixture();
    const write = api.mutations.companySites.upsertSite;
    await test.mutation(write, { ...siteFields, ...owner, companyId, presentation });
    await test.mutation(write, { ...siteFields, ...owner, companyId, bio: "Updated" });
    const site = await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug });
    expect(site?.presentation?.serviceDetails).toHaveLength(1);
    expect(site?.presentation).not.toHaveProperty("hours");
    expect(site?.presentation).not.toHaveProperty("socials");
    await test.mutation(write, { ...siteFields, ...owner, companyId, services: ["Move out"] });
    expect(await test.query(api.queries.companySites.getMySite, { ...owner, companyId })).toMatchObject({
      presentation: { ...presentation, serviceDetails: [] },
    });
  });

  it("omits headings and payloads for enabled but empty business hours and social profiles", async () => {
    const { test, owner, companyId } = await fixture();
    await test.mutation(api.mutations.companySites.upsertSite, {
      ...siteFields, ...owner, companyId, presentation: {},
      sections: [{ id: "businessHours", enabled: true, heading: "Hours draft" }, { id: "socialProfiles", enabled: true }],
    });
    const site = (await test.query(api.queries.companySites.getBySlug, { slug: siteFields.slug }))!;
    expect(site.sections.some(({ id }) => id === "businessHours" || id === "socialProfiles")).toBe(false);
    expect(site).not.toHaveProperty("presentation");
  });

  it("rejects unauthorized writes and invalid details, hours, profiles, and limits", async () => {
    const { test, owner, companyId, manager, otherOwner } = await fixture();
    const write = api.mutations.companySites.upsertSite;
    await expect(test.mutation(write, { ...siteFields, ...manager, companyId, presentation })).rejects.toThrow("Owner session required");
    await expect(test.mutation(write, { ...siteFields, ...otherOwner, companyId, presentation })).rejects.toThrow("Access denied");
    const bad: MiniSitePresentation[] = [
      { serviceDetails: [{ index: 0, name: "Unknown" }] },
      { serviceDetails: [{ index: 0, name: "Deep cleaning", description: "x".repeat(SITE_CONTENT_LIMITS.serviceText + 1) }] },
      { hours: [{ day: "monday", status: "open", opens: "18:00", closes: "07:00" }] },
      { hours: [{ day: "monday", status: "open", opens: "9:00", closes: "17:00" }] },
      { hours: [{ day: "monday", status: "closed" }, { day: "monday", status: "appointment" }] },
      { socials: [{ platform: "yelp", url: "https://www.yelp.com/biz/bright-homes" }] },
      { externalReviews: [{ platform: "google", url: "https://g.page/r/bright-homes/review" }] },
      { quote: { label: "x".repeat(SITE_CONTENT_LIMITS.quoteLabel + 1) } },
    ];
    for (const item of bad) {
      await expect(test.mutation(write, { ...siteFields, ...owner, companyId, presentation: item })).rejects.toThrow("INVALID_MINI_SITE_PRESENTATION");
    }
  });

  it.each<[MiniSiteProfile["platform"], string, boolean]>([
    ["facebook", "https://www.facebook.com/Bright.Homes", true],
    ["instagram", "https://www.instagram.com/bright.homes/", true],
    ["linkedin", "https://www.linkedin.com/company/bright-homes", true],
    ["tiktok", "https://www.tiktok.com/@brighthomes", true],
    ["youtube", "https://www.youtube.com/@brighthomes", true],
    ["google", "https://maps.app.goo.gl/AbcD", true],
    ["yelp", "https://www.yelp.com/biz/bright-homes", true],
    ["trustpilot", "https://www.trustpilot.com/review/bright-homes.example", true],
    ["instagram", "http://www.instagram.com/bright.homes/", false],
    ["instagram", "https://instagram.com.elsewhere.test/bright", false],
    ["instagram", "https://other.test@instagram.com/bright", false],
    ["instagram", "https://instagram.com:444/bright", false],
    ["youtube", "https://www.youtube.com/redirect?q=https://example.test", false],
    ["facebook", "https://www.facebook.com/l.php?u=https://example.test", false],
    ["google", "https://www.google.com/url?q=https://example.test", false],
    ["google", "https://g.page/r/bright/review", false],
    ["yelp", "javascript:alert(1)", false],
  ])("validates %s profile %s", (platform, url, valid) => {
    expect(Boolean(safeMiniSiteProfile({ platform, url }))).toBe(valid);
  });
});
describe("microsite appearance boundaries", () => {
  it("persists only normalized preferences and publishes them only for the matching site and quote token", async () => {
    vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "true");
    const fetch = vi.fn(() => { throw new Error("Unexpected HTTP request from appearance verification"); });
    vi.stubGlobal("fetch", fetch);
    const { test, owner, manager, otherOwner, companyId, otherCompany } = await fixture();
    const upsert = api.mutations.companySites.upsertSite;
    const publicSite = (slug = siteFields.slug) => test.query(api.queries.companySites.getBySlug, { slug });
    const quote = (token = "bright-token") => test.query(api.queries.clientRequests.getCompanyByRequestToken, { token });
    const payload = { ...siteFields, ...owner, companyId };
    expect((await publicSite())?.appearance).toBeUndefined();
    expect(await quote()).toEqual({ companyName: "Bright Homes", timezone: "America/New_York" });
    await test.mutation(upsert, { ...payload, bio: "Edited legacy copy" });
    expect((await publicSite())?.appearance).toBeUndefined();
    const appearance = { theme: "dark", accent: "#ABCDEF" } as const;
    await expect(test.mutation(upsert, { ...payload, ...manager, appearance })).rejects.toThrow();
    await expect(test.mutation(upsert, { ...payload, ...otherOwner, appearance })).rejects.toThrow();
    await expect(test.mutation(upsert, { ...payload, sessionToken: "invalid", appearance })).rejects.toThrow();
    await expect(test.mutation(upsert, { ...payload, appearance: { theme: "dark", accent: "#112233; color:red" } }))
      .rejects.toThrow("INVALID_MINI_SITE_APPEARANCE");
    expect((await publicSite())?.appearance).toBeUndefined();
    await test.mutation(upsert, { ...payload, appearance: { ...appearance, accent: " #abcdef " } });
    await test.mutation(upsert, { ...payload, templateId: "B" });
    expect((await publicSite())?.appearance).toEqual(appearance);
    expect(await quote()).toEqual({ companyName: "Bright Homes", timezone: "America/New_York", appearance });
    expect((await test.query(api.queries.companySites.getMySite, { ...owner, companyId }))?.appearance).toEqual(appearance);

    const { token: otherToken } = await test.mutation(api.mutations.companySites.ensurePublicRequestToken, { ...otherOwner, companyId: otherCompany });
    await test.mutation(upsert, { ...siteFields, ...otherOwner, companyId: otherCompany, slug: "other-cleaners" });
    expect((await publicSite("other-cleaners"))?.appearance).toBeUndefined();
    expect(await quote(otherToken)).toEqual({ companyName: "Other Company", timezone: "America/New_York" });
    expect(await quote("invalid")).toBeNull();

    await test.mutation(upsert, { ...payload, isPublished: false });
    expect(await publicSite()).toBeNull();
    expect(await quote()).toEqual({ companyName: "Bright Homes", timezone: "America/New_York" });
    await test.mutation(upsert, { ...payload, appearance: null });
    expect((await publicSite())?.appearance).toBeUndefined();
    expect(await quote()).toEqual({ companyName: "Bright Homes", timezone: "America/New_York" });
    expect(await test.run(ctx => ctx.db.system.query("_scheduled_functions").take(1))).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

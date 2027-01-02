import { resolveEstimatePropertyFacts } from "../estimatePropertyFacts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import {
  applicableQuestions,
  compatibleAnswers,
  normalizeGuided,
  snapshotGuided,
  validateRequestFactUse,
  type GuidedInput,
  type Category,
} from "../guidedIntake";
import {
  normalizePublicSubmission,
  publicSubmissionIdentity,
} from "../publicRequestSubmission";
const modules = import.meta.glob("../../**/*.ts");
const input = (): GuidedInput => ({
  version: 1,
  answers: [
    { questionId: "propertyType", value: "house" },
    { questionId: "bedrooms", value: 0 },
    { questionId: "bathrooms", value: 2.5 },
    { questionId: "areaSqFt", value: 1234.56 },
  ],
  contact: { city: " Harbor ", postalCode: " ab 12 ", method: "email" },
  preferences: { dateFlexibility: "unsure", frequency: "every_four_weeks" },
  interests: [],
});
beforeEach(() => {
  vi.stubEnv("TOKEN_PEPPER", "guided-private-pepper");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("External side effect forbidden");
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("curated intake", () => {
  it.each([
    "residential",
    "deep_clean",
    "str",
    "move_in_out",
    "commercial",
    "carpet",
    "organizing",
    "restocking",
    "custom",
  ] as Category[])("limits questions to %s", (category) => {
    const q = applicableQuestions(category);
    expect(q.length).toBeGreaterThan(0);
    expect(q.length).toBeLessThanOrEqual(13);
    expect(q.every((x) => x.categories.includes(category))).toBe(true);
    if (
      ["commercial", "carpet", "organizing", "restocking", "custom"].includes(
        category,
      )
    )
      expect(q.some((x) => x.id === "bedrooms")).toBe(false);
  });
  it("preserves compatible answers and removes hidden conditional answers", () => {
    const answers = [
      ...input().answers,
      { questionId: "bedCount", value: 5 },
      { questionId: "laundryRequirement", value: "needed" },
      { questionId: "laundryLocation", value: "on_site" },
    ];
    expect(compatibleAnswers("commercial", answers)).toEqual([
      { questionId: "areaSqFt", value: 1234.56 },
    ]);
    expect(
      compatibleAnswers(
        "str",
        answers.map((x) =>
          x.questionId === "laundryRequirement" ? { ...x, value: "none" } : x,
        ),
      ).some((x) => x.questionId === "laundryLocation"),
    ).toBe(false);
  });
  it("distinguishes unknown, zero, beds, bathrooms and estimating units", () => {
    const raw = input();
    raw.answers.push({ questionId: "bedCount", value: 7 });
    const snapshot = snapshotGuided(normalizeGuided(raw), "str", {});
    expect(snapshot.propertyFacts).toEqual({
      source: "customer_reported",
      approximate: true,
      bedrooms: 0,
      bedCount: 7,
      bathHalves: 5,
      areaHundredths: 123456,
    });
    raw.answers = raw.answers.map((a) =>
      a.questionId === "bedrooms" ? { ...a, value: null } : a,
    );
    expect(
      snapshotGuided(normalizeGuided(raw), "str", {}).propertyFacts.bedrooms,
    ).toBeUndefined();
  });
  it.each([
    { questionId: "bathrooms", value: 1.25 },
    { questionId: "bedrooms", value: 1.5 },
    { questionId: "bedrooms", value: 51 },
    { questionId: "invented", value: "hidden" },
    { questionId: "occupancy", value: "vacant" },
    { questionId: "propertyType", value: "forged" },
  ])("rejects invalid or inapplicable answer $questionId=$value", (answer) => {
    const x = input();
    x.answers = x.answers.filter((a) => a.questionId !== answer.questionId);
    x.answers.push(answer);
    expect(() =>
      snapshotGuided(normalizeGuided(x), "residential", {}),
    ).toThrow();
  });
  it("validates required contact, question, phone, date and frequency without coercing unknowns", () => {
    const x = input();
    expect(() =>
      normalizeGuided({ ...x, contact: { ...x.contact, city: " " } }),
    ).toThrow();
    expect(() =>
      snapshotGuided(normalizeGuided({ ...x, answers: [] }), "residential", {}),
    ).toThrow();
    expect(() =>
      snapshotGuided(
        normalizeGuided({ ...x, contact: { ...x.contact, method: "phone" } }),
        "residential",
        { phone: "12" },
      ),
    ).toThrow();
    expect(() =>
      snapshotGuided(
        normalizeGuided({
          ...x,
          preferences: { ...x.preferences, dateFlexibility: "preferred" },
        }),
        "residential",
        {},
      ),
    ).toThrow();
    expect(() =>
      snapshotGuided(
        normalizeGuided({
          ...x,
          preferences: { ...x.preferences, frequency: "other" },
        }),
        "residential",
        {},
      ),
    ).toThrow();
    expect(() =>
      snapshotGuided(
        normalizeGuided({
          ...x,
          preferences: { ...x.preferences, frequency: "quarterly" },
        }),
        "residential",
        {},
      ),
    ).toThrow();
  });
  it("normalizes equivalent answers and preserves meaningful cadence differences", () => {
    const x = input(),
      y = input();
    y.answers.reverse();
    y.contact.city = "Harbor";
    y.contact.postalCode = "AB 12";
    expect(normalizeGuided(x)).toEqual(normalizeGuided(y));
    const identity = (guidedIntake: GuidedInput) =>
      publicSubmissionIdentity(
        normalizePublicSubmission({
          requesterName: "Jordan",
          requesterEmail: "jordan@example.test",
          guidedIntake,
        }),
      );
    expect(identity(x)).toBe(identity(y));
    expect(identity(x)).not.toBe(
      identity({
        ...x,
        preferences: { ...x.preferences, frequency: "monthly" },
      }),
    );
  });
  it("rejects duplicate, oversized, non-finite and hidden data", () => {
    const x = input();
    expect(() =>
      normalizeGuided({ ...x, answers: [...x.answers, ...x.answers] }),
    ).toThrow();
    expect(() =>
      normalizeGuided({
        ...x,
        answers: [{ questionId: "areaSqFt", value: Infinity }],
      }),
    ).toThrow();
    expect(() =>
      normalizeGuided({
        ...x,
        answers: [{ questionId: "scope", value: "x".repeat(1001) }],
      }),
    ).toThrow();
    expect(() =>
      snapshotGuided(
        normalizeGuided({
          ...x,
          preferences: { ...x.preferences, frequencyNotes: "hidden" },
        }),
        "residential",
        {},
      ),
    ).toThrow();
  });
  it("keeps the exact legacy identity representation", () => {
    expect(
      publicSubmissionIdentity(
        normalizePublicSubmission({
          requesterName: "Jordan",
          requesterEmail: "jordan@example.test",
        }),
      ),
    ).toBe(
      '{"version":1,"input":{"requesterName":"Jordan","requesterEmail":"jordan@example.test","propertySnapshot":{},"requestedAddOns":[]}}',
    );
  });
});
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const company = await db.insert("companies", {
      name: "Harbor Home Care",
      timezone: "UTC",
      publicRequestToken: "harbor-link",
      tier: "scrub_solo",
      subscriptionStatus: "active",
      subscriptionIdentityState: "verified",
      currentPeriodEnd: Date.now() + 86400000,
    });
    const foreign = await db.insert("companies", {
      name: "Cedar Home Care",
      timezone: "UTC",
      tier: "scrub_solo",
      subscriptionStatus: "active",
      subscriptionIdentityState: "verified",
      currentPeriodEnd: Date.now() + 86400000,
    });
    const staff = async (
      role: "owner" | "manager",
      allowed: boolean,
      companyId = company,
    ) => {
      const userId = await db.insert("users", {
        companyId,
        name: "Jordan Lee",
        email: `${role}-${allowed}@example.test`,
        passwordHash: "unused",
        status: "active",
        role,
        canManageSalesAndCommercial: allowed,
      });
      const sessionToken = `${role}-${allowed}-${companyId}`;
      await db.insert("authSessions", {
        principalType: "staff",
        userId,
        tokenHash: await hashTokenForLookup(sessionToken),
        version: 1,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        expiresAt: Date.now() + 86400000,
        idleExpiresAt: Date.now() + 86400000,
      });
      return { userId, sessionToken };
    };
    const owner = await staff("owner", true),
      manager = await staff("manager", true),
      denied = await staff("manager", false),
      other = await staff("owner", true, foreign);
    const site = await db.insert("companySites", {
      companyId: company,
      slug: "harbor-care",
      templateId: "A",
      brandName: "Harbor Home Care",
      bio: "",
      serviceArea: "",
      isPublished: false,
      serviceDefinitions: [
        {
          id: "service-home",
          name: "Home care",
          category: "residential",
          icon: "home",
          requestEnabled: true,
          archived: false,
          displayOrder: 0,
        },
      ],
      serviceRevision: 1,
    });
    return { company, foreign, owner, manager, denied, other, site };
  });
  vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", ids.company);
  const payload = {
    token: "harbor-link",
    submissionKey: "guided_submission_key_001",
    requesterName: "Jordan",
    requesterEmail: "jordan@example.test",
    requestedServiceId: "service-home",
    guidedIntake: input(),
  };
  return { t, ...ids, payload };
}
describe("guided request transactions", () => {
  it("commits only one request and owner notification under concurrent replay", async () => {
    const f = await setup();
    const results = await Promise.all([
      f.t.mutation(
        api.mutations.clientRequests.createClientRequestByToken,
        f.payload,
      ),
      f.t.mutation(
        api.mutations.clientRequests.createClientRequestByToken,
        f.payload,
      ),
    ]);
    expect(results[0]).toBe(results[1]);
    const state = await f.t.run(async ({ db }) => ({
      requests: await db.query("clientRequests").collect(),
      notifications: await db.query("notifications").collect(),
      jobs: await db.query("jobs").collect(),
      properties: await db.query("properties").collect(),
      clients: await db.query("clientRelationships").collect(),
      estimates: await db.query("smartEstimates").collect(),
      walkthroughs: await db.query("walkthroughs").collect(),
      proposals: await db.query("proposals").collect(),
      invoices: await db.query("invoices").collect(),
      schedules: await db.query("residentialSchedules").collect(),
    }));
    expect(state.requests).toHaveLength(1);
    expect(state.notifications).toHaveLength(1);
    for (const [name, rows] of Object.entries(state))
      if (!["requests", "notifications"].includes(name))
        expect(rows, name).toHaveLength(0);
    expect(state.requests[0].guidedIntake?.propertyFacts.bedrooms).toBe(0);
    expect(state.requests[0].publicSubmissionIdentity).toContain('"version":2');
  });
  it("recovers after archival, elapsed dates, rollout removal and subscription restriction without touching counters", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T12:00:00Z") });
    const f = await setup();
    const addon = await f.t.run(({ db }) =>
      db.insert("companyAddOns", {
        companyId: f.company,
        name: "Windows",
        priceCents: 1000,
        pricingMethod: "flat",
        isActive: true,
        isPublic: true,
        displayOrder: 0,
        createdByUserId: f.owner.userId,
        createdAt: 100,
        updatedAt: 100,
      }),
    );
    const payload = {
      ...f.payload,
      requestedDate: "2027-01-02",
      guidedIntake: {
        ...input(),
        preferences: {
          ...input().preferences,
          dateFlexibility: "preferred" as const,
        },
      },
      requestedAddOns: [
        { companyAddOnId: addon, selectionVersion: (100).toString(36) },
      ],
    };
    const id = await f.t.mutation(
      api.mutations.clientRequests.createClientRequestByToken,
      payload,
    );
    const limits = await f.t.run(({ db }) => db.query("rateLimits").collect());
    await f.t.run(async ({ db }) => {
      await db.patch(addon, { isActive: false });
      await db.patch(f.site, { serviceDefinitions: [] });
      await db.patch(f.company, {
        subscriptionStatus: "canceled",
        currentPeriodEnd: 0,
      });
    });
    vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
    vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", "");
    expect(
      await f.t.mutation(
        api.mutations.clientRequests.createClientRequestByToken,
        payload,
      ),
    ).toBe(id);
    expect(await f.t.run(({ db }) => db.query("rateLimits").collect())).toEqual(
      limits,
    );
    await expect(
      f.t.mutation(api.mutations.clientRequests.createClientRequestByToken, {
        ...payload,
        guidedIntake: {
          ...payload.guidedIntake,
          contact: { ...payload.guidedIntake.contact, city: "Changed" },
        },
      }),
    ).rejects.toThrow(/CONFLICT/);
  });
  it("validates activation and cross-company catalog references atomically", async () => {
    const f = await setup();
    await expect(
      f.t.mutation(api.mutations.clientRequests.createClientRequestByToken, {
        ...f.payload,
        requestedServiceId: "foreign-service",
      }),
    ).rejects.toThrow();
    vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", "");
    await expect(
      f.t.mutation(
        api.mutations.clientRequests.createClientRequestByToken,
        f.payload,
      ),
    ).rejects.toThrow();
    expect(
      await f.t.run(({ db }) => db.query("notifications").collect()),
    ).toHaveLength(0);
    const legacy = {
      ...f.payload,
      guidedIntake: undefined,
      requestedServiceId: undefined,
    };
    const id = await f.t.mutation(
      api.mutations.clientRequests.createClientRequestByToken,
      legacy,
    );
    expect(
      await f.t.mutation(
        api.mutations.clientRequests.createClientRequestByToken,
        legacy,
      ),
    ).toBe(id);
  });
  it("requires explicit authorized fact use and preserves request, property, and estimate conflicts", async () => {
    const f = await setup();
    const requestId = await f.t.mutation(
      api.mutations.clientRequests.createClientRequestByToken,
      f.payload,
    );
    const view = await f.t.query(api.mutations.smartEstimates.getWork, {
      ...f.owner,
      requestId,
    });
    expect(view.reportedIntake?.propertyFacts.areaHundredths).toBe(123456);
    const args = {
      ...f.owner,
      requestId,
      operationKey: "fact_apply_key_001",
      estimate: {
        input: {
          strategy: "flat" as const,
          cadence: "one_time" as const,
          baseCents: 20000,
          bedrooms: 0,
          areaHundredths: 123456,
        },
        context: { quoteBasis: "one_time" as const },
        customerFactUse: {
          requestId,
          fields: ["areaHundredths" as const, "bedrooms" as const],
        },
      },
    };
    await expect(
      f.t.mutation(api.mutations.smartEstimates.saveWork, {
        ...args,
        ...f.denied,
      }),
    ).rejects.toThrow(/permission/i);
    await expect(
      f.t.mutation(api.mutations.smartEstimates.saveWork, {
        ...args,
        ...f.other,
      }),
    ).rejects.toThrow(/unavailable/i);
    await expect(
      f.t.mutation(api.mutations.smartEstimates.saveWork, {
        ...args,
        estimate: {
          ...args.estimate,
          input: { ...args.estimate.input, areaHundredths: 100 },
        },
      }),
    ).rejects.toThrow(/fact changed/);
    const saved = await f.t.mutation(api.mutations.smartEstimates.saveWork, {
      ...args,
      ...f.manager,
    });
    expect(saved.status).toBe("saved");
    const estimate = await f.t.run(({ db }) => db.get(saved.estimateId!));
    expect(estimate?.customerFactUse).toEqual(args.estimate.customerFactUse);
    const conflict = await f.t.mutation(api.mutations.smartEstimates.saveWork, {
      ...args,
      estimateId: saved.estimateId,
      operationKey: "fact_apply_key_002",
      expectedEstimateRevision: 0,
    });
    expect(conflict.status).toBe("conflict");
    expect(
      await f.t.run(({ db }) => db.query("properties").collect()),
    ).toHaveLength(0);
    expect(
      (await f.t.run(({ db }) => db.get(requestId)))?.guidedIntake,
    ).toEqual(view.reportedIntake);
  });
});

it("applies reviewed facts to walkthrough drafts with provenance and preserves owner scope", async () => {
  const f = await setup();
  const requestId = await f.t.mutation(
    api.mutations.clientRequests.createClientRequestByToken,
    f.payload,
  );
  const saved = await f.t.mutation(api.mutations.smartEstimates.saveWork, {
    ...f.manager,
    requestId,
    operationKey: "walkthrough_fact_use_001",
    observations: {
      title: "Site review",
      scopeNotes: "Owner-entered scope",
      squareFootage: 1234.56,
      bedrooms: 0,
      bathrooms: 2.5,
      customerFactUse: {
        requestId,
        fields: ["areaHundredths", "bedrooms", "bathHalves"],
      },
    },
  });
  const row = await f.t.run(({ db }) => db.get(saved.walkthroughId!));
  expect(row).toMatchObject({
    scopeNotes: "Owner-entered scope",
    squareFootage: 1234.56,
    bedrooms: 0,
    bathrooms: 2.5,
    customerFactUse: {
      requestId,
      fields: ["areaHundredths", "bedrooms", "bathHalves"],
    },
  });
  expect(
    await f.t.run(({ db }) => db.query("properties").collect()),
  ).toHaveLength(0);
});
it("keeps deep-clean service selection independent of commercial property classification", () => {
  const x = input();
  x.answers = x.answers.map((a) =>
    a.questionId === "propertyType" ? { ...a, value: "commercial" } : a,
  );
  const cleaned = compatibleAnswers("deep_clean", x.answers);
  expect(
    cleaned.some(
      (a) => a.questionId === "bedrooms" || a.questionId === "bathrooms",
    ),
  ).toBe(false);
  expect(
    snapshotGuided(
      normalizeGuided({ ...x, answers: cleaned }),
      "deep_clean",
      {},
    ).propertyFacts.bedrooms,
  ).toBeUndefined();
});

it("preserves customer-reported provenance in resolved primary and conflicting walkthrough facts", () => {
  const reported = {
    squareFootage: 1200,
    bedrooms: 0,
    bathrooms: 1.5,
    customerFactUse: { fields: ["areaHundredths", "bedrooms", "bathHalves"] },
  };
  expect(resolveEstimatePropertyFacts(null, reported)).toMatchObject({
    areaHundredths: { value: 120000, source: "customer_reported" },
    bedrooms: { value: 0, source: "customer_reported" },
    bathHalves: { value: 3, source: "customer_reported" },
  });
  expect(
    resolveEstimatePropertyFacts({ squareFootage: 1500 }, reported)
      .areaHundredths,
  ).toEqual({
    value: 150000,
    source: "property",
    alternative: { value: 120000, source: "customer_reported" },
  });
  expect(
    resolveEstimatePropertyFacts(null, { squareFootage: 1200 }).areaHundredths
      ?.source,
  ).toBe("walkthrough");
});

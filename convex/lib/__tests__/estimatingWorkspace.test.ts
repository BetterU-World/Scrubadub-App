import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import sharp from "sharp";
import { photoTag } from "../walkthroughMediaModel";
import { hashTokenForLookup } from "../tokenHash";
import type { FunctionArgs } from "convex/server";

const modules = import.meta.glob("../../**/*.ts");
const save = api.mutations.smartEstimates.saveQuick;
type Save = FunctionArgs<typeof save>;
beforeEach(() => {
  vi.stubEnv("TOKEN_PEPPER", "quick-estimate-test-pepper");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected external side effect");
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup(
  tier: "scrub_solo" | "scrub_team" | "scrub_pro" = "scrub_solo",
) {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const ids = await t.run(async (ctx) => {
    const companyId = await ctx.db.insert("companies", {
      name: "Quick",
      timezone: "UTC",
      tier,
      subscriptionStatus: "active",
      subscriptionIdentityState: "verified",
      currentPeriodEnd: now + 86400000,
    });
    const foreignCompany = await ctx.db.insert("companies", {
      name: "Other",
      timezone: "UTC",
    });
    async function staff(
      email: string,
      fields: {
        role: "owner" | "manager";
        canManageSalesAndCommercial?: boolean;
        canManageClients?: boolean;
      },
    ) {
      const userId = await ctx.db.insert("users", {
        companyId,
        status: "active",
        email,
        name: email,
        passwordHash: "unused",
        ...fields,
      });
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId,
        version: 1,
        tokenHash: await hashTokenForLookup(email),
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + 86400000,
        idleExpiresAt: now + 86400000,
      });
      return { userId, sessionToken: email };
    }
    const owner = await staff("owner@test.dev", { role: "owner" });
    const sales = await staff("sales@test.dev", {
      role: "manager",
      canManageSalesAndCommercial: true,
    });
    const viewer = await staff("viewer@test.dev", { role: "manager" });
    const relation = (companyId: typeof foreignCompany, name: string) =>
      ctx.db.insert("clientRelationships", {
        companyId,
        displayName: name,
        primaryContactName: name,
        email: `${name}@test.dev`,
        clientType: "residential",
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
    const relationshipId = await relation(companyId, "client");
    const anotherRelationship = await relation(companyId, "another");
    const foreignRelationship = await relation(foreignCompany, "foreign");
    const property = (
      companyId: typeof foreignCompany,
      clientRelationshipId: typeof relationshipId,
    ) =>
      ctx.db.insert("properties", {
        companyId,
        clientRelationshipId,
        name: "Home",
        type: "residential",
        address: "1 Main",
        amenities: [],
        active: true,
      });
    const propertyId = await property(companyId, relationshipId);
    const foreignProperty = await property(foreignCompany, foreignRelationship);
    const mismatchedProperty = await property(companyId, anotherRelationship);
    const profileId = await ctx.db.insert("smartPricingProfiles", {
      companyId: foreignCompany,
    });
    const foreignProfile = await ctx.db.insert("smartPricingProfileRevisions", {
      companyId: foreignCompany,
      profileId,
      name: "Foreign",
      defaults: { strategy: "flat", cadence: "one_time", baseCents: 100 },
      createdAt: now,
      createdBy: owner.userId,
    });
    return {
      companyId,
      owner,
      sales,
      viewer,
      relationshipId,
      foreignRelationship,
      propertyId,
      foreignProperty,
      mismatchedProperty,
      foreignProfile,
    };
  });
  const args: Save = {
    ...ids.owner,
    idempotencyKey: "quick_estimate_operation_001",
    input: { strategy: "flat", cadence: "one_time", baseCents: 20000 },
    leadType: "residential",
    customer: {
      kind: "prospect",
      name: " Real Prospect ",
      email: " Prospect@Test.dev ",
    },
    address: " 2 Main ",
  };
  return { t, ...ids, args };
}

async function counts(s: Awaited<ReturnType<typeof setup>>) {
  return s.t.run(async (ctx) =>
    Object.fromEntries(
      await Promise.all(
        (
          [
            "clientRequests",
            "smartEstimates",
            "smartEstimateRevisions",
            "clientRelationships",
            "properties",
            "walkthroughs",
            "proposals",
            "jobs",
            "invoices",
            "clientUsers",
            "notifications",
          ] as const
        ).map(async (table) => [
          table,
          (await ctx.db.query(table).collect()).length,
        ]),
      ),
    ),
  );
}

const work = api.mutations.smartEstimates;
const estimate = {
  input: { strategy: "flat", cadence: "one_time", baseCents: 20000 },
  context: { quoteBasis: "one_time" },
} as const;
const observations = {
  title: "Inspection",
  scopeNotes: "Kitchen needs detailed cleaning",
  rooms: [{ name: "Kitchen", roomType: "kitchen", condition: "Heavy soil" }],
};
const newTarget = {
  kind: "new",
  customer: { kind: "prospect", name: "Sam", email: "sam@example.test" },
  leadType: "residential",
} as const;
type Setup = Awaited<ReturnType<typeof setup>>;
function op(
  s: Setup,
  r: {
    estimateId?: any;
    walkthroughId?: any;
    estimateRevision?: number;
    walkthroughRevision?: number;
  } = {},
  key = "workspace_save_001",
) {
  return {
    ...s.owner,
    estimateId: r.estimateId,
    walkthroughId: r.walkthroughId,
    expectedEstimateRevision: r.estimateRevision,
    expectedWalkthroughRevision: r.walkthroughRevision,
    operationKey: key.padEnd(20, "_"),
  };
}
describe("connected estimating workspace", () => {
  it("rejects implicit request reparenting and safely attaches after explicit association", async () => {
    const s = await setup();
    const e = await s.t.mutation(work.saveWork, { ...op(s), estimate });
    const w = await s.t.mutation(work.saveWork, {
      ...op(s, {}, "separate_walk_001"),
      observations,
    });
    const boundWalk = await s.t.mutation(work.associateWork, {
      ...op(s, w, "bind_walk_request_001"),
      target: newTarget,
    });
    const before = await counts(s);
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, e, "implicit_request_001"),
        requestId: boundWalk.requestId,
        estimate,
      }),
    ).rejects.toThrow("explicitly");
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, e, "implicit_request_002"),
        walkthroughId: w.walkthroughId,
        expectedWalkthroughRevision: boundWalk.walkthroughRevision,
        attach: true,
      }),
    ).rejects.toThrow("explicitly");
    expect(await counts(s)).toEqual(before);
    const boundEstimate = await s.t.mutation(work.associateWork, {
      ...op(s, e, "bind_est_request_001"),
      target: { kind: "existing", requestId: boundWalk.requestId! },
    });
    const attached = await s.t.mutation(work.saveWork, {
      ...op(s, boundEstimate, "attach_bound_pair_001"),
      walkthroughId: w.walkthroughId,
      expectedWalkthroughRevision: boundWalk.walkthroughRevision,
      attach: true,
    });
    const reloaded = await s.t.query(work.getWork, {
      ...s.owner,
      estimateId: e.estimateId,
    });
    expect(reloaded).toMatchObject({
      estimateId: e.estimateId,
      walkthroughId: w.walkthroughId,
      requestId: boundWalk.requestId,
      attachmentRequired: false,
    });
    expect(attached.status).toBe("saved");
    expect(await counts(s)).toEqual(before);
  });
  it("serializes concurrent creation to one estimate/walkthrough pair", async () => {
    const s = await setup(),
      args = { ...op(s), estimate, observations };
    const results = await Promise.all([
      s.t.mutation(work.saveWork, args),
      s.t.mutation(work.saveWork, args),
    ]);
    expect(results[0].estimateId).toBe(results[1].estimateId);
    expect(results[0].walkthroughId).toBe(results[1].walkthroughId);
    expect(results.map((r) => r.status).sort()).toEqual(["recovered", "saved"]);
    expect(await counts(s)).toMatchObject({
      smartEstimates: 1,
      walkthroughs: 1,
      clientRequests: 0,
      clientRelationships: 3,
      properties: 3,
    });
  });
  it("requires explicit attachment, preserves the same ID and prevents a second estimate on a walkthrough", async () => {
    const s = await setup(),
      a = await s.t.mutation(work.saveWork, { ...op(s), estimate });
    const w = await s.t.mutation(work.saveWork, {
      ...op(s, {}, "walkthrough_creation_002"),
      observations,
    });
    const selector = {
      ...s.owner,
      estimateId: a.estimateId,
      walkthroughId: w.walkthroughId,
    };
    expect((await s.t.query(work.getWork, selector)).attachmentRequired).toBe(
      true,
    );
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, a, "implicit_attach_001"),
        walkthroughId: w.walkthroughId,
        expectedWalkthroughRevision: w.walkthroughRevision,
        estimate,
      }),
    ).rejects.toThrow("explicitly");
    const linked = await s.t.mutation(work.saveWork, {
      ...op(s, a, "explicit_attach_001"),
      walkthroughId: w.walkthroughId,
      expectedWalkthroughRevision: w.walkthroughRevision,
      attach: true,
    });
    expect(linked).toMatchObject({
      estimateId: a.estimateId,
      walkthroughId: w.walkthroughId,
      status: "saved",
    });
    const other = await s.t.mutation(work.saveWork, {
      ...op(s, {}, "other_estimate_001"),
      estimate,
    });
    const occupied = await s.t.mutation(work.saveWork, {
      ...op(s, other, "occupied_attach_001"),
      walkthroughId: w.walkthroughId,
      expectedWalkthroughRevision: linked.walkthroughRevision,
      attach: true,
    });
    expect(occupied.status).toBe("occupied");
    expect(occupied.walkthroughId).toBeUndefined();
    expect(await counts(s)).toMatchObject({
      smartEstimates: 2,
      walkthroughs: 1,
    });
  });
  it("preserves historical URL references when other walkthrough observations change", async () => {
    const s = await setup(),
      a = await s.t.mutation(work.saveWork, { ...op(s), observations });
    await s.t.run((ctx) =>
      ctx.db.patch(a.walkthroughId!, {
        photos: [
          {
            url: "http://historical.example.test/reference.jpg",
            uploadedAt: 1,
            caption: "Existing reference",
          },
        ],
      }),
    );
    const view = await s.t.query(work.getWork, {
      ...s.owner,
      walkthroughId: a.walkthroughId,
    });
    await s.t.mutation(work.saveWork, {
      ...op(s, a, "legacy_photo_edit_001"),
      observations: {
        ...view.observations!,
        riskNotes: "Keep existing photos",
      },
    });
    expect(
      (
        await s.t.query(work.getWork, {
          ...s.owner,
          walkthroughId: a.walkthroughId,
        })
      ).observations?.photos,
    ).toEqual(view.observations?.photos);
  });
  it("retains per-service quote context in approval and blocks implicit recurring proposal conversion", async () => {
    const s = await setup(),
      a = await s.t.mutation(work.saveQuick, s.args);
    const r = await s.t.mutation(work.saveWork, {
      ...op(s, { estimateId: a.estimateId, estimateRevision: 1 }),
      estimate: {
        ...estimate,
        context: { quoteBasis: "per_service", frequency: "weekly" },
      },
    });
    const revisionId = await s.t.mutation(work.previewApprove, {
      ...s.owner,
      estimateId: a.estimateId,
      expectedDraftRevision: r.estimateRevision!,
    });
    expect(
      (await s.t.run((ctx) => ctx.db.get(revisionId)))?.serviceContext,
    ).toMatchObject({ quoteBasis: "per_service", frequency: "weekly" });
    const proposalId = await s.t.mutation(
      api.mutations.proposals.createProposalFromLead,
      { ...s.owner, clientRequestId: a.requestId },
    );
    const proposal = await s.t.run((ctx) => ctx.db.get(proposalId)),
      before = await counts(s);
    await expect(
      s.t.mutation(work.previewApply, {
        ...s.owner,
        estimateId: a.estimateId,
        revisionId,
        proposalId,
        expectedProposalRevision: proposal!.updatedAt,
      }),
    ).rejects.toThrow("explicit conversion");
    expect(await counts(s)).toEqual(before);
    expect(await s.t.run((ctx) => ctx.db.get(proposalId))).toEqual(proposal);
  });
  it("saves blank and partial pricing without business side effects or an empty walkthrough", async () => {
    const s = await setup(),
      before = await counts(s);
    const r = await s.t.mutation(work.saveWork, {
      ...op(s),
      estimate: {
        ...estimate,
        input: {
          strategy: "flat",
          cadence: "one_time",
          bedrooms: 3,
          bathHalves: 5,
        },
      },
    });
    expect(r).toMatchObject({ status: "saved", estimateRevision: 1 });
    expect(r.walkthroughId).toBeUndefined();
    expect(await counts(s)).toEqual({ ...before, smartEstimates: 1 });
    const view = await s.t.query(work.getWork, {
      ...s.owner,
      estimateId: r.estimateId,
    });
    expect(view.estimate?.input).toMatchObject({ bedrooms: 3, bathHalves: 5 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("saves standalone observations; discovers them; later attaches pricing to the same work", async () => {
    const s = await setup(),
      before = await counts(s);
    const w = await s.t.mutation(work.saveWork, { ...op(s), observations });
    expect(w.estimateId).toBeUndefined();
    expect(w.walkthroughRevision).toBe(1);
    expect(await counts(s)).toEqual({ ...before, walkthroughs: 1 });
    const list = await s.t.query(work.listWork, {
      ...s.owner,
      kind: "walkthroughs",
      archived: false,
      paginationOpts: { cursor: null, numItems: 25 },
    });
    expect(list.page).toMatchObject([
      { walkthroughId: w.walkthroughId, title: observations.title },
    ]);
    const both = await s.t.mutation(work.saveWork, {
      ...op(s, w, "add_pricing_001"),
      estimate,
    });
    expect(both.walkthroughId).toBe(w.walkthroughId);
    expect(both.estimateId).toBeDefined();
    expect(
      (
        await s.t.query(work.listWork, {
          ...s.owner,
          kind: "walkthroughs",
          archived: false,
          paginationOpts: { cursor: null, numItems: 25 },
        })
      ).page,
    ).toHaveLength(0);
    expect(
      (
        await s.t.query(work.listWork, {
          ...s.owner,
          kind: "estimates",
          archived: false,
          paginationOpts: { cursor: null, numItems: 25 },
        })
      ).page,
    ).toHaveLength(1);
  });
  it("estimate-first progression preserves ID; stale walkthrough revision prevents the entire combined Save", async () => {
    const s = await setup();
    const a = await s.t.mutation(work.saveWork, { ...op(s), estimate });
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, a, "add_observations_001"),
      observations,
    });
    expect(b.estimateId).toBe(a.estimateId);
    expect(b.estimateRevision).toBe(2);
    await s.t.mutation(work.saveWork, {
      ...op(s, b, "update_walkthrough_001"),
      observations: { ...observations, riskNotes: "New observation" },
    });
    const before = await counts(s);
    expect(
      await s.t.mutation(work.saveWork, {
        ...op(s, b, "stale_combined_001"),
        estimate: {
          ...estimate,
          input: { ...estimate.input, baseCents: 25000 },
        },
        observations,
      }),
    ).toMatchObject({ status: "conflict" });
    expect(await counts(s)).toEqual(before);
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .estimate?.input.baseCents,
    ).toBe(20000);
  });
  it("rolls back creation on an invalid profile, invalid photo or meaningless walkthrough", async () => {
    const s = await setup(),
      before = await counts(s);
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s),
        estimate: { ...estimate, profileRevisionId: s.foreignProfile },
        observations,
      }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s),
        estimate,
        observations: {
          ...observations,
          photos: [{ url: "javascript:alert(1)" }],
        },
      }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s),
        observations: {
          title: "Only title",
          bedrooms: 3,
          rooms: [{ name: "", roomType: "" }],
        },
      }),
    ).rejects.toThrow();
    expect(await counts(s)).toEqual(before);
  });
  it("recovers an actual committed transaction, ignores revised retry inputs, accepts a fresh operation", async () => {
    const s = await setup(),
      args = { ...op(s), estimate, observations };
    let committed:
      | Awaited<ReturnType<typeof s.t.mutation<typeof work.saveWork>>>
      | undefined;
    await expect(
      (async () => {
        committed = await s.t.mutation(work.saveWork, args);
        throw Error("Discarded committed response");
      })(),
    ).rejects.toThrow("Discarded");
    const revised = {
      ...estimate,
      input: { ...estimate.input, baseCents: 25000 },
      prospect: { name: "Revised", email: "partial" },
    };
    const recovered = await s.t.mutation(work.saveWork, {
      ...args,
      estimate: revised,
    });
    expect(recovered).toMatchObject({
      status: "recovered",
      estimateId: committed!.estimateId,
      walkthroughId: committed!.walkthroughId,
    });
    expect(
      (
        await s.t.query(work.getWork, {
          ...s.owner,
          estimateId: recovered.estimateId,
        })
      ).estimate?.input.baseCents,
    ).toBe(20000);
    const fresh = await s.t.mutation(work.saveWork, {
      ...op(s, recovered, "fresh_operation_001"),
      estimate: revised,
    });
    expect(fresh.estimateId).toBe(committed!.estimateId);
    expect(
      (
        await s.t.query(work.getWork, {
          ...s.owner,
          estimateId: fresh.estimateId,
        })
      ).estimate,
    ).toMatchObject({
      input: { baseCents: 25000 },
      prospect: { name: "Revised" },
    });
    expect(await counts(s)).toMatchObject({
      smartEstimates: 1,
      walkthroughs: 1,
      clientRequests: 0,
    });
  });
  it("preserves creation receipts after archive/restore and rejects old update/archive bypasses", async () => {
    const s = await setup(),
      a = await s.t.mutation(work.saveWork, {
        ...op(s),
        estimate,
        observations,
      });
    const archived = await s.t.mutation(work.archiveWork, {
      ...op(s, a, "archive_work_001"),
      archived: true,
    });
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .archived,
    ).toBe(true);
    expect(
      await s.t.mutation(work.saveWork, { ...op(s), estimate }),
    ).toMatchObject({ status: "recovered", estimateId: a.estimateId });
    const restored = await s.t.mutation(work.archiveWork, {
      ...op(s, archived, "restore_work_001"),
      archived: false,
    });
    await expect(
      s.t.mutation(api.mutations.walkthroughs.archive, {
        ...s.owner,
        walkthroughId: a.walkthroughId!,
      }),
    ).rejects.toThrow("changed");
    await expect(
      s.t.mutation(api.mutations.walkthroughs.update, {
        ...s.owner,
        walkthroughId: a.walkthroughId!,
        title: "stale",
        walkthroughType: "residential",
      }),
    ).rejects.toThrow("changed");
    const update = {
      ...s.owner,
      walkthroughId: a.walkthroughId!,
      expectedRevision: restored.walkthroughRevision,
      title: "Reparent",
      walkthroughType: "residential" as const,
      propertyId: s.propertyId,
    };
    await expect(
      s.t.mutation(api.mutations.walkthroughs.update, update),
    ).rejects.toThrow("together");
  });
  it("preserves private client/location selection on atomic request association", async () => {
    const s = await setup();
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      estimate: {
        ...estimate,
        propertyId: s.propertyId,
        clientRelationshipId: s.relationshipId,
      },
      observations,
    });
    const linked = await s.t.mutation(work.associateWork, {
      ...op(s, a, "association_001"),
      target: {
        kind: "new",
        customer: {
          kind: "existing",
          relationshipId: s.relationshipId,
          propertyId: s.propertyId,
        },
        leadType: "residential",
      },
    });
    expect(linked).toMatchObject({
      status: "saved",
      estimateId: a.estimateId,
      walkthroughId: a.walkthroughId,
    });
    const view = await s.t.query(work.getWork, {
      ...s.owner,
      estimateId: a.estimateId,
    });
    expect(view).toMatchObject({
      propertyId: s.propertyId,
      clientRelationshipId: s.relationshipId,
    });
    expect(
      await s.t.mutation(work.associateWork, {
        ...op(s, a, "association_001"),
        target: newTarget,
      }),
    ).toMatchObject({ status: "recovered", requestId: linked.requestId });
    expect(await counts(s)).toMatchObject({
      clientRequests: 1,
      smartEstimates: 1,
      walkthroughs: 1,
    });
  });
  it("rejects occupied/foreign/mismatched associations and retains records atomically", async () => {
    const s = await setup(),
      existing = await s.t.mutation(work.saveQuick, s.args);
    const a = await s.t.mutation(work.saveWork, {
        ...op(s),
        estimate,
        observations,
      }),
      before = await counts(s);
    expect(
      await s.t.mutation(work.associateWork, {
        ...op(s, a),
        target: { kind: "existing", requestId: existing.requestId },
      }),
    ).toMatchObject({ status: "occupied" });
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, a, "foreign_ref_001"),
        estimate: {
          ...estimate,
          propertyId: s.foreignProperty,
          clientRelationshipId: s.foreignRelationship,
        },
      }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, a, "mismatch_ref_001"),
        estimate: {
          ...estimate,
          propertyId: s.mismatchedProperty,
          clientRelationshipId: s.relationshipId,
        },
      }),
    ).rejects.toThrow();
    expect(await counts(s)).toEqual(before);
  });
  it("guards property correction with independent permission and server baseline; does not reprice", async () => {
    const s = await setup();
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      estimate: {
        ...estimate,
        propertyId: s.propertyId,
        clientRelationshipId: s.relationshipId,
      },
    });
    const args = {
      estimateId: a.estimateId,
      expected: { address: "1 Main" },
      values: { address: "Corrected", squareFootage: 1400 },
    };
    await expect(
      s.t.mutation(work.correctWorkProperty, { ...s.sales, ...args }),
    ).rejects.toThrow("permission");
    await s.t.mutation(work.correctWorkProperty, { ...s.owner, ...args });
    await expect(
      s.t.mutation(work.correctWorkProperty, { ...s.owner, ...args }),
    ).rejects.toThrow("changed");
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .estimate?.input.baseCents,
    ).toBe(20000);
  });
  it("sales-only manager can read safe catalog fields but cannot configure it; viewers denied", async () => {
    const s = await setup();
    const values = {
      name: "Internal extra",
      pricingMethod: "flat" as const,
      priceCents: 3000,
      isActive: true,
      isPublic: false,
      internalNotes: "secret",
      estimatedDurationMinutes: 30,
    };
    const addOnId = await s.t.mutation(api.mutations.companyAddOns.create, {
      ...s.owner,
      ...values,
    });
    const items = await s.t.query(api.queries.companyAddOns.forSales, s.sales);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ _id: addOnId, name: values.name });
    expect(Object.keys(items[0]).sort()).toEqual([
      "_id",
      "name",
      "priceCents",
      "pricingMethod",
      "selectionVersion",
    ]);
    await expect(
      s.t.query(api.queries.companyAddOns.list, s.sales),
    ).rejects.toThrow("configuration");
    await expect(
      s.t.mutation(api.mutations.companyAddOns.update, {
        ...s.sales,
        ...values,
        addOnId,
      }),
    ).rejects.toThrow("configuration");
    await expect(
      s.t.query(api.queries.companyAddOns.forSales, s.viewer),
    ).rejects.toThrow();
    expect(
      (await s.t.query(api.queries.companyAddOns.forSales, s.owner))[0],
    ).not.toHaveProperty("internalNotes");
  });
  it("denies no-sales, cross-actor, restricted and released-off writes", async () => {
    const s = await setup(),
      before = await counts(s);
    await expect(
      s.t.mutation(work.saveWork, { ...op(s), ...s.viewer, estimate }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s),
        sessionToken: s.sales.sessionToken,
        estimate,
      }),
    ).rejects.toThrow();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "false");
    await expect(
      s.t.mutation(work.saveWork, { ...op(s), estimate }),
    ).rejects.toThrow();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
    await s.t.run((ctx) =>
      ctx.db.patch(s.companyId, { subscriptionStatus: "canceled" }),
    );
    await expect(
      s.t.mutation(work.saveWork, { ...op(s), estimate }),
    ).rejects.toThrow();
    expect(await counts(s)).toEqual(before);
  });
});

describe("durable estimate-owned extras", () => {
  const extra = (id = "oven", cents = 5000) => ({
    line: {
      lineItemId: id,
      sourceType: "custom" as const,
      name: id,
      pricingMethod: "flat" as const,
      unitPriceCents: cents,
      billingCadence: "one_time" as const,
    },
    chargeBasis: "one_time" as const,
  });
  it("preserves selections and canonical identities through recovery, fresh edits, archive, walkthrough attachment and linking", async () => {
    const s = await setup(),
      before = await counts(s);
    const selections = [extra(), extra("linen", 1500)];
    const initial = {
      ...op(s, {}, "extras_create_001"),
      estimate: { ...estimate, addOnSelections: selections },
    };
    const a = await s.t.mutation(work.saveWork, initial);
    expect(await counts(s)).toEqual({ ...before, smartEstimates: 1 });
    expect(
      (await s.t.query(work.getWork, { ...s.sales, estimateId: a.estimateId }))
        .estimate?.addOnSelections,
    ).toEqual(selections);
    const revised = [extra("linen", 2500), extra("oven", 6000)];
    expect(
      (
        await s.t.mutation(work.saveWork, {
          ...initial,
          estimate: { ...estimate, addOnSelections: revised },
        })
      ).status,
    ).toBe("recovered");
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .estimate?.addOnSelections,
    ).toEqual(selections);
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, a, "extras_update_001"),
      ...s.sales,
      estimate: { ...estimate, addOnSelections: revised },
      observations,
    });
    const archived = await s.t.mutation(work.archiveWork, {
      ...op(s, b, "extras_archive_001"),
      archived: true,
    });
    const restored = await s.t.mutation(work.archiveWork, {
      ...op(s, archived, "extras_restore_001"),
      archived: false,
    });
    const linked = await s.t.mutation(work.associateWork, {
      ...op(s, restored, "extras_associate_001"),
      target: newTarget,
    });
    expect(linked.estimateId).toBe(a.estimateId);
    expect(linked.walkthroughId).toBe(b.walkthroughId);
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .estimate?.addOnSelections,
    ).toEqual(revised);
    expect(await counts(s)).toMatchObject({
      smartEstimates: 1,
      clientRequests: 1,
      walkthroughs: 1,
      smartEstimateRevisions: 0,
      proposals: 0,
      jobs: 0,
      invoices: 0,
    });
  });
  it("pins catalog snapshots, survives catalog changes/archive, rejects stale/new/foreign selections atomically", async () => {
    const s = await setup();
    const addOnId = await s.t.mutation(api.mutations.companyAddOns.create, {
      ...s.owner,
      name: "Oven",
      pricingMethod: "flat",
      priceCents: 5000,
      isActive: true,
      isPublic: false,
    });
    const [item] = await s.t.query(api.queries.companyAddOns.forSales, s.sales);
    const selected = {
      ...extra(),
      line: {
        ...extra().line,
        sourceType: "catalog" as const,
        sourceCompanyAddOnId: addOnId,
        name: item.name,
      },
      catalogVersion: item.selectionVersion,
    };
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      ...s.sales,
      estimate: { ...estimate, addOnSelections: [selected] },
    });
    const old = (
      await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId })
    ).estimate!;
    expect(old.addOnSelections?.[0].catalogSnapshot).toMatchObject({
      name: "Oven",
      unitPriceCents: 5000,
    });
    await s.t.run((ctx) =>
      ctx.db.patch(addOnId, { priceCents: 8000, updatedAt: Date.now() + 1000 }),
    );
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, a, "catalog_pinned_001"),
      estimate: {
        ...old,
        addOnSelections: [
          {
            ...old.addOnSelections![0],
            catalogSnapshot: {
              name: "forged",
              pricingMethod: "flat",
              unitPriceCents: 1,
            },
          },
        ],
      },
    });
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .estimate?.addOnSelections,
    ).toEqual(old.addOnSelections);
    const [changed] = await s.t.query(
      api.queries.companyAddOns.forSales,
      s.sales,
    );
    const refreshed = {
      ...selected,
      catalogVersion: changed.selectionVersion,
      line: { ...selected.line, unitPriceCents: 8000 },
    };
    const c = await s.t.mutation(work.saveWork, {
      ...op(s, b, "catalog_refresh_001"),
      estimate: { ...estimate, addOnSelections: [refreshed] },
    });
    expect(
      (await s.t.query(work.getWork, { ...s.owner, estimateId: a.estimateId }))
        .estimate?.addOnSelections?.[0].catalogSnapshot?.unitPriceCents,
    ).toBe(8000);
    const before = await counts(s);
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, {}, "catalog_stale_001"),
        estimate: { ...estimate, addOnSelections: [selected] },
      }),
    ).rejects.toThrow("changed");
    await s.t.run((ctx) =>
      ctx.db.patch(addOnId, { isActive: false, archivedAt: Date.now() }),
    );
    await s.t.mutation(work.saveWork, {
      ...op(s, c, "catalog_archived_retained"),
      estimate: { ...estimate, addOnSelections: [refreshed] },
    });
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, {}, "catalog_archived_new"),
        estimate: { ...estimate, addOnSelections: [refreshed] },
      }),
    ).rejects.toThrow("unavailable");
    await s.t.run(async (ctx) =>
      ctx.db.patch(addOnId, {
        companyId: (await ctx.db.get(s.foreignRelationship))!.companyId,
        isActive: true,
        archivedAt: undefined,
      }),
    );
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, {}, "catalog_foreign_new"),
        estimate: { ...estimate, addOnSelections: [refreshed] },
      }),
    ).rejects.toThrow("unavailable");
    expect(await counts(s)).toEqual(before);
  });
  it("rejects unresolved approval, snapshots immutable selections and explicitly previews atomic stable proposal application", async () => {
    const s = await setup();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID", s.companyId);
    const pending = {
      ...extra(),
      line: { ...extra().line, pricingMethod: "starting_at" as const },
    };
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      estimate: { ...estimate, addOnSelections: [pending] },
    });
    const linked = await s.t.mutation(work.associateWork, {
      ...op(s, a, "handoff_associate_001"),
      target: newTarget,
    });
    const proposalId = await s.t.mutation(
      api.mutations.proposals.createProposalFromLead,
      { ...s.owner, clientRequestId: linked.requestId! },
    );
    await expect(
      s.t.mutation(work.previewApprove, {
        ...s.owner,
        estimateId: a.estimateId!,
        expectedDraftRevision: linked.estimateRevision!,
        snapshotVersion: 2,
      }),
    ).rejects.toThrow("Finalize");
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, linked, "handoff_finalize_001"),
      estimate: {
        ...(
          await s.t.query(work.getWork, {
            ...s.owner,
            estimateId: a.estimateId,
          })
        ).estimate!,
        addOnSelections: [extra()],
      },
    });
    const revisionId = await s.t.mutation(work.previewApprove, {
      ...s.sales,
      estimateId: a.estimateId!,
      expectedDraftRevision: b.estimateRevision!,
      snapshotVersion: 2,
    });
    const snapshot = await s.t.run((ctx) => ctx.db.get(revisionId));
    expect(snapshot).toMatchObject({
      approvalVersion: 2,
      selectionSnapshot: [extra()],
      approvedBaseCents: 20000,
    });
    const manual = extra("manual", 1000).line;
    await s.t.run((ctx) =>
      ctx.db.patch(proposalId, { addOnLineItems: [manual] }),
    );
    const target = (await s.t.run((ctx) => ctx.db.get(proposalId)))!;
    const args = {
      ...s.sales,
      estimateId: a.estimateId!,
      revisionId,
      proposalId,
      expectedProposalRevision: target.updatedAt,
    };
    await expect(s.t.mutation(work.previewApply, args)).rejects.toThrow(
      "Review",
    );
    const view = await s.t.mutation(work.previewTransfer, args);
    expect(view.changes[0].action).toBe("add");
    const results = await Promise.all([
      s.t.mutation(work.previewApply, {
        ...args,
        expectedPreview: view.digest,
      }),
      s.t.mutation(work.previewApply, {
        ...args,
        expectedPreview: view.digest,
      }),
    ]);
    expect(results[0]).toBe(results[1]);
    const applied = (await s.t.run((ctx) => ctx.db.get(proposalId)))!;
    expect(applied.addOnLineItems).toHaveLength(2);
    expect(applied.addOnLineItems![0]).toEqual(manual);
    expect(applied.addOnLineItems![1].lineItemId).toBe(
      `estimate_${a.estimateId}_oven`,
    );
    await s.t.run((ctx) =>
      ctx.db.patch(proposalId, {
        updatedAt: applied.updatedAt + 1,
        addOnLineItems: [
          manual,
          { ...applied.addOnLineItems![1], unitPriceCents: 6000 },
        ],
      }),
    );
    await expect(
      s.t.mutation(work.previewApply, {
        ...args,
        expectedPreview: view.digest,
      }),
    ).rejects.toThrow("changed");
    const conflict = await s.t.mutation(work.previewTransfer, {
      ...args,
      expectedProposalRevision: applied.updatedAt + 1,
    });
    expect(conflict.conflicts).toBe(1);
    await s.t.mutation(work.saveWork, {
      ...op(s, b, "handoff_new_edit_001"),
      estimate: {
        ...(
          await s.t.query(work.getWork, {
            ...s.owner,
            estimateId: a.estimateId,
          })
        ).estimate!,
        addOnSelections: [extra("oven", 7000)],
      },
    });
    expect(
      (
        await s.t.query(api.queries.smartEstimatePreview.workspace, {
          ...s.owner,
          clientRequestId: linked.requestId!,
        })
      ).approval?.stale,
    ).toBe(true);
    expect(await s.t.run((ctx) => ctx.db.get(revisionId))).toEqual(snapshot);
    const before = await counts(s);
    await expect(
      s.t.mutation(work.previewTransfer, {
        ...args,
        expectedProposalRevision: applied.updatedAt + 1,
      }),
    ).rejects.toThrow("stale");
    expect(await counts(s)).toEqual(before);
  });
  it("denies unsafe per-service conversion even on an otherwise valid approved quote", async () => {
    const s = await setup();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID", s.companyId);
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      estimate: {
        ...estimate,
        context: { quoteBasis: "per_service" },
        addOnSelections: [],
      },
    });
    const b = await s.t.mutation(work.associateWork, {
      ...op(s, a, "recurring_associate"),
      target: newTarget,
    });
    const proposalId = await s.t.mutation(
      api.mutations.proposals.createProposalFromLead,
      { ...s.owner, clientRequestId: b.requestId! },
    );
    const revisionId = await s.t.mutation(work.previewApprove, {
      ...s.owner,
      estimateId: a.estimateId!,
      expectedDraftRevision: b.estimateRevision!,
      snapshotVersion: 2,
    });
    const proposal = (await s.t.run((ctx) => ctx.db.get(proposalId)))!;
    await expect(
      s.t.mutation(work.previewTransfer, {
        ...s.owner,
        estimateId: a.estimateId!,
        revisionId,
        proposalId,
        expectedProposalRevision: proposal.updatedAt,
      }),
    ).rejects.toThrow("conversion");
    expect(await s.t.run((ctx) => ctx.db.get(proposalId))).toEqual(proposal);
  });
});

describe("versioned estimate proposal boundaries", () => {
  it("keeps supported monthly application, rejects issued targets and rolls stale previews back", async () => {
    const s = await setup();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID", s.companyId);
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      estimate: {
        input: { strategy: "flat", cadence: "monthly", baseCents: 15000 },
        context: { quoteBasis: "monthly" },
        addOnSelections: [
          {
            chargeBasis: "monthly",
            line: {
              lineItemId: "linen",
              sourceType: "custom",
              name: "Linen",
              pricingMethod: "per_unit",
              unitPriceCents: 1500,
              unitLabel: "bag",
              quantity: 2,
              billingCadence: "monthly",
            },
          },
        ],
      },
    });
    const b = await s.t.mutation(work.associateWork, {
      ...op(s, a, "monthly_associate_001"),
      target: { ...newTarget, leadType: "commercial" },
    });
    const proposalId = await s.t.mutation(
      api.mutations.proposals.createProposalFromLead,
      { ...s.owner, clientRequestId: b.requestId! },
    );
    const revisionId = await s.t.mutation(work.previewApprove, {
      ...s.owner,
      estimateId: a.estimateId!,
      expectedDraftRevision: b.estimateRevision!,
      snapshotVersion: 2,
    });
    const proposal = (await s.t.run((ctx) => ctx.db.get(proposalId)))!;
    const args = {
      ...s.owner,
      estimateId: a.estimateId!,
      revisionId,
      proposalId,
      expectedProposalRevision: proposal.updatedAt,
    };
    const view = await s.t.mutation(work.previewTransfer, args);
    await s.t.run((ctx) =>
      ctx.db.patch(proposalId, {
        updatedAt: proposal.updatedAt + 1,
        title: "Changed after review",
      }),
    );
    const changed = await s.t.run((ctx) => ctx.db.get(proposalId));
    await expect(
      s.t.mutation(work.previewApply, {
        ...args,
        expectedPreview: view.digest,
      }),
    ).rejects.toThrow("changed");
    expect(await s.t.run((ctx) => ctx.db.get(proposalId))).toEqual(changed);
    const reviewed = {
      ...args,
      expectedProposalRevision: proposal.updatedAt + 1,
    };
    const fresh = await s.t.mutation(work.previewTransfer, reviewed);
    await s.t.mutation(work.previewApply, {
      ...reviewed,
      expectedPreview: fresh.digest,
    });
    const applied = (await s.t.run((ctx) => ctx.db.get(proposalId)))!;
    expect(applied).toMatchObject({
      monthlyPriceCents: 15000,
      addOnLineItems: [
        {
          lineItemId: `estimate_${a.estimateId}_linen`,
          quantity: 2,
          billingCadence: "monthly",
        },
      ],
    });
    await s.t.run((ctx) => ctx.db.patch(proposalId, { status: "sent" }));
    const issued = await s.t.run((ctx) => ctx.db.get(proposalId));
    await expect(
      s.t.mutation(work.previewApply, {
        ...reviewed,
        expectedPreview: fresh.digest,
      }),
    ).rejects.toThrow("draft");
    expect(await s.t.run((ctx) => ctx.db.get(proposalId))).toEqual(issued);
  });
});

describe("private walkthrough photo lifecycle", () => {
  const media = api.walkthroughMedia,
    files = api.walkthroughMediaFiles;
  async function bytes(color = "red") {
    const b = await sharp({
      create: { width: 24, height: 16, channels: 3, background: color },
    })
      .jpeg()
      .withExif({ IFD0: { Copyright: "private location metadata" } })
      .toBuffer();
    return b.buffer.slice(
      b.byteOffset,
      b.byteOffset + b.byteLength,
    ) as ArrayBuffer;
  }
  async function upload(
    s: Setup,
    key = "photo_upload_operation_001",
    auth = s.owner,
  ) {
    const mediaId = await s.t.mutation(media.begin, {
      ...auth,
      operationKey: key,
      mime: "image/jpeg",
    }); // convex-test 0.0.40 omits Blob.type in _storage; emulate the real metadata at this boundary only.
    const runtime = (globalThis as any).Convex,
      original = runtime.jsSyscall;
    const spy = vi
      .spyOn(runtime, "jsSyscall")
      .mockImplementation(async (op: any, args: any) => {
        const result = await original(op, args);
        if (op === "storage/storeBlob")
          await s.t.run((ctx) =>
            ctx.db.patch(result, { contentType: args.blob.type }),
          );
        return result;
      });
    try {
      await s.t.action(files.upload, { ...auth, mediaId, data: await bytes() });
    } finally {
      spy.mockRestore();
    }
    return mediaId;
  }
  it("uploads with server validation before photo-only Save, preserves same IDs through reload, pricing, archive and association", async () => {
    const s = await setup(),
      before = await counts(s),
      id = await upload(s, undefined, s.sales);
    expect(await counts(s)).toEqual(before);
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).toBeNull();
    const ready = await s.t.action(files.read, { ...s.sales, mediaId: id });
    expect(ready?.data.byteLength).toBeGreaterThan(0);
    const metadata = await sharp(Buffer.from(ready!.data)).metadata();
    expect(metadata.exif).toBeUndefined();
    const photos = [
      { mediaId: id, caption: "Kitchen grease", area: "Kitchen" },
    ];
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      ...s.sales,
      observations: { title: "Site", privatePhotos: photos },
    });
    expect(a.estimateId).toBeUndefined();
    expect(await counts(s)).toMatchObject({ ...before, walkthroughs: 1 });
    expect(
      (
        await s.t.query(work.getWork, {
          ...s.owner,
          walkthroughId: a.walkthroughId,
        })
      ).observations?.privatePhotos,
    ).toEqual(photos);
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).not.toBeNull();
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, a, "photo_add_price_001"),
      estimate,
    });
    expect(b.walkthroughId).toBe(a.walkthroughId);
    const c = await s.t.mutation(work.archiveWork, {
      ...op(s, b, "photo_archive_001"),
      archived: true,
    });
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).not.toBeNull();
    const d = await s.t.mutation(work.archiveWork, {
      ...op(s, c, "photo_restore_001"),
      archived: false,
    });
    const e = await s.t.mutation(work.associateWork, {
      ...op(s, d, "photo_associate_001"),
      target: newTarget,
    });
    expect(e.estimateId).toBe(b.estimateId);
    expect(e.walkthroughId).toBe(a.walkthroughId);
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.walkthroughId).toBe(
      a.walkthroughId,
    );
    expect(await counts(s)).toMatchObject({
      walkthroughs: 1,
      smartEstimates: 1,
      clientRequests: 1,
      proposals: 0,
      jobs: 0,
      invoices: 0,
    });
  });
  it("rejects unauthorized, foreign, arbitrary and wrong-walkthrough attachment without partial records", async () => {
    const s = await setup();
    await expect(
      s.t.mutation(media.begin, {
        ...s.viewer,
        operationKey: "denied_photo_upload_001",
        mime: "image/jpeg",
      }),
    ).rejects.toThrow();
    const id = await upload(s),
      before = await counts(s);
    const foreign = (await s.t.run((ctx) => ctx.db.get(s.foreignRelationship)))!
      .companyId;
    await s.t.run((ctx) =>
      ctx.db.patch(s.sales.userId, { companyId: foreign }),
    );
    await expect(
      s.t.action(files.read, { ...s.sales, mediaId: id }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(media.cancel, { ...s.sales, mediaId: id }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s),
        ...s.sales,
        estimate,
        observations: { title: "Other", privatePhotos: [{ mediaId: id }] },
      }),
    ).rejects.toThrow();
    expect(await counts(s)).toEqual(before);
    const raw = await s.t.run((ctx) =>
      ctx.storage.store(new Blob(["raw"], { type: "image/jpeg" })),
    );
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, {}, "arbitrary_attachment_001"),
        estimate,
        observations: {
          title: "Invalid",
          privatePhotos: [{ mediaId: raw as any }],
        },
      }),
    ).rejects.toThrow();
    const pending = await s.t.mutation(media.begin, {
      ...s.owner,
      operationKey: "unvalidated_photo_001",
      mime: "image/jpeg",
    });
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s),
        estimate,
        observations: {
          title: "Pending",
          privatePhotos: [{ mediaId: pending }],
        },
      }),
    ).rejects.toThrow("ready");
    expect(await counts(s)).toEqual(before);
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      observations: { title: "First", privatePhotos: [{ mediaId: id }] },
    });
    await expect(
      s.t.mutation(work.saveWork, {
        ...op(s, {}, "wrong_walk_photo_001"),
        observations: { title: "Second", privatePhotos: [{ mediaId: id }] },
      }),
    ).rejects.toThrow("ready");
    expect(await counts(s)).toMatchObject({ ...before, walkthroughs: 1 });
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.walkthroughId).toBe(
      a.walkthroughId,
    );
  });
  it("makes finalization and lost-response Save retries idempotent while retaining original canonical bytes and captions", async () => {
    const s = await setup(),
      id = await upload(s);
    const first = await s.t.run((ctx) => ctx.db.get(id));
    await s.t.action(files.upload, {
      ...s.owner,
      mediaId: id,
      data: await bytes("blue"),
    });
    expect(await s.t.run((ctx) => ctx.db.get(id))).toEqual(first);
    const key = {
      ...op(s),
      observations: {
        title: "Photos",
        privatePhotos: [{ mediaId: id, caption: "Original" }],
      },
    };
    const a = await s.t.mutation(work.saveWork, key);
    const recovery = await s.t.mutation(work.saveWork, {
      ...key,
      observations: {
        ...key.observations,
        privatePhotos: [{ mediaId: id, caption: "Revised local" }],
      },
    });
    expect(recovery.status).toBe("recovered");
    expect(recovery.walkthroughId).toBe(a.walkthroughId);
    expect(
      (
        await s.t.query(work.getWork, {
          ...s.owner,
          walkthroughId: a.walkthroughId,
        })
      ).observations?.privatePhotos?.[0].caption,
    ).toBe("Original");
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, a, "fresh_photo_edits_001"),
      observations: {
        title: "Photos",
        privatePhotos: [{ mediaId: id, caption: "Revised local" }],
      },
    });
    expect(b.walkthroughId).toBe(a.walkthroughId);
    expect(
      (
        await s.t.query(work.getWork, {
          ...s.owner,
          walkthroughId: a.walkthroughId,
        })
      ).observations?.privatePhotos?.[0].caption,
    ).toBe("Revised local");
    expect(await counts(s)).toMatchObject({
      walkthroughs: 1,
      smartEstimates: 0,
    });
  });
  it("rejects malformed, oversized, misleading and arbitrary-storage finalizations; cancellation wins an in-flight finalizer", async () => {
    const s = await setup(),
      id = await s.t.mutation(media.begin, {
        ...s.owner,
        operationKey: "invalid_photo_operation",
        mime: "image/png",
      });
    await expect(
      s.t.action(files.upload, {
        ...s.owner,
        mediaId: id,
        data: await bytes(),
      }),
    ).rejects.toThrow();
    await expect(
      s.t.action(files.upload, {
        ...s.owner,
        mediaId: id,
        data: new ArrayBuffer(600001),
      }),
    ).rejects.toThrow();
    await expect(
      s.t.action(files.upload, {
        ...s.owner,
        mediaId: id,
        data: new TextEncoder().encode("not a photo").buffer,
      }),
    ).rejects.toThrow();
    const claim = await s.t.mutation(internal.walkthroughMedia.claim, {
      ...s.owner,
      mediaId: id,
    });
    const raw = await s.t.run((ctx) =>
      ctx.storage.store(new Blob(["raw"], { type: "image/png" })),
    );
    const finish = {
      ...s.owner,
      mediaId: id,
      lease: claim.lease,
      storageId: raw,
      mime: "image/png" as const,
      bytes: 3,
      width: 1,
      height: 1,
    };
    await expect(
      s.t.mutation(internal.walkthroughMedia.finish, finish),
    ).rejects.toThrow("finalization");
    await s.t.mutation(media.cancel, { ...s.owner, mediaId: id });
    await expect(
      s.t.mutation(internal.walkthroughMedia.finish, finish),
    ).rejects.toThrow();
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).toBeNull();
    expect(await counts(s)).toMatchObject({
      walkthroughs: 0,
      smartEstimates: 0,
    });
  });
  it("rolls a stale combined Save back without attaching ready media or rewriting pricing", async () => {
    const s = await setup(),
      a = await s.t.mutation(work.saveWork, {
        ...op(s),
        estimate,
        observations: { title: "Original", scopeNotes: "Inspection" },
      }),
      id = await upload(s);
    const b = await s.t.mutation(work.saveWork, {
      ...op(s, a, "newer_photo_revision_001"),
      observations: { title: "Newer", scopeNotes: "Revised inspection" },
    });
    const before = await s.t.run(async (ctx) => ({
      e: await ctx.db.get(a.estimateId!),
      w: await ctx.db.get(a.walkthroughId!),
      m: await ctx.db.get(id),
    }));
    const result = await s.t.mutation(work.saveWork, {
      ...op(s, a, "stale_photos_001"),
      estimate: { ...estimate, input: { ...estimate.input, baseCents: 25000 } },
      observations: { title: "Stale", privatePhotos: [{ mediaId: id }] },
    });
    expect(result.status).toBe("conflict");
    expect(
      await s.t.run(async (ctx) => ({
        e: await ctx.db.get(a.estimateId!),
        w: await ctx.db.get(a.walkthroughId!),
        m: await ctx.db.get(id),
      })),
    ).toEqual(before);
    const valid = await s.t.mutation(work.saveWork, {
      ...op(s, b, "fresh_photos_001"),
      observations: { title: "Newer", privatePhotos: [{ mediaId: id }] },
    });
    expect(valid.walkthroughId).toBe(a.walkthroughId);
  });
  it("preserves historical links and legacy edits without converting or deleting private attachments", async () => {
    const s = await setup(),
      id = await upload(s);
    const a = await s.t.mutation(work.saveWork, {
      ...op(s),
      observations: {
        title: "Mixed",
        privatePhotos: [{ mediaId: id }],
        photos: [
          {
            url: "https://historical.example/image.jpg",
            caption: "Historical",
          },
        ],
      },
    });
    await s.t.mutation(api.mutations.walkthroughs.update, {
      ...s.owner,
      walkthroughId: a.walkthroughId!,
      expectedRevision: a.walkthroughRevision,
      title: "Legacy edit",
      walkthroughType: "custom",
      photos: [
        { url: "https://historical.example/image.jpg", caption: "Updated" },
      ],
    });
    expect(
      (await s.t.run((ctx) => ctx.db.get(a.walkthroughId!)))?.privatePhotos,
    ).toEqual([{ mediaId: id }]);
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).not.toBeNull();
  });
  it("cleans cancelled, detached and crash-orphan media in bounded batches, protects referenced and unrelated storage", async () => {
    const s = await setup(),
      id = await upload(s),
      a = await s.t.mutation(work.saveWork, {
        ...op(s),
        observations: { title: "Keep", privatePhotos: [{ mediaId: id }] },
      });
    const cancelled = await upload(s, "cancelled_photo_operation_001");
    await s.t.mutation(media.cancel, { ...s.owner, mediaId: cancelled });
    const raw = await s.t.run((ctx) =>
      ctx.storage.store(new Blob(["unrelated"], { type: "image/jpeg" })),
    );
    const orphan = await s.t.run(async (ctx) => {
      const contentType =
        "image/jpeg" +
        photoTag(cancelled, (await ctx.db.get(cancelled))!.leases[0]);
      const id = await ctx.storage.store(
        new Blob(["crash orphan"], { type: contentType }),
      );
      await ctx.db.patch(id, { contentType });
      return id;
    });
    const kept = (await s.t.run((ctx) => ctx.db.get(id)))!.storageId!;
    await s.t.run((ctx) =>
      ctx.db.patch(id, { state: "retired", expiresAt: Date.now() - 1 }),
    );
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 25 * 3600000);
    try {
      await s.t.mutation(internal.walkthroughMedia.cleanup, {});
      expect(
        await s.t.run(async (ctx) => !!(await ctx.storage.get(kept))),
      ).toBe(true);
      expect(await s.t.run(async (ctx) => !!(await ctx.storage.get(raw)))).toBe(
        true,
      );
      expect(
        await s.t.run(async (ctx) => !!(await ctx.storage.get(orphan))),
      ).toBe(false);
      expect((await s.t.run((ctx) => ctx.db.get(cancelled)))?.state).toBe(
        "deleted",
      );
    } finally {
      vi.useRealTimers();
    }
    await s.t.run((ctx) => ctx.db.patch(id, { state: "attached" }));
    await s.t.mutation(work.saveWork, {
      ...op(s, a, "remove_photo_save_001"),
      observations: {
        title: "Keep",
        scopeNotes: "Photo removed",
        privatePhotos: [],
      },
    });
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 25 * 3600000);
    try {
      await s.t.mutation(internal.walkthroughMedia.cleanup, {});
      expect(
        await s.t.run(async (ctx) => !!(await ctx.storage.get(kept))),
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it("never publishes private attachments, captions or notes during explicit request and proposal association", async () => {
    const s = await setup(),
      id = await upload(s),
      a = await s.t.mutation(work.saveWork, {
        ...op(s),
        estimate,
        observations: {
          title: "Internal",
          privatePhotos: [
            { mediaId: id, caption: "Private lock code", area: "Safe" },
          ],
          accessNotes: "Secret entry",
          scopeNotes: "Private assessment",
        },
      });
    const b = await s.t.mutation(work.associateWork, {
      ...op(s, a, "privacy_request_001"),
      target: newTarget,
    });
    const proposalId = await s.t.mutation(
      api.mutations.proposals.createProposalFromLead,
      { ...s.owner, clientRequestId: b.requestId! },
    );
    const proposal = await s.t.run((ctx) => ctx.db.get(proposalId)),
      request = await s.t.run((ctx) => ctx.db.get(b.requestId!));
    expect(JSON.stringify({ proposal, request })).not.toMatch(
      /Private lock code|Secret entry|Private assessment|privatePhotos|walkthroughMedia/,
    );
    expect(JSON.stringify(proposal)).not.toContain(id);
    expect(
      await s.t.action(files.read, { ...s.owner, mediaId: id }),
    ).not.toBeNull();
  });
  it("rechecks current permission after reading bytes and never returns data to a revoked sales actor", async () => {
    const s = await setup(),
      id = await upload(s);
    const runtime = (globalThis as any).Convex,
      original = runtime.jsSyscall;
    const spy = vi
      .spyOn(runtime, "jsSyscall")
      .mockImplementation(async (op: any, args: any) => {
        const result = await original(op, args);
        if (op === "storage/getBlob")
          await s.t.run((ctx) =>
            ctx.db.patch(s.owner.userId, {
              role: "manager",
              canManageSalesAndCommercial: false,
            }),
          );
        return result;
      });
    try {
      await expect(
        s.t.action(files.read, { ...s.owner, mediaId: id }),
      ).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("photo initiation bounds", () => {
  it("deduplicates concurrent initiation, enforces uploader ownership and bounds pending sessions", async () => {
    const s = await setup();
    const args = {
      ...s.owner,
      operationKey: "concurrent_photo_begin",
      mime: "image/jpeg" as const,
    };
    const [a, b] = await Promise.all([
      s.t.mutation(api.walkthroughMedia.begin, args),
      s.t.mutation(api.walkthroughMedia.begin, args),
    ]);
    expect(a).toBe(b);
    await expect(
      s.t.mutation(internal.walkthroughMedia.claim, { ...s.sales, mediaId: a }),
    ).rejects.toThrow("uploader");
    for (let n = 0; n < 29; n++)
      await s.t.mutation(api.walkthroughMedia.begin, {
        ...args,
        operationKey: "bounded_photo_session_" + n,
      });
    await expect(
      s.t.mutation(api.walkthroughMedia.begin, {
        ...args,
        operationKey: "over_limit_photo_session",
      }),
    ).rejects.toThrow("limit");
    expect(await counts(s)).toMatchObject({
      walkthroughs: 0,
      smartEstimates: 0,
    });
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "false");
    await expect(
      s.t.query(api.walkthroughMedia.pending, s.owner),
    ).rejects.toThrow();
  });
});

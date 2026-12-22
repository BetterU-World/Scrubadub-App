import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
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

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
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected external side effect"); }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function setup(tier: "scrub_solo" | "scrub_team" | "scrub_pro" = "scrub_solo") {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Quick", timezone: "UTC", tier,
      subscriptionStatus: "active", subscriptionIdentityState: "verified", currentPeriodEnd: now + 86400000 });
    const foreignCompany = await ctx.db.insert("companies", { name: "Other", timezone: "UTC" });
    async function staff(email: string, fields: { role: "owner" | "manager"; canManageSalesAndCommercial?: boolean; canManageClients?: boolean }) {
      const userId = await ctx.db.insert("users", { companyId, status: "active", email, name: email, passwordHash: "unused", ...fields });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup(email),
        createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 });
      return { userId, sessionToken: email };
    }
    const owner = await staff("owner@test.dev", { role: "owner" });
    const sales = await staff("sales@test.dev", { role: "manager", canManageSalesAndCommercial: true });
    const viewer = await staff("viewer@test.dev", { role: "manager" });
    const relation = (companyId: typeof foreignCompany, name: string) => ctx.db.insert("clientRelationships", {
      companyId, displayName: name, primaryContactName: name, email: `${name}@test.dev`, clientType: "residential", status: "active", createdAt: now, updatedAt: now,
    });
    const relationshipId = await relation(companyId, "client");
    const anotherRelationship = await relation(companyId, "another");
    const foreignRelationship = await relation(foreignCompany, "foreign");
    const property = (companyId: typeof foreignCompany, clientRelationshipId: typeof relationshipId) => ctx.db.insert("properties", {
      companyId, clientRelationshipId, name: "Home", type: "residential", address: "1 Main", amenities: [], active: true,
    });
    const propertyId = await property(companyId, relationshipId);
    const foreignProperty = await property(foreignCompany, foreignRelationship);
    const mismatchedProperty = await property(companyId, anotherRelationship);
    const profileId = await ctx.db.insert("smartPricingProfiles", { companyId: foreignCompany });
    const foreignProfile = await ctx.db.insert("smartPricingProfileRevisions", { companyId: foreignCompany, profileId, name: "Foreign",
      defaults: { strategy: "flat", cadence: "one_time", baseCents: 100 }, createdAt: now, createdBy: owner.userId });
    return { companyId, owner, sales, viewer, relationshipId, foreignRelationship, propertyId, foreignProperty, mismatchedProperty, foreignProfile };
  });
  const args: Save = { ...ids.owner, idempotencyKey: "quick_estimate_operation_001", input: { strategy: "flat", cadence: "one_time", baseCents: 20000 },
    leadType: "residential", customer: { kind: "prospect", name: " Real Prospect ", email: " Prospect@Test.dev " }, address: " 2 Main " };
  return { t, ...ids, args };
}

async function counts(s: Awaited<ReturnType<typeof setup>>) {
  return s.t.run(async ctx => Object.fromEntries(await Promise.all(([
    "clientRequests", "smartEstimates", "smartEstimateRevisions", "clientRelationships", "properties", "walkthroughs", "proposals", "jobs", "invoices", "clientUsers", "notifications",
  ] as const).map(async table => [table, (await ctx.db.query(table).collect()).length]))));
}

const drafts = api.mutations.smartEstimates;
type Setup = Awaited<ReturnType<typeof setup>>;
const partial = { strategy: "rooms" as const, cadence: "one_time" as const, bedrooms: 0, bathHalves: 3 };
const flat = { strategy: "flat" as const, cadence: "one_time" as const, baseCents: 20000 };
const page = { cursor: null, numItems: 2 };
async function create(s: Setup, key = "private_creation_001", input = partial) {
  return s.t.mutation(drafts.createPrivate, { ...s.owner, input, operationKey: key });
}
const newTarget = { kind: "new" as const, customer: { kind: "prospect" as const, name: "Sam Avery", email: "sam@example.test" }, leadType: "residential" as const };
function operation(s: Setup, id: Awaited<ReturnType<typeof create>>["id"], expectedDraftRevision = 1, operationKey = "private_operation_001") {
  return { ...s.owner, estimateId: id, expectedDraftRevision, operationKey };
}

describe("Phase 01B persistent estimate drafts", () => {
  it("saves partial and zero facts without any incidental records; paginates multiple unbound drafts", async () => {
    const s = await setup(); const before = await counts(s);
    const a = await create(s); const b = await create(s, "private_creation_002"); const c = await create(s, "private_creation_003");
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect(await counts(s)).toEqual({ ...before, smartEstimates: 3 });
    const row = await s.t.query(api.queries.smartEstimatePreview.savedDraft, { ...s.owner, estimateId: a.id });
    expect(row).toMatchObject({ input: partial, draftRevision: 1, archived: false });
    expect(row?.input.baseCents).toBeUndefined(); expect(row?.clientRequestId).toBeUndefined();
    const first = await s.t.query(api.queries.smartEstimatePreview.savedList, { ...s.owner, archived: false, paginationOpts: page });
    const second = await s.t.query(api.queries.smartEstimatePreview.savedList, { ...s.owner, archived: false, paginationOpts: { ...page, cursor: first.continueCursor } });
    expect(first.page.length + second.page.length).toBe(3);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("recovers concurrent creation and a lost successful response without persisting changed payloads", async () => {
    const s = await setup();
    const args = { ...s.owner, operationKey: "private_creation_001", input: flat, prospect: { name: "Sam" } };
    const [a, b] = await Promise.all([s.t.mutation(drafts.createPrivate, args), s.t.mutation(drafts.createPrivate, args)]);
    expect(a.id).toBe(b.id); expect([a.status, b.status].sort()).toEqual(["recovered", "saved"]);
    const recovered = await s.t.mutation(drafts.createPrivate, { ...args, input: { ...flat, baseCents: 25000 }, prospect: { name: "Revised" } });
    expect(recovered).toMatchObject({ id: a.id, status: "recovered" });
    expect(await s.t.run(ctx => ctx.db.get(a.id))).toMatchObject({ input: flat, prospect: { name: "Sam" }, draftRevision: 1 });
  });
  it("rejects stale concurrent edits and recovers committed edits while retaining canonical price", async () => {
    const s = await setup(); const a = await create(s);
    const args = { ...operation(s, a.id), input: flat };
    const saved = await s.t.mutation(drafts.savePrivate, args);
    expect(saved).toMatchObject({ status: "saved", draftRevision: 2 });
    expect(await s.t.mutation(drafts.savePrivate, { ...args, input: { ...flat, baseCents: 25000 } })).toMatchObject({ status: "recovered", draftRevision: 2 });
    const edits = await Promise.all([21000, 22000].map((baseCents, i) => s.t.mutation(drafts.savePrivate, {
      ...operation(s, a.id, 2, `concurrent_edit_000${i}`), input: { ...flat, baseCents },
    })));
    expect(edits.map(x => x.status).sort()).toEqual(["conflict", "saved"]);
    expect(await s.t.mutation(drafts.savePrivate, args)).toMatchObject({ status: "conflict", draftRevision: 3 });
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.input.baseCents).not.toBe(25000);
  });
  it("archives and restores reversibly; delayed creation retries do not resurrect archived drafts", async () => {
    const s = await setup(); const a = await create(s);
    await s.t.mutation(drafts.archivePrivate, operation(s, a.id));
    expect(await create(s)).toMatchObject({ id: a.id, status: "recovered", draftRevision: 2 });
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.archivedAt).toBeTypeOf("number");
    expect((await s.t.query(api.queries.smartEstimatePreview.savedList, { ...s.owner, archived: true, paginationOpts: page })).page).toHaveLength(1);
    await expect(s.t.mutation(drafts.savePrivate, { ...operation(s, a.id, 2), input: partial })).rejects.toThrow("active private");
    const restored = await s.t.mutation(drafts.restorePrivate, operation(s, a.id, 2));
    expect(restored.draftRevision).toBe(3);
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.archivedAt).toBeUndefined();
    expect((await counts(s)).smartEstimates).toBe(1);
  });
  it("atomically associates the same ID without requiring a complete price or creating clients/properties", async () => {
    const s = await setup(); const a = await create(s); const before = await counts(s);
    const args = { ...operation(s, a.id), target: newTarget };
    const [first, retry] = await Promise.all([s.t.mutation(drafts.associatePrivate, args), s.t.mutation(drafts.associatePrivate, args)]);
    expect(first.id).toBe(a.id); expect(first.clientRequestId).toBe(retry.clientRequestId);
    expect([first.status, retry.status].sort()).toEqual(["recovered", "saved"]);
    expect(await counts(s)).toEqual({ ...before, clientRequests: 1 });
    expect(await s.t.run(ctx => ctx.db.get(a.id))).toMatchObject({ input: partial, clientRequestId: first.clientRequestId, draftRevision: 2 });
    expect(await s.t.mutation(drafts.associatePrivate, { ...args, target: { ...newTarget, customer: { ...newTarget.customer, name: "Changed" } } })).toMatchObject({ status: "recovered", clientRequestId: first.clientRequestId });
    expect((await s.t.run(ctx => ctx.db.get(first.clientRequestId!)))?.requesterName).toBe("Sam Avery");
  });
  it("uses OCC to prevent two different association operations from creating duplicate requests", async () => {
    const s = await setup(); const a = await create(s);
    const outcomes = await Promise.all([0, 1].map(i => s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id, 1, `link_operation_000${i}`), target: newTarget })));
    expect(outcomes.map(x => x.status).sort()).toEqual(["conflict", "saved"]);
    expect((await counts(s)).clientRequests).toBe(1);
  });
  it("returns occupied-request conflicts without changing either estimate", async () => {
    const s = await setup(); const occupied = await s.t.mutation(save, s.args); const a = await create(s); const before = await counts(s);
    const response = await s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: { kind: "existing", requestId: occupied.requestId } });
    expect(response).toMatchObject({ status: "occupied", occupiedEstimateId: occupied.estimateId });
    expect(await counts(s)).toEqual(before);
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.clientRequestId).toBeUndefined();
    expect((await s.t.run(ctx => ctx.db.get(occupied.estimateId)))?.draftRevision).toBe(1);
  });
  it("keeps exactly one bound estimate when different drafts race for the same empty request", async () => {
    const s = await setup(); const a = await create(s); const b = await create(s, "private_creation_002");
    const requestId = await s.t.run(ctx => ctx.db.insert("clientRequests", { companyId: s.companyId, requesterName: "Sam", requesterEmail: "sam@example.test", source: "manual", status: "new", propertySnapshot: {}, createdAt: 1 }));
    const results = await Promise.all([a, b].map(draft => s.t.mutation(drafts.associatePrivate, { ...operation(s, draft.id), target: { kind: "existing", requestId } })));
    expect(results.map(r => r.status).sort()).toEqual(["occupied", "saved"]);
    const rows = await s.t.run(ctx => ctx.db.query("smartEstimates").collect());
    expect(rows.filter(row => row.clientRequestId === requestId)).toHaveLength(1);
    expect(rows.filter(row => row.clientRequestId === undefined)).toHaveLength(1);
  });
  it("rolls back request creation on incompatible walkthrough context and never edits property facts", async () => {
    const s = await setup(); const a = await create(s); const before = await counts(s);
    const visit = await s.t.run(ctx => ctx.db.insert("walkthroughs", { companyId: s.companyId, clientRequestId: undefined,
      propertyId: s.mismatchedProperty, clientRelationshipId: s.foreignRelationship, title: "Visit", walkthroughType: "residential", status: "draft", createdAt: 1, updatedAt: 1 }));
    await s.t.run(ctx => ctx.db.patch(a.id, { walkthroughId: visit }));
    await expect(s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: { ...newTarget, customer: { kind: "existing", relationshipId: s.relationshipId, propertyId: s.propertyId } } })).rejects.toThrow();
    const after = await counts(s); expect(after.clientRequests).toBe(before.clientRequests); expect(after.clientRelationships).toBe(before.clientRelationships);
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.draftRevision).toBe(1);
    expect((await s.t.run(ctx => ctx.db.get(s.propertyId)))?.squareFootage).toBeUndefined();
  });
  it("keeps invalid email optional privately, but enforces real request identity on explicit association", async () => {
    const s = await setup(); const a = await s.t.mutation(drafts.createPrivate, { ...s.owner, input: partial, operationKey: "optional_contact_001", prospect: { name: "Sam", email: "" } });
    await expect(s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: { ...newTarget, customer: { kind: "prospect", name: "Sam", email: "" } } })).rejects.toThrow();
    expect((await counts(s)).clientRequests).toBe(0);
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.draftRevision).toBe(1);
    expect(await s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: newTarget })).toMatchObject({ status: "saved" });
  });
  it("reuses an existing empty request and retains archived profile revisions on save", async () => {
    const s = await setup();
    const profileRevisionId = await s.t.run(async ctx => { const profileId = await ctx.db.insert("smartPricingProfiles", { companyId: s.companyId });
      const revision = await ctx.db.insert("smartPricingProfileRevisions", { companyId: s.companyId, profileId, name: "Rates", defaults: flat, createdBy: s.owner.userId, createdAt: 1 }); return revision; });
    const a = await s.t.mutation(drafts.createPrivate, { ...s.owner, input: partial, profileRevisionId, operationKey: "profile_creation_001" });
    await s.t.run(async ctx => { const revision = await ctx.db.get(profileRevisionId); await ctx.db.patch(revision!.profileId, { archivedAt: 1 }); });
    await s.t.mutation(drafts.savePrivate, { ...operation(s, a.id), input: partial, profileRevisionId });
    const requestId = await s.t.run(ctx => ctx.db.insert("clientRequests", { companyId: s.companyId, requesterName: "Sam", requesterEmail: "sam@example.test", source: "manual", status: "new", propertySnapshot: {}, createdAt: 1 }));
    await s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id, 2), target: { kind: "existing", requestId } });
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.profileRevisionId).toBe(profileRevisionId);
    await expect(s.t.mutation(drafts.createPrivate, { ...s.owner, input: partial, profileRevisionId, operationKey: "profile_creation_002" })).rejects.toThrow("unavailable");
  });
  it("supports delegated sales but denies unauthorized actors, tenant mismatches, and release/restriction bypass", async () => {
    const s = await setup();
    const a = await s.t.mutation(drafts.createPrivate, { ...s.sales, input: partial, operationKey: "manager_creation_001" });
    for (const actor of [s.viewer, { ...s.owner, sessionToken: "invalid" }, { ...s.owner, userId: s.sales.userId }]) {
      await expect(s.t.query(api.queries.smartEstimatePreview.savedDraft, { ...actor, estimateId: a.id })).rejects.toThrow();
      await expect(s.t.mutation(drafts.savePrivate, { ...operation(s, a.id), ...actor, input: partial })).rejects.toThrow();
    }
    const foreignId = await s.t.run(async ctx => { const relation = await ctx.db.get(s.foreignRelationship); return ctx.db.insert("smartEstimates", { companyId: relation!.companyId, input: partial, draftRevision: 1 }); });
    await expect(s.t.query(api.queries.smartEstimatePreview.savedDraft, { ...s.owner, estimateId: foreignId })).rejects.toThrow();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "false");
    await expect(create(s)).rejects.toThrow();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "canceled" }));
    await expect(s.t.mutation(drafts.savePrivate, { ...operation(s, a.id), input: partial })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("preserves existing approval/application after linking a complete draft, and archiving preserves history", async () => {
    const s = await setup();
    const a = await s.t.mutation(drafts.createPrivate, { ...s.owner, input: flat, operationKey: "approval_draft_0001" });
    const linked = await s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: newTarget });
    const proposalId = await s.t.mutation(api.mutations.proposals.createProposalFromLead, { ...s.owner, clientRequestId: linked.clientRequestId! });
    const proposal = await s.t.run(ctx => ctx.db.get(proposalId));
    const revisionId = await s.t.mutation(drafts.previewApprove, { ...s.owner, estimateId: a.id, expectedDraftRevision: 2,
      proposal: { proposalId, expectedProposalRevision: proposal!.updatedAt } });
    await s.t.mutation(drafts.previewApply, { ...s.owner, estimateId: a.id, revisionId, proposalId, expectedProposalRevision: proposal!.updatedAt });
    expect((await s.t.run(ctx => ctx.db.get(proposalId)))?.oneTimePriceCents).toBe(20000);
    const before = await counts(s); const snapshot = await s.t.run(ctx => ctx.db.get(revisionId));
    await s.t.mutation(drafts.archivePrivate, operation(s, a.id, 2, "archive_bound_0001"));
    await expect(s.t.mutation(drafts.previewApprove, { ...s.owner, estimateId: a.id, expectedDraftRevision: 3 })).rejects.toThrow("active request-associated");
    expect(await counts(s)).toEqual(before); expect(await s.t.run(ctx => ctx.db.get(revisionId))).toEqual(snapshot);
    await s.t.mutation(drafts.restorePrivate, operation(s, a.id, 3, "restore_bound_0001"));
    await expect(s.t.mutation(drafts.previewApply, { ...s.owner, estimateId: a.id, revisionId, proposalId,
      expectedProposalRevision: (await s.t.run(ctx => ctx.db.get(proposalId)))!.updatedAt })).rejects.toThrow("stale");
  });
  it("rejects workers and foreign or archived request targets", async () => {
    const s = await setup(); const a = await create(s); const before = await counts(s);
    const worker = await s.t.run(async ctx => { const userId = await ctx.db.insert("users", { companyId: s.companyId, status: "active", role: "cleaner", name: "Worker", email: "worker@example.test", passwordHash: "unused" });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup("worker-token"), createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now()+86400000, idleExpiresAt: Date.now()+86400000 }); return { userId, sessionToken: "worker-token" }; });
    await expect(s.t.query(api.queries.smartEstimatePreview.savedDraft, { ...worker, estimateId: a.id })).rejects.toThrow();
    await expect(s.t.mutation(drafts.archivePrivate, { ...operation(s, a.id), ...worker })).rejects.toThrow();
    const foreign = await s.t.run(async ctx => { const relation = await ctx.db.get(s.foreignRelationship); return ctx.db.insert("clientRequests", { companyId: relation!.companyId, source: "manual", status: "new", requesterName: "Other", requesterEmail: "other@example.test", propertySnapshot: {}, createdAt: 1 }); });
    await expect(s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: { kind: "existing", requestId: foreign } })).rejects.toThrow();
    await s.t.run(ctx => ctx.db.patch(foreign, { companyId: s.companyId, status: "archived" }));
    await expect(s.t.mutation(drafts.associatePrivate, { ...operation(s, a.id), target: { kind: "existing", requestId: foreign } })).rejects.toThrow();
    expect((await s.t.run(ctx => ctx.db.get(a.id)))?.draftRevision).toBe(1);
    expect((await counts(s)).smartEstimates).toBe(before.smartEstimates);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { isClientVisibleProposal } from "../clientProposalVisibility";
const modules = import.meta.glob("../../**/*.ts");
const work = api.proposalWorkspace;
beforeEach(() => {
  vi.stubEnv("TOKEN_PEPPER", "proposal-workspace-pepper");
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("Unexpected network side effect"); }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
async function setup() {
  const t = convexTest(schema, modules); const now = Date.now();
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Company", timezone: "UTC", tier: "scrub_pro", subscriptionStatus: "active", subscriptionIdentityState: "verified", currentPeriodEnd: now + 86400000 });
    const foreign = await ctx.db.insert("companies", { name: "Foreign", timezone: "UTC" });
    async function staff(email: string, role: "owner" | "manager", sales?: boolean, company = companyId) {
      const userId = await ctx.db.insert("users", { companyId: company, status: "active", email, name: email, passwordHash: "unused", role, canManageSalesAndCommercial: sales });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup(email), createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 });
      return { userId, sessionToken: email };
    }
    const owner = await staff("owner@example.test", "owner"); const sales = await staff("sales@example.test", "manager", true);
    const denied = await staff("denied@example.test", "manager"); const other = await staff("other@example.test", "owner", false, foreign);
    const customer = await ctx.db.insert("clientRelationships", { companyId, displayName: "Sam", clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    const otherCustomer = await ctx.db.insert("clientRelationships", { companyId, displayName: "Other", clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    const foreignCustomer = await ctx.db.insert("clientRelationships", { companyId: foreign, displayName: "Foreign", clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    const property = await ctx.db.insert("properties", { companyId, clientRelationshipId: customer, name: "Home", address: "1 Main", type: "residential", active: true, amenities: [], accessInstructions: "Never disclose" });
    const request = await ctx.db.insert("clientRequests", { companyId, clientRelationshipId: customer, propertyId: property, requesterName: "Sam", requesterEmail: "", propertySnapshot: { address: "1 Main" }, createdAt: now, status: "new", source: "manual" });
    return { companyId, owner, sales, denied, other, customer, otherCustomer, foreignCustomer, property, request };
  });
  return { t, ...ids };
}
type Setup = Awaited<ReturnType<typeof setup>>;
const blank = { title: "", addOnLineItems: [] };
const key = (n: number) => `proposal_operation_${String(n).padStart(6, "0")}`;
async function create(s: Setup, n = 1, values = blank) { return s.t.mutation(work.save, { ...s.owner, operationKey: key(n), values }); }
async function counts(s: Setup) {
  return s.t.run(async ctx => Object.fromEntries(await Promise.all((["proposals", "clientRelationships", "clientRequests", "properties", "smartEstimates", "smartEstimateRevisions", "walkthroughs", "serviceAgreements", "commercialSchedules", "residentialSchedules", "jobs", "invoices", "notifications", "clientUsers", "proposalIssues", "transactionalDocumentDeliveryAttempts"] as const).map(async table => [table, (await ctx.db.query(table).collect()).length]))));
}
const op = (s: Setup, row: Awaited<ReturnType<typeof create>>, n: number) => ({ ...s.owner, proposalId: row.proposalId, expectedRevision: row.revision, operationKey: key(n) });

describe("independent private proposals", () => {
  it("previews without records, saves absent identity and pricing, then resumes the same ID", async () => {
    const s = await setup(); const before = await counts(s);
    const preview = await s.t.query(work.preview, { ...s.sales, values: blank });
    expect(preview.clientName).toBe(""); expect(preview.proposal.oneTimePriceCents).toBeNull();
    expect(await counts(s)).toEqual(before);
    const a = await create(s); const row = await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId });
    expect(row).toMatchObject({ proposalId: a.proposalId, independent: true, archived: false, values: blank });
    expect(row?.values.clientName).toBeUndefined(); expect(row?.association.clientRequestId).toBeUndefined();
    const saved = await s.t.mutation(work.save, { ...op(s, a, 2), values: { ...blank, oneTimePriceCents: 0, notes: "Customer-facing" } });
    expect(saved.proposalId).toBe(a.proposalId); expect(saved.revision).toBeGreaterThan(a.revision);
    const after = await counts(s); expect(after).toEqual({ ...before, proposals: before.proposals + 1 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("recovers concurrent creation and original results after subsequent writes", async () => {
    const s = await setup(); const args = { ...s.owner, operationKey: key(1), values: blank };
    const [a, b] = await Promise.all([s.t.mutation(work.save, args), s.t.mutation(work.save, args)]);
    expect(a.proposalId).toBe(b.proposalId); expect([a.status, b.status].sort()).toEqual(["recovered", "saved"]);
    const edit = await s.t.mutation(work.save, { ...op(s, a, 2), values: { ...blank, oneTimePriceCents: 20000 } });
    expect(await s.t.mutation(work.save, { ...args, values: { ...blank, oneTimePriceCents: 25000 } })).toEqual({ proposalId: a.proposalId, revision: a.revision, status: "recovered" });
    const next = await s.t.mutation(work.save, { ...op(s, edit, 3), values: blank });
    expect(await s.t.mutation(work.save, { ...op(s, a, 2), values: blank })).toEqual({ proposalId: a.proposalId, revision: edit.revision, status: "recovered" });
    expect((await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }))?.revision).toBe(next.revision);
  });
  it("rejects stale operations atomically and distinguishes rapid revisions", async () => {
    const s = await setup(); const a = await create(s);
    vi.spyOn(Date, "now").mockReturnValue(a.revision);
    try {
      const b = await s.t.mutation(work.save, { ...op(s, a, 2), values: blank }); expect(b.revision).toBe(a.revision + 1);
      const before = await counts(s);
      const result = await s.t.mutation(work.associate, { ...op(s, a, 3), association: {}, acknowledgeDifferences: true,
        newCustomer: { displayName: "New", clientType: "residential", status: "active" } });
      expect(result.status).toBe("conflict"); expect(await counts(s)).toEqual(before);
      const missingRevision = await s.t.mutation(work.save, { ...s.owner, proposalId: a.proposalId, operationKey: key(4), values: blank });
      expect(missingRevision.status).toBe("conflict");
    } finally { vi.restoreAllMocks(); }
  });
  it("associates email-free records without overwriting authored content or publishing", async () => {
    const s = await setup(); const a = await create(s, 1, { ...blank, title: "Offer" });
    const b = await s.t.mutation(work.save, { ...op(s, a, 2), values: { ...blank, title: "Offer", clientName: "My contact", propertyAddress: "Preliminary address", notes: "Keep me" } });
    await expect(s.t.mutation(work.associate, { ...op(s, b, 3), association: { clientRequestId: s.request }, acknowledgeDifferences: false })).rejects.toThrow("reviewDifferences");
    const before = await counts(s);
    const linked = await s.t.mutation(work.associate, { ...op(s, b, 4), association: { clientRequestId: s.request }, acknowledgeDifferences: true });
    const row = await s.t.query(work.get, { ...s.owner, proposalId: linked.proposalId });
    expect(row).toMatchObject({ association: { clientRequestId: s.request, propertyId: s.property, clientRelationshipId: s.customer }, values: { clientName: "My contact", propertyAddress: "Preliminary address", notes: "Keep me" } });
    expect(await counts(s)).toEqual(before); expect(isClientVisibleProposal({ status: "draft", sourceKind: "independent" })).toBe(false);
    expect(JSON.stringify(row?.preview)).not.toContain("Never disclose");
  });
  it("denies foreign, mismatched and occupied associations without reparenting", async () => {
    const s = await setup(); const a = await create(s);
    for (const association of [{ clientRelationshipId: s.foreignCustomer }, { clientRelationshipId: s.otherCustomer, propertyId: s.property }]) {
      await expect(s.t.mutation(work.associate, { ...op(s, a, 2), association, acknowledgeDifferences: true })).rejects.toThrow("associationConflict");
    }
    const existing = await s.t.mutation(api.mutations.proposals.createProposalFromLead, { ...s.owner, clientRequestId: s.request });
    const result = await s.t.mutation(work.associate, { ...op(s, a, 3), association: { clientRequestId: s.request }, acknowledgeDifferences: true });
    expect(result).toMatchObject({ status: "occupied", occupiedProposalId: existing });
    expect((await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }))?.association).toEqual({});
  });
  it("allows sales-only authoring and minimal selection, retaining creation permissions", async () => {
    const s = await setup(); const a = await s.t.mutation(work.save, { ...s.sales, operationKey: key(1), values: blank });
    expect((await s.t.query(work.options, { ...s.sales, kind: "properties", paginationOpts: { cursor: null, numItems: 25 } })).page).toEqual([{ id: s.property, label: "Home · 1 Main", relationshipId: s.customer }]);
    await expect(s.t.mutation(work.associate, { ...s.sales, proposalId: a.proposalId, expectedRevision: a.revision, operationKey: key(2), association: {}, acknowledgeDifferences: true,
      newCustomer: { displayName: "New", clientType: "residential", status: "active" } })).rejects.toThrow("clientPermission");
    await expect(s.t.mutation(work.save, { ...s.denied, operationKey: key(3), values: blank })).rejects.toThrow();
    expect(await s.t.query(work.get, { ...s.other, proposalId: a.proposalId })).toBeNull();
    await expect(s.t.mutation(work.save, { ...op(s, a, 4), ...s.other, values: blank })).rejects.toThrow();
    await s.t.run(ctx => ctx.db.patch(s.sales.userId, { canManageSalesAndCommercial: false }));
    await expect(s.t.query(work.get, { ...s.sales, proposalId: a.proposalId })).rejects.toThrow();
  });
  it("creates only explicitly requested customer/property records and recovers association", async () => {
    const s = await setup(); const a = await create(s); const before = await counts(s);
    const args = { ...op(s, a, 2), association: {}, acknowledgeDifferences: true,
      newCustomer: { displayName: "New client", clientType: "residential" as const, status: "active" as const },
      newProperty: { name: "New home", address: "2 Main", type: "residential" as const } };
    const result = await s.t.mutation(work.associate, args); const recovered = await s.t.mutation(work.associate, args);
    expect(recovered).toEqual({ ...result, status: "recovered" });
    expect(await counts(s)).toEqual({ ...before, clientRelationships: before.clientRelationships + 1, properties: before.properties + 1 });
    const row = await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }); expect(row?.association.clientRequestId).toBeUndefined();
  });
  it("archives/restores with guarded revisions and bounded discovery/search", async () => {
    const s = await setup(); const a = await create(s, 1, { ...blank, title: "Office cleaning" }); await create(s, 2, { ...blank, title: "Home cleaning" });
    const archived = await s.t.mutation(work.archive, { ...op(s, a, 3), archived: true });
    await expect(s.t.mutation(work.save, { ...op(s, archived, 4), values: blank })).rejects.toThrow("readOnly");
    const list = { ...s.owner, status: "draft" as const, archived: true, search: "", paginationOpts: { cursor: null, numItems: 1 } };
    expect((await s.t.query(work.list, list)).page.map(row => row.proposalId)).toEqual([a.proposalId]);
    const restored = await s.t.mutation(work.archive, { ...op(s, archived, 5), archived: false }); expect(restored.revision).toBeGreaterThan(archived.revision);
    expect((await s.t.query(work.list, { ...list, archived: false, search: "Office" })).page.map(row => row.proposalId)).toEqual([a.proposalId]);
  });
  it("keeps associated drafts out of authenticated customer documents and request timelines", async () => {
    const s = await setup(); const a = await create(s, 1, { ...blank, title: "Private offer" });
    await s.t.mutation(work.associate, { ...op(s, a, 2), association: { clientRequestId: s.request }, acknowledgeDifferences: true });
    const clientUserId = await s.t.run(async ctx => {
      const id = await ctx.db.insert("clientUsers", { email: "client@example.test", passwordHash: "unused", displayName: "Sam", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
      await ctx.db.patch(s.customer, { clientUserId: id });
      await ctx.db.insert("authSessions", { principalType: "client", clientUserId: id, version: 1, tokenHash: await hashTokenForLookup("portal"), createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400000, idleExpiresAt: Date.now() + 86400000 });
      return id;
    });
    const client = { clientUserId, sessionToken: "portal" };
    expect((await s.t.query(api.queries.clientPortal.getClientDocuments, client)).proposals).toEqual([]);
    const request = await s.t.query(api.queries.clientPortal.getClientRequestDetail, { ...client, requestId: s.request });
    expect(JSON.stringify(request)).not.toContain("Private offer");
    expect(JSON.stringify(request)).not.toContain(String(a.proposalId));
  });
  it("retains mixed supported periods and unfinalized extras without importing estimates", async () => {
    const s = await setup(); const a = await create(s);
    const saved = await s.t.mutation(work.save, { ...op(s, a, 2), values: { title: "Mixed offer", monthlyPriceCents: 2500, oneTimePriceCents: 15000,
      addOnLineItems: [{ lineItemId: "pending", sourceType: "custom", name: "Windows", pricingMethod: "starting_at", unitPriceCents: 1000, billingCadence: "one_time" }] } });
    const row = await s.t.query(work.get, { ...s.owner, proposalId: saved.proposalId });
    expect(row?.preview.proposal.totals).toMatchObject({ monthlyTotalCents: 2500, oneTimeTotalCents: 15000, hasUnfinalizedStartingAt: true });
    const forged = { ...row!.values.addOnLineItems[0], sourceType: "request_snapshot" as const, sourceClientRequestId: s.request, sourceCompanyAddOnId: "invalid" as any };
    await expect(s.t.mutation(work.save, { ...op(s, saved, 3), values: { title: "Forged", addOnLineItems: [forged] } })).rejects.toThrow();
  });
  it("blocks all independent delivery/decision paths, including after request association", async () => {
    const s = await setup(); const a = await create(s); const linked = await s.t.mutation(work.associate, { ...op(s, a, 2), association: { clientRequestId: s.request }, acknowledgeDifferences: true });
    const args = { ...s.owner, proposalId: a.proposalId };
    const before = await counts(s);
    for (const method of [api.mutations.proposals.markProposalSent, api.mutations.proposals.markProposalAccepted, api.mutations.proposals.markProposalDeclined]) await expect(s.t.mutation(method, args)).rejects.toThrow("private proposal");
    await expect(s.t.action(api.proposalDeliveryActions.sendProposal, args)).rejects.toThrow("private proposal");
    await expect(s.t.mutation(api.mutations.proposals.updateProposal, { ...args, title: "Override", clientName: "Fake", expectedProposalRevision: linked.revision })).rejects.toThrow("workspace");
    expect(await counts(s)).toEqual(before); expect(fetch).not.toHaveBeenCalled();
    // Even a forged legacy token cannot turn an independent row into a public response path.
    await s.t.run(ctx => ctx.db.patch(a.proposalId, { proposalTokenHash: "forged", proposalTokenCreatedAt: Date.now(), status: "sent" }));
    expect(await s.t.query(internal.proposalDeliveryInternal.getClientProposalByTokenHash, { proposalTokenHash: "forged" })).toBeNull();
    await expect(s.t.mutation(internal.proposalDeliveryInternal.respondToProposalByTokenHash, { proposalTokenHash: "forged", decision: "declined" })).rejects.toThrow();
  });
});

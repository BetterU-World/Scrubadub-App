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

describe("Phase 01A request-bound Quick Estimates", () => {
  it.each(["scrub_solo", "scrub_team", "scrub_pro"] as const)("offers the same authoring and save to %s without profiles", async tier => {
    const s = await setup(tier); const before = await counts(s);
    expect(await s.t.query(api.queries.smartEstimatePreview.quickAccess, s.owner)).toBe(true);
    expect(await s.t.query(api.queries.smartEstimatePreview.profiles, s.owner)).toEqual([]);
    expect(await counts(s)).toEqual(before);
    const result = await s.t.mutation(save, s.args);
    expect(result.recovered).toBe(false);
    expect(await s.t.run(ctx => ctx.db.get(result.requestId))).toMatchObject({ requesterName: "Real Prospect", requesterEmail: "prospect@test.dev", propertySnapshot: { address: "2 Main" } });
    expect(await counts(s)).toEqual({ ...before, clientRequests: 1, smartEstimates: 1 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns one committed result for repeated, concurrent and changed-payload retries", async () => {
    const s = await setup();
    const results = await Promise.all([s.t.mutation(save, s.args), s.t.mutation(save, s.args)]);
    expect(results[0].requestId).toBe(results[1].requestId);
    expect(results[0].estimateId).toBe(results[1].estimateId);
    expect(results.map(result => result.recovered).sort()).toEqual([false, true]);
    expect(await s.t.mutation(save, { ...s.args, input: { ...s.args.input, baseCents: 99999 } })).toEqual({ ...results[0], recovered: true });
    expect(await counts(s)).toMatchObject({ clientRequests: 1, smartEstimates: 1 });
    expect(await s.t.run(ctx => ctx.db.get(results[0].estimateId))).toMatchObject({ draftRevision: 1, input: { baseCents: 20000 } });
    const workspace = await s.t.query(api.queries.smartEstimatePreview.workspace, { ...s.owner, clientRequestId: results[0].requestId });
    expect(workspace.draft?.id).toBe(results[0].estimateId);
    await s.t.mutation(api.mutations.smartEstimates.previewSave, { ...s.owner, estimateId: results[0].estimateId,
      expectedDraftRevision: 1, input: { ...s.args.input, baseCents: 21000 } });
    await s.t.mutation(save, s.args);
    expect(await s.t.run(ctx => ctx.db.get(results[0].estimateId))).toMatchObject({ draftRevision: 2, input: { baseCents: 21000 } });
  });

  it.each(["identical", "pricing", "customer"] as const)("recovers a committed save after a lost response with %s retry input", async change => {
    const s = await setup(); const before = await counts(s);
    // The transaction commits, then transport loses its response. No database rollback is simulated.
    await expect((async () => {
      await s.t.mutation(save, s.args);
      throw new Error("Response lost after commit");
    })()).rejects.toThrow("Response lost after commit");
    const current: Save = { ...s.args,
      ...(change === "pricing" ? { input: { ...s.args.input, baseCents: 25000 } } : {}),
      ...(change === "customer" ? { customer: { kind: "prospect", name: "Revised Customer", email: "revised@test.dev" } } : {}),
    };
    const result = await s.t.mutation(save, current);
    expect(result.recovered).toBe(true);
    expect(await s.t.run(ctx => ctx.db.get(result.requestId))).toMatchObject({ requesterName: "Real Prospect", requesterEmail: "prospect@test.dev" });
    expect(await s.t.run(ctx => ctx.db.get(result.estimateId))).toMatchObject({ draftRevision: 1, input: { baseCents: 20000 } });
    expect(await counts(s)).toEqual({ ...before, clientRequests: 1, smartEstimates: 1 });
  });

  it("rolls back the inserted request when canonical estimate profile validation fails", async () => {
    const s = await setup(); const before = await counts(s);
    await expect(s.t.mutation(save, { ...s.args, profileRevisionId: s.foreignProfile })).rejects.toThrow("Pricing profile is unavailable");
    expect(await counts(s)).toEqual(before);
    const result = await s.t.mutation(save, s.args);
    expect(result.requestId).toBeTruthy();
    expect(result.recovered).toBe(false);
    expect(await counts(s)).toMatchObject({ clientRequests: 1, smartEstimates: 1 });
  });

  it("rejects an existing customer without email without modifying the customer or creating a duplicate", async () => {
    const s = await setup();
    await s.t.run(ctx => ctx.db.patch(s.relationshipId, { email: undefined }));
    const before = await counts(s);
    const customerBefore = await s.t.run(ctx => ctx.db.get(s.relationshipId));
    await expect(s.t.mutation(save, { ...s.args, ...s.sales, customer: { kind: "existing", relationshipId: s.relationshipId } })).rejects.toThrow("contactRequired");
    expect(await s.t.run(ctx => ctx.db.get(s.relationshipId))).toEqual(customerBefore);
    expect(await counts(s)).toEqual(before);
  });

  it("lets sales-only managers reuse real customers without changing them or creating related records", async () => {
    const s = await setup(); const before = await counts(s);
    const customerBefore = await s.t.run(ctx => ctx.db.get(s.relationshipId));
    const result = await s.t.mutation(save, { ...s.args, ...s.sales, customer: { kind: "existing", relationshipId: s.relationshipId } });
    expect(await s.t.run(ctx => ctx.db.get(result.requestId))).toMatchObject({ clientRelationshipId: s.relationshipId, requesterEmail: "client@test.dev" });
    expect(await s.t.run(ctx => ctx.db.get(s.relationshipId))).toEqual(customerBefore);
    expect(await counts(s)).toEqual({ ...before, clientRequests: 1, smartEstimates: 1 });
    await expect(s.t.mutation(save, { ...s.args, ...s.sales, idempotencyKey: "another_operation_001", customer: { kind: "existing", relationshipId: s.relationshipId, propertyId: s.propertyId } })).rejects.toThrow("locationPermission");
  });

  it("validates foreign/incompatible location and customer IDs and supported location type", async () => {
    const s = await setup();
    for (const customer of [
      { kind: "existing" as const, relationshipId: s.foreignRelationship },
      { kind: "existing" as const, relationshipId: s.relationshipId, propertyId: s.foreignProperty },
      { kind: "existing" as const, relationshipId: s.relationshipId, propertyId: s.mismatchedProperty },
    ]) await expect(s.t.mutation(save, { ...s.args, customer })).rejects.toThrow();
    await expect(s.t.mutation(save, { ...s.args, leadType: "commercial", customer: { kind: "existing", relationshipId: s.relationshipId, propertyId: s.propertyId } })).rejects.toThrow("locationTypeMismatch");
    expect(await counts(s)).toMatchObject({ clientRequests: 0, smartEstimates: 0 });
    const result = await s.t.mutation(save, { ...s.args, customer: { kind: "existing", relationshipId: s.relationshipId, propertyId: s.propertyId } });
    expect(await s.t.run(ctx => ctx.db.get(result.requestId))).toMatchObject({ propertyId: s.propertyId, propertySnapshot: { address: "1 Main" } });
  });

  it("rejects blank identity, invalid calculations and override-only base while allowing zero", async () => {
    const s = await setup();
    for (const customer of [{ kind: "prospect" as const, name: " ", email: "real@test.dev" }, { kind: "prospect" as const, name: "Real", email: "" }]) {
      await expect(s.t.mutation(save, { ...s.args, customer })).rejects.toThrow("contactRequired");
    }
    await expect(s.t.mutation(save, { ...s.args, input: { strategy: "flat", cadence: "one_time" }, override: { baseCents: 100 } })).rejects.toThrow("required pricing inputs");
    await expect(s.t.mutation(save, { ...s.args, input: { ...s.args.input, baseCents: -1 } })).rejects.toThrow();
    expect(await counts(s)).toMatchObject({ clientRequests: 0 });
    const result = await s.t.mutation(save, { ...s.args, input: { ...s.args.input, baseCents: 0 } });
    expect(result.recovered).toBe(false);
    expect(await s.t.run(ctx => ctx.db.get(result.estimateId))).toMatchObject({ input: { baseCents: 0 } });
  });

  it("denies invalid/mismatched sessions and managers without sales access", async () => {
    const s = await setup();
    for (const auth of [s.viewer, { ...s.owner, sessionToken: "invalid" }, { ...s.owner, userId: s.sales.userId }]) {
      expect(await s.t.query(api.queries.smartEstimatePreview.quickAccess, auth)).toBe(false);
      await expect(s.t.mutation(save, { ...s.args, ...auth })).rejects.toThrow();
    }
    expect(await counts(s)).toMatchObject({ clientRequests: 0, smartEstimates: 0 });
  });

  it("keeps the release gate and operational restrictions authoritative", async () => {
    const s = await setup();
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "false");
    expect(await s.t.query(api.queries.smartEstimatePreview.quickAccess, s.owner)).toBe(false);
    await expect(s.t.mutation(save, s.args)).rejects.toThrow("authoring is disabled");
    vi.stubEnv("SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID", s.companyId);
    expect(await s.t.query(api.queries.smartEstimatePreview.quickAccess, s.owner)).toBe(true);
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "canceled", subscriptionRestrictionAt: Date.now() - 1000 }));
    expect(await s.t.query(api.queries.smartEstimatePreview.quickAccess, s.owner)).toBe(false);
    await expect(s.t.mutation(save, s.args)).rejects.toThrow("temporarily unavailable");
    expect(await counts(s)).toMatchObject({ clientRequests: 0 });
  });
});

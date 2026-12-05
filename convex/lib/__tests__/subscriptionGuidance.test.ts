import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
const modules = import.meta.glob("../../**/*.ts");
const T = Date.parse("2026-12-04T12:00:00Z"), DAY = 86400000;
beforeEach(() => { vi.useFakeTimers({ now: T }); vi.stubEnv("TOKEN_PEPPER", "phase4b-synthetic"); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "true"); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllEnvs(); });
async function setup(fields: any = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Retained company", timezone: "America/New_York", stripeCustomerId: "cus_private", stripeSubscriptionId: "sub_private", subscriptionStatus: "active", subscriptionIdentityState: "verified", ...fields });
    async function staff(role: "owner" | "manager" | "cleaner" | "maintenance", tenant = companyId) {
      const userId = await ctx.db.insert("users", { companyId: tenant, name: role, email: "", role, status: "active", passwordHash: "unused" });
      const sessionToken = "session-" + userId;
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup(sessionToken), createdAt: T, lastUsedAt: T, expiresAt: T + 30 * DAY, idleExpiresAt: T + 30 * DAY });
      return { userId, sessionToken };
    }
    const owner = await staff("owner"), manager = await staff("manager"), worker = await staff("cleaner"), maintenance = await staff("maintenance");
    const other = await ctx.db.insert("companies", { name: "Other", timezone: "UTC" }); const foreign = await staff("owner", other);
    return { companyId, owner, manager, worker, maintenance, foreign };
  });
  return { t, ...ids, view: (sessionToken = ids.owner.sessionToken) => t.query(api.queries.billing.getCompanySubscription, { companyId: ids.companyId, sessionToken, refreshKey: Date.now() }) };
}
describe("Phase 4B server-derived owner guidance and stakeholder privacy", () => {
  it.each(["active", "trialing"])("keeps missing legacy verification out of the dashboard for permitted %s access, without changing diagnostics", async status => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    const s = await setup({ subscriptionStatus: status, subscriptionIdentityState: undefined, currentPeriodEnd: (T + DAY) / 1000 });
    await s.t.run(ctx => ctx.db.insert("platformAdmins", { userId: s.owner.userId, active: true, revision: 0, updatedAt: T }));
    const before = await s.t.run(ctx => ctx.db.get(s.companyId));
    const view = await s.view();
    expect(view.eligibility).toMatchObject({ state: "unresolved", reason: "billing_evidence_required", enforced: false,
      allowsOperations: false, effectiveAllowsOperations: true, workspaceAccessAllowed: true });
    expect(view.ownerGuidance).toMatchObject({ kind: "none", verifiedAvailable: false, operationsAvailable: true });
    const diagnostic = await s.t.query(api.adminSubscriptionHealthData.diagnostics, { ...s.owner, companyId: s.companyId });
    expect(diagnostic?.health).toMatchObject({ state: "unresolved", identity: null, reason: "billing_evidence_required" });
    expect(await s.t.run(ctx => ctx.db.get(s.companyId))).toEqual(before);
    await expect(s.view(s.foreign.sessionToken)).rejects.toThrow("Access denied");
    expect((await s.view(s.manager.sessionToken)).ownerGuidance).toBeNull();
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    expect((await s.view()).ownerGuidance?.kind).toBe("unresolved");
  });
  it("refreshes quiet legacy trial guidance at the known stored boundary, without changing access", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    const s = await setup({ subscriptionStatus: "trialing", subscriptionIdentityState: undefined, currentPeriodEnd: (T + 1000) / 1000 });
    expect((await s.view()).ownerGuidance).toMatchObject({ kind: "none", nextEvaluationAt: T + 1000, verifiedAvailable: false });
    vi.setSystemTime(T + 1000);
    const expired = await s.view();
    expect(expired.ownerGuidance?.kind).toBe("unresolved");
    expect(expired.eligibility).toMatchObject({ state: "unresolved", effectiveAllowsOperations: true, workspaceAccessAllowed: true });
  });
  it.each([
    { subscriptionIdentityState: "conflict" },
    { subscriptionIdentityState: "unresolved" },
    { stripeCustomerId: undefined },
    { stripeSubscriptionId: undefined },
    { subscriptionDelinquencyStartedAt: T - DAY },
    { subscriptionDelinquencyUncertain: true },
    { subscriptionRestrictionAt: T - DAY },
    { cancelAtPeriodEnd: true },
    { subscriptionCancelAt: T + DAY },
    { subscriptionStatus: "trialing", subscriptionTrialEnd: T },
    { subscriptionStatus: "trialing", currentPeriodEnd: T / 1000 },
    { subscriptionStatus: "past_due", currentPeriodEnd: (T + DAY) / 1000 },
    { subscriptionStatus: "canceled" },
  ])("retains billing review for a legacy account with an established action/review condition %j", async fields => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    const s = await setup({ subscriptionIdentityState: undefined, ...fields });
    expect((await s.view()).ownerGuidance?.kind).toBe("unresolved");
  });
  it("keeps genuine verified grace warnings in shadow mode", async () => {
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    const s = await setup({ subscriptionStatus: "past_due", currentPeriodEnd: (T + DAY) / 1000, subscriptionDelinquencyStartedAt: T - DAY });
    expect((await s.view()).ownerGuidance).toMatchObject({ kind: "grace", deadlineAt: T + 2 * DAY, enforced: false });
  });
  it("uses one canonical deadline for grace, approaching and exact restriction transitions", async () => {
    const failed = T - DAY, deadline = failed + 3 * DAY;
    const s = await setup({ subscriptionStatus: "past_due", subscriptionDelinquencyStartedAt: failed });
    expect((await s.view()).ownerGuidance).toMatchObject({ kind: "grace", deadlineAt: deadline, nextEvaluationAt: failed + 2 * DAY, enforced: true });
    vi.setSystemTime(failed + 2 * DAY);
    expect((await s.view()).ownerGuidance).toMatchObject({ kind: "approaching", deadlineAt: deadline, nextEvaluationAt: deadline });
    vi.setSystemTime(deadline - 1); expect((await s.view()).ownerGuidance?.kind).toBe("approaching");
    vi.setSystemTime(deadline); expect((await s.view()).ownerGuidance).toMatchObject({ kind: "restricted", deadlineAt: deadline, operationsAvailable: false });
  });
  it.each([
    [{}, "none"],
    [{ subscriptionStatus: "trialing", subscriptionTrialEnd: T + 180 * DAY }, "none"],
    [{ subscriptionIdentityState: "conflict" }, "unresolved"],
    [{ subscriptionIdentityState: "unresolved" }, "unresolved"],
    [{ subscriptionStatus: "past_due" }, "unresolved"],
    [{ cancelAtPeriodEnd: true, currentPeriodEnd: (T + DAY) / 1000 }, "scheduled"],
    [{ subscriptionStatus: "canceled", subscriptionRestrictionAt: T - DAY }, "ended"],
    [{ subscriptionStatus: "canceled" }, "restricted"],
  ] as const)("projects %j as %s without another entitlement policy", async (fields, kind) => {
    const s = await setup(fields), view = await s.view();
    expect(view.ownerGuidance?.kind).toBe(kind);
    expect(view.ownerGuidance?.operationsAvailable).toBe(view.eligibility?.effectiveAllowsOperations);
  });
  it("keeps complimentary access and shadow behavior accurate", async () => {
    const s = await setup({ subscriptionStatus: "past_due", subscriptionDelinquencyStartedAt: T - 4 * DAY });
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    expect((await s.view()).ownerGuidance?.kind).not.toBe("restricted"); expect((await s.view()).ownerGuidance?.enforced).toBe(false);
    await s.t.run(ctx => ctx.db.insert("complimentarySubscriptions", { companyId: s.companyId, active: true, revision: 0, updatedAt: T }));
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    expect((await s.view()).ownerGuidance).toMatchObject({ kind: "none", verifiedAvailable: true, complimentary: true });
  });
  it.each(["manager", "worker", "maintenance"] as const)("returns only neutral availability to %s", async role => {
    const s = await setup({ subscriptionStatus: "past_due", subscriptionDelinquencyStartedAt: T - DAY });
    const owner = await s.view(), view = await s.view(s[role].sessionToken), serialized = JSON.stringify(view);
    expect(view.ownerGuidance).toBeNull();
    expect(view.eligibility?.allowsOperations).toBe(owner.eligibility?.allowsOperations);
    expect(view.eligibility?.nextEvaluationAt).toBe(T + 60000);
    for (const secret of ["cus_private", "sub_private", "past_due", "graceExpiresAt", "delinquencyStartedAt", "stripeCustomerId"]) expect(serialized).not.toContain(secret);
    expect(view.eligibility?.nextEvaluationAt).not.toBe(owner.eligibility?.nextEvaluationAt);
  });
  it("requires the verified staff tenant and keeps diagnostics owner-only", async () => {
    const s = await setup();
    await expect(s.view(s.foreign.sessionToken)).rejects.toThrow("Access denied"); await expect(s.view("unverified")).rejects.toThrow();
    await s.t.run(async ctx => {
      const clientUserId = await ctx.db.insert("clientUsers", { email: "client@synthetic.test", displayName: "Client", status: "active", createdAt: T, updatedAt: T });
      await ctx.db.insert("authSessions", { principalType: "client", clientUserId, version: 1, tokenHash: await hashTokenForLookup("client-session"), createdAt: T, lastUsedAt: T, expiresAt: T + DAY, idleExpiresAt: T + DAY });
    });
    await expect(s.view("client-session")).rejects.toThrow();
    const jobId = await s.t.run(ctx => ctx.db.insert("jobs", { companyId: s.companyId, cleanerIds: [s.worker.userId], type: "standard", status: "confirmed", scheduledDate: "2026-12-04", durationMinutes: 60, reworkCount: 0 }));
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.worker, jobId });
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "past_due", subscriptionDelinquencyStartedAt: T - 3 * DAY + 1000 })); vi.setSystemTime(T + 1000);
    expect(await s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.owner, jobId })).toMatchObject({ allowed: true, reason: "admitted_execution" });
    await expect(s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.manager, jobId })).rejects.toThrow();
    await expect(s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.foreign, jobId })).rejects.toThrow("Access denied");
    await s.t.run(ctx => ctx.db.patch(jobId, { subscriptionExecutionAdmission: undefined }));
    expect(await s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.owner, jobId })).toMatchObject({ allowed: false, reason: "execution_review" });
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionIdentityState: "unresolved", subscriptionDelinquencyStartedAt: undefined }));
    expect(await s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.owner, jobId })).toMatchObject({ allowed: false, reason: "boundary_review" });
  });
});

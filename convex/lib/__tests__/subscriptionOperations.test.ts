import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { existingWorkDecision, requireJobFinancialSettlement, requireSubscriptionOperation, restrictedOperations } from "../subscriptionOperations";
const modules = import.meta.glob("../../**/*.ts");
const T = Date.parse("2026-12-03T12:00:00Z"), DAY = 86400000;
beforeEach(() => {
  vi.useFakeTimers({ now: T });
  vi.stubEnv("TOKEN_PEPPER", "synthetic-phase3-pepper");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "true");
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function setup(fields: any = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Retained business", timezone: "UTC", publicRequestToken: "public-token", subscriptionStatus: "past_due", subscriptionIdentityState: "verified", subscriptionDelinquencyStartedAt: T - 3 * DAY + 1000, ...fields });
    async function staff(role: "owner" | "cleaner" | "manager") {
      const userId = await ctx.db.insert("users", { companyId, role, status: "active", name: role, email: "", passwordHash: "unused" });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup(role), createdAt: T, lastUsedAt: T, expiresAt: T + 90 * DAY, idleExpiresAt: T + 90 * DAY });
      return { userId, sessionToken: role };
    }
    const owner = await staff("owner"), worker = await staff("cleaner"), manager = await staff("manager");
    const propertyId = await ctx.db.insert("properties", { companyId, name: "Home", type: "residential", address: "1 Main", amenities: [], active: true });
    const jobId = await ctx.db.insert("jobs", { companyId, propertyId, cleanerIds: [worker.userId], type: "standard", status: "confirmed", scheduledDate: "2026-12-03", durationMinutes: 60, reworkCount: 0 });
    const siteId = await ctx.db.insert("companySites", { companyId, slug: "retained", templateId: "A", brandName: "Retained", bio: "Service", serviceArea: "Here", isPublished: true });
    return { companyId, owner, worker, manager, propertyId, jobId, siteId };
  });
  return { t, ...ids, expire: () => vi.setSystemTime(T + 1000), start: () => t.mutation(api.mutations.jobs.startJob, { ...ids.worker, jobId: ids.jobId }) };
}
describe("Phase 3 authoritative subscription operation policy", () => {
  it.each([
    [{ subscriptionStatus: "active", subscriptionDelinquencyStartedAt: undefined }, false],
    [{ subscriptionStatus: "trialing", subscriptionTrialEnd: T + 180 * DAY, subscriptionDelinquencyStartedAt: undefined }, false],
    [{}, false],
    [{ subscriptionStatus: "canceled", subscriptionRestrictionAt: T - DAY }, true],
    [{ subscriptionStatus: "unpaid", subscriptionRestrictionAt: T - DAY }, true],
    [{ subscriptionIdentityState: "conflict" }, true],
    [{ subscriptionIdentityState: "unresolved" }, true],
  ] as const)("uses canonical eligibility for %j", async (fields, restricted) => {
    const s = await setup(fields);
    expect(await s.t.run(ctx => restrictedOperations(ctx, s.companyId))).toBe(restricted);
    await s.t.run(async ctx => { for (const operation of ["historical_read", "security_maintenance", "billing_recovery"] as const) await requireSubscriptionOperation(ctx, s.companyId, operation); });
  });
  it("honors complimentary access, exact grace expiration, and default-off shadow behavior", async () => {
    const s = await setup(); s.expire();
    expect(await s.t.run(ctx => restrictedOperations(ctx, s.companyId))).toBe(true);
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    expect(await s.t.run(ctx => restrictedOperations(ctx, s.companyId))).toBe(false);
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    await s.t.run(ctx => ctx.db.insert("complimentarySubscriptions", { companyId: s.companyId, active: true, revision: 0, updatedAt: T }));
    expect(await s.t.run(ctx => restrictedOperations(ctx, s.companyId))).toBe(false);
  });
  it("rejects ordinary and quick creation atomically and both owner and worker late starts", async () => {
    const s = await setup(); s.expire();
    const creation = { ...s.owner, companyId: s.companyId, propertyId: s.propertyId, cleanerIds: [s.worker.userId], type: "standard" as const, scheduledDate: "2026-12-04", durationMinutes: 60 };
    await expect(s.t.mutation(api.mutations.jobs.create, creation)).rejects.toThrow();
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...creation, propertyId: undefined, newProperty: { address: "Never persisted", type: "residential" } })).rejects.toThrow();
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...creation, selfAssign: true, cleanerIds: [] })).rejects.toThrow();
    await expect(s.start()).rejects.toThrow("temporarily unavailable");
    await s.t.run(ctx => ctx.db.patch(s.jobId, { assignedManagerId: s.owner.userId }));
    await expect(s.t.mutation(api.mutations.jobs.ownerStartJob, { ...s.owner, jobId: s.jobId })).rejects.toThrow("temporarily unavailable");
    expect(await s.t.run(ctx => ctx.db.query("jobs").collect())).toHaveLength(1);
    expect(await s.t.run(ctx => ctx.db.query("properties").collect())).toHaveLength(1);
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.subscriptionExecutionAdmission).toBeUndefined();
  });
  it("continues a server-admitted job through upload, checklist, pause/resume, submission and authorized approval", async () => {
    const s = await setup(); await s.start();
    const form = await s.t.run(ctx => ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", s.jobId)).unique());
    const upload = await s.t.mutation(api.attachmentUploads.begin, { sessionToken: s.worker.sessionToken, target: { kind: "formPhoto", formId: form!._id }, mimeType: "image/jpeg" });
    const storageId = await s.t.run(ctx => ctx.storage.store(new Blob(["synthetic"], { type: upload.contentType })));
    await s.t.run(ctx => ctx.db.patch(storageId, { contentType: upload.contentType }));
    s.expire();
    await s.t.mutation(api.mutations.jobs.pauseJob, { ...s.worker, jobId: s.jobId, reason: "supplies" });
    await s.t.mutation(api.mutations.jobs.resumeJob, { ...s.worker, jobId: s.jobId });
    await s.t.mutation(api.mutations.forms.addPhoto, { ...s.worker, formId: form!._id, photoStorageId: storageId, uploadIntentId: upload.intentId });
    for (const item of await s.t.query(api.queries.forms.getItems, { ...s.worker, formId: form!._id })) await s.t.mutation(api.mutations.forms.updateItem, { ...s.worker, itemId: item._id, completed: true });
    await s.t.mutation(api.mutations.forms.submit, { ...s.worker, formId: form!._id, performedWorkerIds: [s.worker.userId] });
    await expect(s.t.mutation(api.mutations.forms.approve, { ...s.manager, formId: form!._id })).rejects.toThrow();
    await s.t.mutation(api.mutations.forms.approve, { ...s.owner, formId: form!._id });
    await s.t.mutation(api.mutations.forms.approve, { ...s.owner, formId: form!._id });
    expect(await s.t.run(ctx => ctx.db.get(s.jobId))).toMatchObject({ status: "approved", subscriptionExecutionAdmission: { startedAt: T, workerIds: [s.worker.userId] } });
    expect(await s.t.run(ctx => ctx.db.query("forms").collect())).toHaveLength(1);
    expect(await s.t.run(ctx => ctx.db.query("cleanerPayments").collect())).toHaveLength(0);
  });
  it("does not trust backdated status, changed assignments or an unknown restriction boundary", async () => {
    const s = await setup(); s.expire();
    await s.t.run(ctx => ctx.db.patch(s.jobId, { status: "in_progress", startedAt: T - DAY }));
    await expect(s.t.mutation(api.mutations.jobs.resumeJob, { ...s.worker, jobId: s.jobId })).rejects.toThrow("verification");
    expect(await s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.owner, jobId: s.jobId })).toMatchObject({ allowed: false, reason: "execution_review", proofPresent: false });
    await expect(s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.worker, jobId: s.jobId })).rejects.toThrow();
    vi.setSystemTime(T); await s.t.run(ctx => ctx.db.patch(s.jobId, { status: "confirmed", startedAt: undefined })); await s.start(); s.expire();
    await s.t.run(ctx => ctx.db.patch(s.jobId, { assignmentRevision: 1 }));
    await expect(s.t.mutation(api.mutations.jobs.resumeJob, { ...s.worker, jobId: s.jobId })).rejects.toThrow("verification");
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionIdentityState: "unresolved", subscriptionDelinquencyStartedAt: undefined }));
    expect(await s.t.query(api.subscriptionOperationChecks.reviewExistingWork, { ...s.owner, jobId: s.jobId })).toMatchObject({ allowed: false, reason: "boundary_review", boundaryKnown: false });
  });
  it("retains publication preference and neutral public behavior across restriction and recovery", async () => {
    const s = await setup();
    const view = () => s.t.query(api.queries.companySites.getBySlug, { slug: "retained", refreshKey: Date.now() });
    expect(await view()).toMatchObject({ brandName: "Retained", refreshAt: T + 1000 });
    s.expire(); expect(await view()).toBeNull();
    expect(await s.t.query(api.queries.companySites.getReviewedFeedbackBySlug, { slug: "retained" })).toEqual([]);
    await expect(s.t.mutation(api.mutations.clientRequests.createClientRequestByToken, { token: "public-token", requesterName: "Visitor", requesterEmail: "visitor@synthetic.test" })).rejects.toThrow("temporarily unavailable");
    expect(await s.t.run(ctx => ctx.db.get(s.siteId))).toMatchObject({ isPublished: true, slug: "retained" });
    expect(await s.t.run(ctx => ctx.db.query("clientRequests").collect())).toHaveLength(0);
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "active", subscriptionDelinquencyStartedAt: undefined }));
    expect(await view()).toMatchObject({ brandName: "Retained" });
    await s.t.run(ctx => ctx.db.patch(s.siteId, { isPublished: false })); expect(await view()).toBeNull();
  });
  it("preserves shadow publication and contains ambiguous new financial sources", async () => {
    const s = await setup(); s.expire(); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "false");
    expect(await s.t.query(api.queries.companySites.getBySlug, { slug: "retained" })).not.toBeNull();
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    await expect(s.t.run(async ctx => requireJobFinancialSettlement(ctx, (await ctx.db.get(s.jobId))!))).rejects.toThrow("verification");
    await s.t.run(ctx => ctx.db.patch(s.jobId, { status: "approved", approvedAt: T }));
    await s.t.run(async ctx => requireJobFinancialSettlement(ctx, (await ctx.db.get(s.jobId))!));
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionDelinquencyStartedAt: undefined, subscriptionRestrictionAt: undefined, subscriptionIdentityState: "unresolved" }));
    await expect(s.t.run(async ctx => requireJobFinancialSettlement(ctx, (await ctx.db.get(s.jobId))!))).rejects.toThrow("verification");
  });
  it("rechecks queued calendar work and preserves saved credentials/preferences on suspension", async () => {
    const s = await setup(); vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false");
    const connectionId = await s.t.run(ctx => ctx.db.insert("calendarConnections", { companyId: s.companyId, propertyId: s.propertyId, createdBy: s.owner.userId, platform: "airbnb", icalUrl: "https://calendar.synthetic/feed", enabled: true, initialSyncCutoff: "2026-12-01", lastSyncStatus: "success", consecutiveErrors: 0, createdAt: T }));
    expect(await s.t.mutation(api.mutations.calendarSync.triggerSync, { sessionToken: s.owner.sessionToken, connectionId })).toBe("scheduled");
    const before = await s.t.run(ctx => ctx.db.get(connectionId)); s.expire();
    expect(await s.t.mutation(internal.mutations.calendarSync.beginSyncAttempt, { connectionId, attemptId: before!.syncAttempt!.id, scheduled: true })).toBeNull();
    expect(await s.t.run(ctx => ctx.db.get(connectionId))).toMatchObject({ enabled: true, icalUrl: "https://calendar.synthetic/feed", subscriptionSuspendedAt: T + 1000, consecutiveErrors: 0 });
    expect(await s.t.mutation(api.mutations.calendarSync.triggerSync, { sessionToken: s.owner.sessionToken, connectionId })).toBe("suspended");
    await s.t.mutation(internal.mutations.calendarSync.cronTick, {});
    expect(await s.t.run(ctx => ctx.db.query("jobs").collect())).toHaveLength(1);
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "active", subscriptionDelinquencyStartedAt: undefined }));
    // Admission clears only subscription suspension and records a future-only generation floor.
    await s.t.mutation(internal.mutations.calendarSync.beginSyncAttempt, { connectionId, attemptId: "recovered" });
    expect(await s.t.run(ctx => ctx.db.get(connectionId))).toMatchObject({ enabled: true, subscriptionGenerationNotBefore: "2026-12-04" });
  });
  it("blocks recurring generation, then generates only current/future dates once after recovery", async () => {
    const s = await setup();
    const scheduleId = await s.t.run(async ctx => {
      const accountId = await ctx.db.insert("commercialAccounts", { companyId: s.companyId, clientName: "Business", status: "active", createdAt: T, updatedAt: T });
      return ctx.db.insert("commercialSchedules", { companyId: s.companyId, commercialAccountId: accountId, propertyId: s.propertyId, title: "Daily", status: "active", frequency: "daily", startDate: "2026-12-01", createdAt: T, updatedAt: T });
    });
    const args = { ...s.owner, commercialScheduleId: scheduleId, startDate: "2026-12-01", endDate: "2026-12-05" };
    s.expire(); await expect(s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, args)).rejects.toThrow("temporarily unavailable");
    expect(await s.t.run(ctx => ctx.db.get(scheduleId))).toMatchObject({ status: "active" });
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "active", subscriptionDelinquencyStartedAt: undefined }));
    expect(await s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, args)).toMatchObject({ createdCount: 3 });
    expect(await s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, args)).toMatchObject({ createdCount: 0, skippedDuplicateCount: 3 });
    const jobs = await s.t.run(ctx => ctx.db.query("jobs").collect());
    expect(jobs.filter(j => j.commercialScheduleId === scheduleId).map(j => j.scheduledDate).sort()).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
  });
  it("validates both tenants for new sharing while leaving active recipient operations independent", async () => {
    const s = await setup();
    const recipient = await s.t.run(async ctx => {
      const companyId = await ctx.db.insert("companies", { name: "Partner", timezone: "UTC", subscriptionStatus: "active", subscriptionIdentityState: "verified" });
      const userId = await ctx.db.insert("users", { companyId, name: "Partner", email: "", passwordHash: "unused", role: "owner", status: "active" });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup("partner"), createdAt: T, lastUsedAt: T, expiresAt: T + DAY, idleExpiresAt: T + DAY });
      await ctx.db.insert("ownerConnections", { companyAId: s.companyId, companyBId: companyId, status: "active", createdAt: T });
      return { companyId, userId, sessionToken: "partner" };
    });
    const shared = await s.t.mutation(api.mutations.partners.shareJob, { ...s.owner, jobId: s.jobId, toCompanyId: recipient.companyId, sharePackage: false });
    s.expire();
    await expect(s.t.mutation(api.mutations.partners.acceptSharedJob, { userId: recipient.userId, sessionToken: recipient.sessionToken, sharedJobId: shared.sharedJobId })).rejects.toThrow("temporarily unavailable");
    expect(await s.t.run(ctx => restrictedOperations(ctx, recipient.companyId))).toBe(false);
    await expect(s.t.mutation(api.mutations.partners.shareJob, { ...s.owner, jobId: s.jobId, toCompanyId: recipient.companyId })).rejects.toThrow();
    await s.t.mutation(api.mutations.partners.rejectSharedJob, { userId: recipient.userId, sessionToken: recipient.sessionToken, sharedJobId: shared.sharedJobId });
    expect(await s.t.run(ctx => ctx.db.get(shared.sharedJobId))).toMatchObject({ status: "rejected" });
  });

  it("bounds quality rework to the admitted job and retains safety reporting without new maintenance work", async () => {
    const s = await setup(); await s.start(); s.expire();
    const form = await s.t.run(ctx => ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", s.jobId)).unique());
    for (const item of await s.t.query(api.queries.forms.getItems, { ...s.worker, formId: form!._id })) await s.t.mutation(api.mutations.forms.updateItem, { ...s.worker, itemId: item._id, completed: true });
    await s.t.mutation(api.mutations.forms.submit, { ...s.worker, formId: form!._id, performedWorkerIds: [s.worker.userId] });
    await s.t.run(ctx => ctx.db.patch(s.manager.userId, { canSeeAllJobs: true }));
    await s.t.mutation(api.mutations.inspections.submit, { ...s.manager, jobId: s.jobId, readinessScore: 8, severity: "none" });
    await s.t.mutation(api.mutations.forms.requestRework, { ...s.owner, formId: form!._id, notes: "Correct the same checklist" });
    await s.start();
    expect(await s.t.run(ctx => ctx.db.get(s.jobId))).toMatchObject({ status: "in_progress", reworkCount: 1, subscriptionExecutionAdmission: { startedAt: T, originSequence: 1 } });
    const redFlagId = await s.t.mutation(api.mutations.redFlags.create, { ...s.worker, companyId: s.companyId, propertyId: s.propertyId, jobId: s.jobId, category: "safety", severity: "high", note: "Hazard reported" });
    await expect(s.t.mutation(api.mutations.redFlags.createMaintenanceJob, { ...s.owner, flagId: redFlagId, scheduledDate: "2026-12-04", cleanerIds: [s.worker.userId] })).rejects.toThrow();
    await s.t.run(ctx => ctx.db.patch(s.jobId, { scheduledDate: "2026-12-04" }));
    await expect(s.t.mutation(api.mutations.forms.updateItem, { ...s.worker, itemId: (await s.t.query(api.queries.forms.getItems, { ...s.worker, formId: form!._id }))[0]._id, completed: false })).rejects.toThrow("verification");
    expect(await s.t.run(ctx => ctx.db.query("jobs").collect())).toHaveLength(1);
  });

});

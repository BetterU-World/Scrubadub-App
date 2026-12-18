import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashPassword } from "../password";

const modules = import.meta.glob("../../**/*.ts");
const password = "quick-test-password";

async function setup() {
  const t = convexTest(schema, modules);
  const passwordHash = await hashPassword(password);
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Quick Co", timezone: "America/New_York", subscriptionStatus: "active" });
    const ownerId = await ctx.db.insert("users", { companyId, name: "Owner", email: "quick-owner@test.dev", passwordHash, role: "owner", status: "active" });
    const managerId = await ctx.db.insert("users", { companyId, name: "Manager", email: "quick-manager@test.dev", passwordHash, role: "manager", status: "active", canCreateJobs: true, canManageClients: true, canAssignCleaners: true });
    const cleanerId = await ctx.db.insert("users", { companyId, name: "Cleaner", email: "quick-cleaner@test.dev", passwordHash, role: "cleaner", status: "active" });
    const clientUserId = await ctx.db.insert("clientUsers", { email: "quick-client@test.dev", passwordHash, displayName: "Client", status: "active", createdAt: 1, updatedAt: 1 });
    const clientId = await ctx.db.insert("clientRelationships", { companyId, clientUserId, displayName: "Client", clientType: "residential", status: "active", createdAt: 1, updatedAt: 1 });
    return { companyId, ownerId, managerId, cleanerId, clientId, clientUserId };
  });
  const ownerAuth = await t.action(api.authActions.signIn, { email: "quick-owner@test.dev", password });
  const managerAuth = await t.action(api.authActions.signIn, { email: "quick-manager@test.dev", password });
    const cleanerAuth = await t.action(api.authActions.signIn, { email: "quick-cleaner@test.dev", password });
    const clientAuth = await t.action(api.clientAuthActions.signIn, { email: "quick-client@test.dev", password });
  const base = { companyId: ids.companyId, type: "standard" as const, scheduledDate: "2030-01-01", startTime: "10:00", durationMinutes: 120, cleanerIds: [] as typeof ids.cleanerId[] };
  return { t, ...ids, ownerAuth, managerAuth, cleanerAuth, clientAuth, base };
}

describe("quick jobs V1", () => {
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(() => {
    process.env.TOKEN_PEPPER = "quick-jobs-test-pepper";
    process.env.RESEND_API_KEY = "test";
    process.env.RESEND_FROM_EMAIL = "test@example.com";
    process.env.APP_URL = "http://localhost:5173";
  });

  it("takes an explicit solo cleaning through canonical timing, evidence and approval", async () => {
    const s = await setup();
    const auth = { userId: s.ownerId, sessionToken: s.ownerAuth.sessionToken };
    const jobId = await s.t.mutation(api.mutations.jobs.createQuick, {
      ...s.base, ...auth, selfAssign: true, newProperty: { address: "1 Birch", type: "residential" },
    });
    expect(await s.t.query(api.workerCompensation.submissionCandidates, { ...auth, jobId })).toEqual([{ userId: s.ownerId, displayName: "Owner" }]);
    const read = () => s.t.run(ctx => ctx.db.get(jobId));
    const job = await read();
    expect(job).toMatchObject({ assignedManagerId: s.ownerId, cleanerIds: [], status: "scheduled", acceptanceStatus: "pending" });
    expect(job?.clientRelationshipId).toBeUndefined();
    expect(job?.startedAt).toBeUndefined();
    const work = { ...auth, jobId };
    await s.t.mutation(api.mutations.jobs.ownerStartJob, work);
    await s.t.mutation(api.mutations.jobs.ownerPauseJob, { ...work, reason: "break" });
    const complete = () => s.t.mutation(api.mutations.jobs.ownerCompleteJob, { ...work, performedWorkerIds: [s.ownerId] });
    await expect(complete()).rejects.toThrow("Resume");
    await s.t.mutation(api.mutations.jobs.ownerResumeJob, work);
    await expect(s.t.mutation(api.mutations.jobs.ownerCompleteJob, work)).rejects.toThrow("Confirm the workers");
    await complete();
    expect(await read()).toMatchObject({
      status: "approved", approvedExecutionSequence: 1, approvedAt: expect.any(Number), completedAt: expect.any(Number),
      pauseHistory: [expect.objectContaining({ reason: "break", resumedAt: expect.any(Number) })],
      executionHistory: [expect.objectContaining({ confirmedById: s.ownerId, workers: [expect.objectContaining({ userId: s.ownerId })] })],
    });
    await expect(s.t.mutation(api.mutations.jobs.ownerStartJob, work)).rejects.toThrow("current status");
    const audit = await s.t.run(ctx => ctx.db.query("auditLog").withIndex("by_companyId_timestamp", q => q.eq("companyId", s.companyId)).take(30));
    expect(audit.filter(a => a.entityId === jobId && a.userId === s.ownerId).map(a => a.action))
      .toEqual(expect.arrayContaining(["create_job", "owner_start_job", "pause_job", "resume_job", "owner_complete_job"]));
  });

  it("keeps oversight independent of team and direct assignments on saved properties", async () => {
    const s = await setup();
    const args = { ...s.base, userId: s.ownerId, sessionToken: s.ownerAuth.sessionToken };
    const first = await s.t.mutation(api.mutations.jobs.createQuick, { ...args, newProperty: { address: "2 Birch", type: "residential" } });
    const initial = await s.t.run(ctx => ctx.db.get(first));
    expect(initial?.assignedManagerId).toBeUndefined();
    await expect(s.t.mutation(api.mutations.jobs.ownerStartJob, { userId: s.ownerId, sessionToken: args.sessionToken, jobId: first })).rejects.toThrow("self-assigned");
    const propertyId = initial!.propertyId!;
    // Keep scheduled dispatch work isolated from subsequent convex-test transactions.
    vi.useFakeTimers();
    const team = await s.t.run(ctx => ctx.db.insert("teams", { companyId: s.companyId, name: "Blue", active: true, createdBy: s.ownerId, createdAt: 1, updatedAt: 1 }));
    for (const selfAssign of [false, true]) {
      const id = await s.t.mutation(api.mutations.jobs.createQuick, { ...args, propertyId, selfAssign, cleanerIds: [s.cleanerId], assignedTeamId: team });
      const saved = await s.t.run(ctx => ctx.db.get(id));
      expect(saved?.assignedManagerId).toBe(selfAssign ? s.ownerId : undefined);
      expect(saved).toMatchObject({ cleanerIds: [s.cleanerId], assignedTeamId: team, acceptanceStatus: "pending" });
    }
    const solo = await s.t.mutation(api.mutations.jobs.createQuick, { ...args, propertyId, selfAssign: true });
    const work = { userId: s.ownerId, sessionToken: args.sessionToken, jobId: solo };
    await s.t.mutation(api.mutations.jobs.cancel, { ...work, reason: "client_cancelled" });
    await expect(s.t.mutation(api.mutations.jobs.ownerStartJob, work)).rejects.toThrow("current status");
    const full = await s.t.mutation(api.mutations.jobs.create, { ...args, propertyId, assignedManagerId: s.ownerId });
    expect((await s.t.run(ctx => ctx.db.get(full)))?.assignedManagerId).toBe(s.ownerId);
  });

  it("rejects unauthorized self assignment before creating a location", async () => {
    const s = await setup();
    const args = { ...s.base, selfAssign: true, userId: s.ownerId, sessionToken: s.ownerAuth.sessionToken,
      newProperty: { address: "3 Birch", type: "residential" as const } };
    for (const patch of [
      { sessionToken: "" }, { sessionToken: "invalid" }, { userId: s.managerId },
      { userId: s.managerId, sessionToken: s.managerAuth.sessionToken },
      { userId: s.cleanerId, sessionToken: s.cleanerAuth.sessionToken }, { type: "maintenance" as const },
    ]) await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...args, ...patch })).rejects.toThrow();
    const foreign = await s.t.run(async ctx => {
      const companyId = await ctx.db.insert("companies", { name: "Other", timezone: "UTC" });
      return ctx.db.insert("properties", { companyId, name: "Other", address: "Other", type: "residential", active: true, amenities: [] });
    });
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...args, newProperty: undefined, propertyId: foreign })).rejects.toThrow("Active property");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 365 * 86_400_000);
    await expect(s.t.mutation(api.mutations.jobs.createQuick, args)).rejects.toThrow();
    expect(await s.t.run(ctx => ctx.db.query("jobs").first())).toBeNull();
    expect(await s.t.run(ctx => ctx.db.query("properties").withIndex("by_companyId_active", q => q.eq("companyId", s.companyId)).first())).toBeNull();
  });

  it("creates and reuses one unmanaged property, snapshots contact, and preserves history on conversion", async () => {
    const s = await setup();
    const auth = { userId: s.ownerId, sessionToken: s.ownerAuth.sessionToken };
    const firstId = await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, newProperty: { address: "1 Main St", type: "residential" }, contact: { name: "Jane" }, customerChargeCents: 18000 });
    const first = await s.t.run(ctx => ctx.db.get(firstId));
    const propertyId = first!.propertyId!;
    expect(first).toMatchObject({ customerChargeCents: 18000, serviceContactSnapshot: { name: "Jane" } });
    expect(await s.t.run(ctx => ctx.db.get(propertyId))).toMatchObject({ managementStatus: "unmanaged", contactName: "Jane", name: "1 Main St" });
    const secondId = await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, propertyId, contact: { name: "Bob" }, customerChargeCents: 0 });
    expect((await s.t.run(ctx => ctx.db.get(secondId)))?.propertyId).toEqual(propertyId);
    expect((await s.t.run(ctx => ctx.db.get(propertyId)))?.contactName).toBe("Jane");
    const portalAuth = { clientUserId: s.clientUserId, sessionToken: s.clientAuth.sessionToken };
    expect((await s.t.query(api.queries.clientPortal.getClientLocations, portalAuth)).properties).toHaveLength(0);
    await s.t.mutation(api.mutations.properties.manage, { ...auth, propertyId, clientRelationshipId: s.clientId });
    expect(await s.t.run(ctx => ctx.db.get(propertyId))).toMatchObject({ managementStatus: "managed", clientRelationshipId: s.clientId });
    expect((await s.t.run(ctx => ctx.db.get(firstId)))?.clientRelationshipId).toBeUndefined();
    const locations = await s.t.query(api.queries.clientPortal.getClientLocations, portalAuth);
    expect(locations.properties).toMatchObject([{ _id: propertyId }]);
    expect(locations.properties[0]).not.toHaveProperty("contactName");
    const servicesBefore = await s.t.query(api.queries.clientPortal.getClientServices, portalAuth);
    expect(JSON.stringify(servicesBefore)).not.toContain(String(firstId));
    const thirdId = await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, propertyId });
    expect((await s.t.run(ctx => ctx.db.get(thirdId)))?.clientRelationshipId).toEqual(s.clientId);
    const history = await s.t.query(api.queries.properties.getHistory, { ...auth, propertyId });
    expect(history.totalJobs).toBe(3);
  });

  it("creates a Client after early conversion, links the same Property, and preserves historical Jobs", async () => {
    const s = await setup();
    const owner = { userId: s.ownerId, sessionToken: s.ownerAuth.sessionToken };
    const quickId = await s.t.mutation(api.mutations.jobs.createQuick, { ...owner, ...s.base, newProperty: { address: "10 Main", type: "residential" }, contact: { name: "Jane", phone: "555-1212", email: "jane@example.com" } });
    const quick = await s.t.run(ctx => ctx.db.get(quickId));
    const propertyId = quick!.propertyId!;
    await s.t.mutation(api.mutations.properties.manage, { ...owner, propertyId });
    expect(await s.t.run(ctx => ctx.db.get(propertyId))).toMatchObject({ managementStatus: "managed" });
    expect((await s.t.run(ctx => ctx.db.get(propertyId)))?.clientRelationshipId).toBeUndefined();

    const manager = { userId: s.managerId, sessionToken: s.managerAuth.sessionToken };
    await s.t.run(ctx => ctx.db.patch(s.managerId, { canManageClients: false }));
    const input = { displayName: "Jane", clientType: "residential" as const, primaryContactName: "Jane", email: "jane@example.com", phone: "555-1212", status: "active" as const, originatingPropertyId: propertyId };
    await expect(s.t.mutation(api.mutations.clientRelationships.create, { ...manager, ...input })).rejects.toThrow("canManageClients");
    await s.t.run(ctx => ctx.db.patch(s.managerId, { canManageClients: true }));
    const foreignCompanyId = await s.t.run(ctx => ctx.db.insert("companies", { name: "Other", timezone: "America/New_York", subscriptionStatus: "active" }));
    const foreignPropertyId = await s.t.run(ctx => ctx.db.insert("properties", { companyId: foreignCompanyId, name: "Foreign", address: "Elsewhere", type: "residential", amenities: [], active: true }));
    await expect(s.t.mutation(api.mutations.clientRelationships.create, { ...manager, ...input, originatingPropertyId: foreignPropertyId })).rejects.toThrow("Property not found");
    const clientId = await s.t.mutation(api.mutations.clientRelationships.create, { ...manager, ...input });
    expect(await s.t.run(ctx => ctx.db.get(clientId))).toMatchObject({ primaryContactName: "Jane", email: "jane@example.com", phone: "555-1212" });
    expect(await s.t.run(ctx => ctx.db.get(propertyId))).toMatchObject({ managementStatus: "managed", clientRelationshipId: clientId });
    expect((await s.t.run(ctx => ctx.db.get(quickId)))?.clientRelationshipId).toBeUndefined();
    expect(await s.t.run(ctx => ctx.db.get(quickId))).toMatchObject({ serviceContactSnapshot: { name: "Jane", phone: "555-1212", email: "jane@example.com" } });
    const futureId = await s.t.mutation(api.mutations.jobs.createQuick, { ...owner, ...s.base, propertyId });
    expect((await s.t.run(ctx => ctx.db.get(futureId)))?.clientRelationshipId).toEqual(clientId);
    await expect(s.t.mutation(api.mutations.clientRelationships.create, { ...owner, ...input })).rejects.toThrow("already has a client");
    const ownerPropertyId = await s.t.run(ctx => ctx.db.insert("properties", { companyId: s.companyId, name: "Owner Property", address: "11 Main", type: "residential", amenities: [], active: true, managementStatus: "managed" }));
    const ownerClientId = await s.t.mutation(api.mutations.clientRelationships.create, { ...owner, ...input, originatingPropertyId: ownerPropertyId });
    expect((await s.t.run(ctx => ctx.db.get(ownerPropertyId)))?.clientRelationshipId).toEqual(ownerClientId);
  });

  it("composes manager permissions and rolls back a failed new-location Job", async () => {
    const s = await setup();
    const auth = { userId: s.managerId, sessionToken: s.managerAuth.sessionToken };
    const newProperty = { address: "2 Main St", type: "residential" as const };
    const id = await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, newProperty });
    const propertyId = (await s.t.run(ctx => ctx.db.get(id)))!.propertyId!;
    await s.t.run(ctx => ctx.db.patch(s.managerId, { canManageClients: false }));
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, newProperty })).rejects.toThrow("Property management");
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, propertyId, updatePropertyContact: true })).rejects.toThrow("Property management");
    await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, propertyId });
    await s.t.run(ctx => ctx.db.patch(s.managerId, { canManageClients: true, canAssignCleaners: false, canManageSchedule: false }));
    await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, newProperty: { address: "3 Main", type: "residential" } });
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, propertyId, cleanerIds: [s.cleanerId] })).rejects.toThrow("assignment");
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, newProperty: { address: "bad", type: "residential" }, durationMinutes: 0 })).rejects.toThrow("schedule");
    const properties = await s.t.query(api.queries.properties.list, { ...auth, companyId: s.companyId });
    expect(properties.some(p => p.address === "bad")).toBe(false);
    await s.t.run(ctx => ctx.db.patch(s.managerId, { canCreateJobs: false }));
    await expect(s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, propertyId })).rejects.toThrow("Job creation");
  });

  it("separates manager Property reading from management", async () => {
    const s = await setup();
    const auth = { userId: s.managerId, sessionToken: s.managerAuth.sessionToken };
    const propertyId = await s.t.run(ctx => ctx.db.insert("properties", { companyId: s.companyId, name: "Existing", address: "6 Main", type: "residential", amenities: [], active: true }));
    for (const capabilities of [
      { canCreateJobs: true, canManageSchedule: false, canManageClients: false },
      { canCreateJobs: false, canManageSchedule: true, canManageClients: false },
      { canCreateJobs: false, canManageSchedule: false, canManageClients: true },
    ]) {
      await s.t.run(ctx => ctx.db.patch(s.managerId, capabilities));
      expect(await s.t.query(api.queries.properties.list, { ...auth, companyId: s.companyId })).toHaveLength(1);
      expect((await s.t.query(api.queries.properties.get, { ...auth, propertyId }))?._id).toEqual(propertyId);
      if (!capabilities.canManageClients) {
        await expect(s.t.mutation(api.mutations.properties.toggleActive, { ...auth, propertyId })).rejects.toThrow("canManageClients");
      } else {
        await s.t.mutation(api.mutations.properties.toggleActive, { ...auth, propertyId });
        expect((await s.t.run(ctx => ctx.db.get(propertyId)))?.active).toBe(false);
      }
    }
    await s.t.run(ctx => ctx.db.patch(s.managerId, { canCreateJobs: false, canManageSchedule: false, canManageClients: false }));
    await expect(s.t.query(api.queries.properties.list, { ...auth, companyId: s.companyId })).rejects.toThrow("Property directory permission required");
    await expect(s.t.query(api.queries.properties.get, { ...auth, propertyId })).rejects.toThrow("Property access permission required");
  });

  it("rejects a mismatched red flag and keeps worker job results free of charge and contact", async () => {
    const s = await setup();
    const auth = { userId: s.ownerId, sessionToken: s.ownerAuth.sessionToken };
    const id = await s.t.mutation(api.mutations.jobs.createQuick, { ...auth, ...s.base, newProperty: { address: "4 Main", type: "residential" }, contact: { name: "Jane" }, customerChargeCents: 10000 });
    await s.t.run(ctx => ctx.db.patch(id, { cleanerIds: [s.cleanerId] }));
    const propertyId = (await s.t.run(ctx => ctx.db.get(id)))!.propertyId!;
    const otherId = await s.t.run(ctx => ctx.db.insert("properties", { companyId: s.companyId, name: "Other", address: "5 Main", type: "residential", amenities: [], active: true }));
    const worker = { userId: s.cleanerId, sessionToken: s.cleanerAuth.sessionToken, companyId: s.companyId, jobId: id, category: "damage" as const, severity: "low" as const, note: "Issue" };
    await expect(s.t.mutation(api.mutations.redFlags.create, { ...worker, propertyId: otherId })).rejects.toThrow("does not match");
    await s.t.mutation(api.mutations.redFlags.create, { ...worker, propertyId });
    const shown = await s.t.query(api.queries.jobs.get, { userId: s.cleanerId, sessionToken: s.cleanerAuth.sessionToken, jobId: id });
    expect(shown).not.toHaveProperty("customerChargeCents");
    expect(shown).not.toHaveProperty("serviceContactSnapshot");
    expect(shown?.property).not.toHaveProperty("contactName");
  });
});

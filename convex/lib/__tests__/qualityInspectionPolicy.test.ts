import { beforeEach, describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import type { Id } from "../../_generated/dataModel";

// Characterize existing contracts before resolving the SEV2-10 founder gate.
const modules = import.meta.glob("../../**/*.ts");
beforeEach(() => {
  process.env.TOKEN_PEPPER = "quality-policy-test-pepper";
});
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const companyId = await ctx.db.insert("companies", {
      name: "Synthetic QA",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const foreignCompanyId = await ctx.db.insert("companies", {
      name: "Foreign",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const users = {} as Record<string, Id<"users">>;
    for (const name of ["owner", "manager", "worker", "foreign"]) {
      const id = await ctx.db.insert("users", {
        companyId: name === "foreign" ? foreignCompanyId : companyId,
        name,
        email: "",
        passwordHash: "unused",
        status: "active",
        role:
          name === "owner"
            ? "owner"
            : name === "manager"
              ? "manager"
              : "cleaner",
        canSeeAllJobs: name === "manager",
        canManageSchedule: name === "manager",
      });
      users[name] = id;
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId: id,
        tokenHash: await hashTokenForLookup(name),
        version: 1,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        expiresAt: Date.now() + 3600000,
        idleExpiresAt: Date.now() + 3600000,
      });
    }
    const propertyId = await ctx.db.insert("properties", {
      companyId,
      name: "Synthetic home",
      type: "residential",
      address: "Synthetic",
      amenities: [],
      active: true,
    });
    const jobId = await ctx.db.insert("jobs", {
      companyId,
      propertyId,
      cleanerIds: [users.worker],
      type: "standard",
      status: "in_progress",
      scheduledDate: "2026-12-08",
      durationMinutes: 60,
      reworkCount: 0,
      startedAt: Date.now() - 60000,
    });
    const formId = await ctx.db.insert("forms", {
      companyId,
      jobId,
      cleanerId: users.worker,
      status: "in_progress",
    });
    const itemId = await ctx.db.insert("formItems", {
      formId,
      section: "Bathroom",
      itemName: "Clean required bathroom",
      completed: false,
      isRedFlag: false,
      completionRequired: true,
      photoRequired: false,
      notesAllowed: true,
      order: 0,
    });
    return { companyId, propertyId, users, jobId, formId, itemId };
  });
  const auth = (name = "worker") => ({
    userId: ids.users[name],
    sessionToken: name,
  });
  const inspect = (extra = {}) =>
    t.mutation(api.mutations.inspections.submit, {
      ...auth("manager"),
      jobId: ids.jobId,
      readinessScore: 9,
      severity: "none" as const,
      ...extra,
    });
  const submit = async (name = "worker") => {
    await t.mutation(api.mutations.forms.updateItem, {
      ...auth(name),
      itemId: ids.itemId,
      completed: true,
      expectedRevision: 0,
      operationId: "complete-required-task",
    });
    await t.mutation(api.mutations.forms.submit, {
      ...auth(name),
      formId: ids.formId,
      performedWorkerIds: [ids.users[name]],
    });
  };
  return { t, ...ids, auth, inspect, submit };
}

describe("SEV2-10 existing QA policy characterization", () => {
  it("visible scheduling managers can inspect without approval or configuration capability", async () => {
    const s = await setup();
    await s.inspect();
    const summary = await s.t.query(api.queries.inspections.getSummary, {
      ...s.auth("manager"),
      jobId: s.jobId,
    });
    expect(summary).toMatchObject({ count: 1, latestScore: 9 });
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "in_progress",
    );
    await expect(
      s.t.mutation(api.mutations.forms.approve, {
        ...s.auth("manager"),
        formId: s.formId,
      }),
    ).rejects.toThrow("review permission");
  });
  it("owner inspection is restricted to self-assigned jobs", async () => {
    const s = await setup();
    const args = {
      ...s.auth("owner"),
      jobId: s.jobId,
      readinessScore: 9,
      severity: "none" as const,
    };
    await expect(
      s.t.mutation(api.mutations.jobs.ownerSubmitInspection, args),
    ).rejects.toThrow("not self-assigned");
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { assignedManagerId: s.users.owner }),
    );
    await s.t.mutation(api.mutations.jobs.ownerSubmitInspection, args);
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "in_progress",
    );
  });
  it("the manager who performed and submitted work can also inspect it without approving it", async () => {
    const s = await setup();
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { cleanerIds: [s.users.manager] }),
    );
    await s.submit("manager");
    const before = await s.t.run((ctx) => ctx.db.get(s.itemId));
    await s.inspect();
    expect(await s.t.run((ctx) => ctx.db.get(s.itemId))).toEqual(before);
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "submitted",
    );
  });
  it("critical low-score findings neither request rework nor block explicit normal approval", async () => {
    const s = await setup();
    await s.submit();
    const before = await s.t.run((ctx) => ctx.db.get(s.itemId));
    const inspectionId = await s.inspect({
      readinessScore: 1,
      severity: "critical",
      notes: "Required quality correction",
    });
    const flags = await s.t.run((ctx) =>
      ctx.db
        .query("redFlags")
        .withIndex("by_jobId", (q) => q.eq("jobId", s.jobId))
        .collect(),
    );
    expect(flags).toHaveLength(1);
    expect(flags[0].inspectionId).toBe(inspectionId);
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "submitted",
    );
    await s.t.mutation(api.mutations.forms.approve, {
      ...s.auth("owner"),
      formId: s.formId,
    });
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "approved",
    );
    expect(await s.t.run((ctx) => ctx.db.get(s.itemId))).toEqual(before);
  });
  it("legacy high readiness can be recorded during exception review but cannot certify execution or approval", async () => {
    const s = await setup();
    await s.t.mutation(api.taskExceptions.report, {
      sessionToken: "worker",
      itemId: s.itemId,
      reason: "no_access",
      note: "Bathroom inaccessible",
      operationId: "report-locked-bathroom",
    });
    const current = await s.t.query(api.taskExceptions.get, {
      sessionToken: "worker",
      jobId: s.jobId,
    });
    await s.t.mutation(api.taskExceptions.handoff, {
      sessionToken: "worker",
      jobId: s.jobId,
      expectedState: current.token,
      reason: "Visit ended with inaccessible required work",
      operationId: "end-visit-for-review",
    });
    await s.inspect({ readinessScore: 10 });
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job).toMatchObject({ status: "exception_review" });
    expect(job?.completedAt).toBeUndefined();
    expect(job?.approvedExecutionSequence).toBeUndefined();
    expect((await s.t.run((ctx) => ctx.db.get(s.itemId)))?.completed).toBe(
      false,
    );
    await expect(
      s.t.mutation(api.mutations.forms.approve, {
        ...s.auth("owner"),
        formId: s.formId,
      }),
    ).rejects.toThrow("not submitted");
    expect(
      await s.t.run((ctx) => ctx.db.query("outgoingObligations").collect()),
    ).toHaveLength(0);
  });
  it("legacy readiness enters the assigned worker's descriptive inspection average even before submission", async () => {
    const s = await setup();
    await s.inspect({ readinessScore: 4 });
    const summary = await s.t.query(api.queries.performance.getWorkerSummary, {
      ...s.auth("owner"),
      companyId: s.companyId,
      workerUserId: s.users.worker,
    });
    expect(summary.averageInspectionScore).toBe(4);
  });
  it("inspection photos cannot satisfy independent required execution-photo guards", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.itemId, { photoRequired: true }));
    const intent = await s.t.mutation(api.attachmentUploads.begin, {
      sessionToken: "manager",
      target: { kind: "inspectionPhoto", jobId: s.jobId },
      mimeType: "image/png",
    });
    const photoId = await s.t.run(async (ctx) => {
      const id = await ctx.storage.store(
        new Blob(["Synthetic QA evidence"], { type: intent.contentType }),
      );
      await ctx.db.patch(id, { contentType: intent.contentType });
      return id;
    });
    await s.inspect({
      photoStorageIds: [photoId],
      photoUploadIntentIds: [intent.intentId],
    });
    await expect(s.submit()).rejects.toThrow("required task photo evidence");
    expect(
      (await s.t.run((ctx) => ctx.db.get(s.itemId)))?.photoStorageId,
    ).toBeUndefined();
  });
  it("inspection-purpose versioned definitions already exist but cannot become worker execution defaults", async () => {
    const s = await setup();
    const created = await s.t.mutation(
      api.mutations.checklistDefinitions.create,
      {
        sessionToken: "owner",
        content: {
          name: "Independent QA standard",
          purpose: "inspection",
          applicability: {
            jobTypes: ["standard"],
            propertyTypes: ["residential"],
          },
          sections: [
            {
              key: null,
              label: "Quality",
              tasks: [
                {
                  key: null,
                  label: "Bathroom visibly clean",
                  completionRequired: true,
                  photoRequired: false,
                  notesAllowed: true,
                },
              ],
            },
          ],
        },
      },
    );
    await expect(
      s.t.mutation(api.mutations.checklistDefinitions.setDefault, {
        sessionToken: "owner",
        jobType: "standard",
        propertyType: "residential",
        definitionId: created.definitionId,
      }),
    ).rejects.toThrow("execution checklist");
    const revision = await s.t.run((ctx) => ctx.db.get(created.revisionId));
    expect(revision?.purpose).toBe("inspection");
  });
  it("manager cycle closure prevents duplicates while explicit owner reopening retains the first assessment", async () => {
    const s = await setup();
    const first = await s.inspect();
    await expect(s.inspect()).rejects.toThrow("cycle is closed");
    await s.t.mutation(api.mutations.inspections.reopenInspection, {
      ...s.auth("owner"),
      jobId: s.jobId,
    });
    const second = await s.inspect({ readinessScore: 8 });
    expect(second).not.toBe(first);
    expect(
      (
        await s.t.query(api.queries.inspections.getSummary, {
          ...s.auth("owner"),
          jobId: s.jobId,
        })
      )?.count,
    ).toBe(2);
  });
  it.each(["worker", "foreign"])(
    "rejects %s as a formal manager inspector",
    async (name) => {
      const s = await setup();
      await expect(s.inspect(s.auth(name))).rejects.toThrow();
    },
  );
});

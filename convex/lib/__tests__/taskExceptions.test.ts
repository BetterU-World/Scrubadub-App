import { beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashToken } from "../tokens";
import { getJobTiming } from "../jobTiming";
import type { Id } from "../../_generated/dataModel";
// Real registered-handler tests with synthetic canonical jobs and verified staff sessions.
const modules = import.meta.glob("../../**/*.ts");
beforeEach(() => {
  process.env.TOKEN_PEPPER = "test-token-pepper";
});

describe("SEV2-09 client compatibility and retained visit history", () => {
  it("keeps ended incomplete services current and private, never client-completed", async () => {
    const s = await setup();
    const clientUserId = await s.t.run(async (ctx) => {
      const now = Date.now();
      const id = await ctx.db.insert("clientUsers", {
        displayName: "Client",
        email: "",
        passwordHash: "unused",
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("authSessions", {
        principalType: "client",
        clientUserId: id,
        tokenHash: hashToken("client"),
        version: 1,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: now + 3600000,
        idleExpiresAt: now + 3600000,
      });
      const relationship = await ctx.db.insert("clientRelationships", {
        companyId: s.companyId,
        clientUserId: id,
        displayName: "Client",
        clientType: "residential",
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.patch(s.propertyId, { clientRelationshipId: relationship });
      await ctx.db.patch(s.jobId, {
        clientRelationshipId: relationship,
        scheduledDate: "2020-01-01",
      });
      return id;
    });
    await report(s);
    await handoff(s);
    const view = await s.t.query(api.queries.clientPortal.getClientServices, {
      clientUserId,
      sessionToken: "client",
    });
    expect(view.current).toHaveLength(1);
    expect(view.current[0].status).toBe("in_progress");
    expect(view.upcoming).toHaveLength(0);
    expect(view.recent).toHaveLength(0);
    expect(JSON.stringify(view)).not.toContain("Bedroom locked");
    expect(JSON.stringify(view)).not.toContain("exception_review");
  });

  it("retains earlier submission and rework history when a later visit ends incomplete", async () => {
    const s = await setup();
    const firstPause = {
      pausedAt: Date.now() - 50000,
      resumedAt: Date.now() - 30000,
      durationMs: 20000,
      reason: "break" as const,
      pausedByUserId: s.users.A,
    };
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { pauseHistory: [firstPause] }),
    );
    for (const itemId of s.items)
      await s.edit(itemId, {
        completed: true,
        expectedRevision: 0,
        operationId: "first-done-" + itemId,
      });
    await s.t.mutation(api.mutations.forms.submit, {
      ...s.auth(),
      formId: s.formId,
      performedWorkerIds: [s.users.A],
    });
    const submitted = await s.t.run((ctx) => ctx.db.get(s.jobId));
    await s.t.mutation(api.mutations.forms.requestRework, {
      ...s.auth("owner"),
      formId: s.formId,
      notes: "Bedroom requires another pass",
    });
    await s.t.mutation(api.mutations.jobs.startJob, {
      ...s.auth(),
      jobId: s.jobId,
    });
    await s.edit(s.items[0], {
      completed: false,
      expectedRevision: 1,
      operationId: "reopen-own-task",
    });
    await report(s);
    await handoff(s);
    const ended = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(ended?.executionHistory).toEqual(submitted?.executionHistory);
    expect(ended?.reworkCount).toBe(1);
    expect(ended?.completedAt).toBeUndefined();
    expect(ended?.pauseHistory).toEqual([firstPause]);
    expect(getJobTiming(ended!).totalPausedMs).toBe(0);
    const events = await s.t.run((ctx) =>
      ctx.db.query("taskExceptionEvents").collect(),
    );
    expect(
      events.find((e) => e.action === "handoff")?.interval?.previousCompletedAt,
    ).toBe(submitted?.completedAt);
    expect(events.find((e) => e.action === "handoff")?.interval?.pausedMs).toBe(
      0,
    );
    expect((await current(s, "owner")).reports[0].active).toBe(true);
  });

  it("preserves measured work and excludes the review gap when reopening", async () => {
    const s = await setup();
    const base = Date.now() - 600000;
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { startedAt: base, pauseHistory: [] }),
    );
    await report(s);
    await handoff(s);
    const ended = (await s.t.run((ctx) => ctx.db.get(s.jobId)))!;
    const measured = getJobTiming(ended, ended.timerStoppedAt! + 100000);
    expect(measured.elapsedMs).toBe(ended.timerStoppedAt! - base);
    vi.useFakeTimers({ now: ended.timerStoppedAt! + 10000 });
    try {
      await review(s, "reopen");
      const reopened = (await s.t.run((ctx) => ctx.db.get(s.jobId)))!;
      const gap = reopened.pauseHistory!.at(-1)!;
      expect(gap.pausedAt).toBe(ended.timerStoppedAt);
      expect(gap.resumedAt).toBeUndefined();
      expect(getJobTiming(reopened, Date.now()).activeMs).toBe(
        measured.activeMs,
      );
      await s.t.mutation(api.mutations.jobs.resumeJob, {
        ...s.auth(),
        jobId: s.jobId,
      });
      const resumed = (await s.t.run((ctx) => ctx.db.get(s.jobId)))!;
      expect(resumed.pauseHistory!.at(-1)!.durationMs).toBe(10000);
      expect(getJobTiming(resumed, Date.now() + 5000).activeMs).toBe(
        measured.activeMs + 5000,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const companyId = await ctx.db.insert("companies", {
      name: "Synthetic collaboration",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const foreignCompany = await ctx.db.insert("companies", {
      name: "Foreign",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const users = {} as Record<string, Id<"users">>;
    for (const name of ["A", "B", "owner", "manager", "outsider", "foreign"]) {
      const id = await ctx.db.insert("users", {
        name,
        email: "",
        companyId: name === "foreign" ? foreignCompany : companyId,
        role:
          name === "owner"
            ? "owner"
            : name === "manager"
              ? "manager"
              : "cleaner",
        status: "active",
        passwordHash: "unused",
        canSeeAllJobs: name === "manager",
      });
      users[name] = id;
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId: id,
        tokenHash: hashToken(name),
        version: 1,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        expiresAt: Date.now() + 3600000,
        idleExpiresAt: Date.now() + 3600000,
      });
    }
    const propertyId = await ctx.db.insert("properties", {
      companyId,
      name: "Synthetic locked room",
      type: "residential",
      address: "Synthetic",
      amenities: [],
      active: true,
    });
    const jobId = await ctx.db.insert("jobs", {
      propertyId,
      companyId,
      cleanerIds: [users.A, users.B],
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
      cleanerId: users.A,
      status: "in_progress",
    });
    const items: Id<"formItems">[] = [];
    for (const label of ["Kitchen", "Bathroom"])
      items.push(
        await ctx.db.insert("formItems", {
          formId,
          section: label,
          itemName: label,
          completed: false,
          isRedFlag: false,
          order: items.length,
          completionRequired: true,
          notesAllowed: true,
        }),
      );
    return { companyId, propertyId, users, jobId, formId, items };
  });
  const auth = (name = "A") => ({
    sessionToken: name,
    userId: ids.users[name],
  });
  const edit = (
    itemId: Id<"formItems">,
    change: Record<string, any>,
    name = "A",
  ) =>
    t.mutation(api.mutations.forms.updateItem, {
      ...auth(name),
      itemId,
      ...change,
    });
  const item = (n = 0) => t.run((ctx) => ctx.db.get(ids.items[n]));
  return { t, ...ids, auth, edit, item };
}
const report = async (
  s: Awaited<ReturnType<typeof setup>>,
  name = "A",
  item = 0,
) =>
  s.t.mutation(api.taskExceptions.report, {
    sessionToken: name,
    itemId: s.items[item],
    reason: "no_access",
    note: "Bedroom locked",
    operationId: "report-" + name + "-" + item,
  });
const current = async (s: Awaited<ReturnType<typeof setup>>, name = "A") =>
  s.t.query(api.taskExceptions.get, { sessionToken: name, jobId: s.jobId });
const handoff = async (s: Awaited<ReturnType<typeof setup>>, extra = {}) =>
  s.t.mutation(api.taskExceptions.handoff, {
    sessionToken: "A",
    jobId: s.jobId,
    expectedState: (await current(s)).token,
    reason: "Visit ended; bedroom remains inaccessible",
    operationId: "handoff-operation",
    ...extra,
  });
const change = async (
  s: Awaited<ReturnType<typeof setup>>,
  id: Id<"taskExceptions">,
  action:
    | "amend"
    | "withdraw"
    | "acknowledge"
    | "followup"
    | "resolve"
    | "complete",
  extra = {},
) =>
  s.t.mutation(api.taskExceptions.change, {
    sessionToken: "A",
    exceptionId: id,
    expectedRevision: 1,
    action,
    details: "Access restored and work checked",
    operationId: "change-" + action,
    ...extra,
  });
const review = async (
  s: Awaited<ReturnType<typeof setup>>,
  action: "acknowledge" | "followup" | "reopen",
  extra = {},
) =>
  s.t.mutation(api.taskExceptions.review, {
    sessionToken: "owner",
    jobId: s.jobId,
    expectedState: (await current(s, "owner")).token,
    action,
    reason: "Follow up after authorized access",
    operationId: "review-" + action,
    ...extra,
  });
describe("SEV2-11 integrated remediation and independent quality review", () => {
  it("preserves two workers through handoff, actual remediation, failed inspection, rework and approval", async () => {
    const s = await setup();
    const standard = await s.t.mutation(api.mutations.checklistDefinitions.create, {
      sessionToken: "owner",
      content: {
        name: "Synthetic final walkthrough", purpose: "inspection",
        applicability: { jobTypes: ["standard"], propertyTypes: ["residential"] },
        sections: [{ key: null, label: "Quality", tasks: [{ key: null,
          label: "Room accessible and clean", completionRequired: true,
          photoRequired: false, notesAllowed: true }] }],
      },
    });
    await s.t.mutation(api.qualityInspections.setBinding, {
      sessionToken: "owner", jobType: "standard", propertyType: "residential",
      definitionId: standard.definitionId,
    });
    const revision = (await s.t.run(ctx => ctx.db.get(standard.revisionId)))!;
    const begin = () => s.t.mutation(api.qualityInspections.begin, {
      sessionToken: "manager", jobId: s.jobId,
    });
    await expect(begin()).rejects.toThrow("ineligible");
    const exceptionId = await report(s);
    await s.edit(s.items[1], { completed: true, expectedRevision: 0,
      operationId: "integrated-peer-task" }, "B");
    await handoff(s);
    await expect(begin()).rejects.toThrow("ineligible");
    await expect(s.t.mutation(api.mutations.forms.approve, {
      ...s.auth("owner"), formId: s.formId,
    })).rejects.toThrow();
    await review(s, "acknowledge");
    await review(s, "reopen");
    await s.t.mutation(api.mutations.jobs.resumeJob, { ...s.auth(), jobId: s.jobId });
    await change(s, exceptionId, "complete", { expectedCompletionRevision: 0 });
    expect((await s.item(1))?.completionConfirmation?.confirmedById).toBe(s.users.B);
    await s.t.mutation(api.mutations.forms.submit, {
      ...s.auth(), formId: s.formId, performedWorkerIds: [s.users.A, s.users.B],
    });
    const first = await begin();
    const assess = async (id: Id<"managerInspections">, outcome: "pass" | "fail") => {
      await s.t.mutation(api.qualityInspections.saveCriterion, {
        sessionToken: "manager", inspectionId: id, expectedVersion: 0,
        operationId: crypto.randomUUID(), criterionKey: revision.sections[0].tasks[0].key,
        outcome, note: outcome === "fail" ? "Residue requires another pass" : "",
        photos: [],
      });
      await s.t.mutation(api.qualityInspections.finalize, {
        sessionToken: "manager", inspectionId: id, expectedVersion: 1,
        operationId: crypto.randomUUID(),
      });
    };
    await assess(first, "fail");
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.status).toBe("submitted");
    await s.t.mutation(api.mutations.forms.requestRework, {
      ...s.auth("owner"), formId: s.formId, notes: "Remediate the quality finding",
    });
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.auth(), jobId: s.jobId });
    await expect(begin()).rejects.toThrow("ineligible");
    const priorCompletion = (await s.item())!.completionRevision ?? 0;
    await s.edit(s.items[0], { completed: false, expectedRevision: priorCompletion,
      operationId: "integrated-rework-reopen" });
    await s.edit(s.items[0], { completed: true, expectedRevision: priorCompletion + 1,
      operationId: "integrated-rework-complete" });
    await s.t.mutation(api.mutations.forms.submit, {
      ...s.auth(), formId: s.formId, performedWorkerIds: [s.users.A],
    });
    await s.t.mutation(api.mutations.inspections.reopenInspection, {
      ...s.auth("owner"), jobId: s.jobId,
    });
    const second = await begin();
    expect(second).not.toBe(first);
    await assess(second, "pass");
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.status).toBe("submitted");
    await s.t.mutation(api.mutations.forms.approve, {
      ...s.auth("owner"), formId: s.formId,
    });
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.status).toBe("approved");
    expect((await s.t.run(ctx => ctx.db.get(first)))?.formal?.outcome).toBe("failed");
    expect((await s.t.run(ctx => ctx.db.get(second)))?.formal?.outcome).toBe("passed");
    expect((await current(s, "owner")).reports[0].reporterId).toBe(s.users.A);
    expect(await s.t.run(ctx => ctx.db.query("outgoingObligations").collect())).toEqual([]);
  });
});

describe("SEV2-09 exceptions and non-completion handoff", () => {
  it("rejects task reports from a duplicate non-canonical form", async () => {
    const s = await setup();
    const itemId = await s.t.run(async (ctx) => {
      const formId = await ctx.db.insert("forms", {
        companyId: s.companyId,
        jobId: s.jobId,
        cleanerId: s.users.B,
        status: "in_progress",
      });
      return ctx.db.insert("formItems", {
        formId,
        section: "Duplicate",
        itemName: "Not the canonical task",
        completed: false,
        isRedFlag: false,
        order: 0,
      });
    });
    await expect(
      s.t.mutation(api.taskExceptions.report, {
        sessionToken: "A",
        itemId,
        reason: "no_access",
        note: "Wrong canonical form",
        operationId: "noncanonical-report",
      }),
    ).rejects.toThrow("access");
    await expect(
      s.t.mutation(api.attachmentUploads.begin, {
        sessionToken: "A",
        target: { kind: "taskExceptionPhoto", itemId },
        mimeType: "image/png",
      }),
    ).rejects.toThrow("Access denied");
    expect((await current(s)).reports).toHaveLength(0);
  });
  it("denies delegated reviewers without current job visibility", async () => {
    const s = await setup();
    await report(s);
    await handoff(s);
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, {
        canSeeAllJobs: false,
        canApproveForms: true,
        canRequestRework: true,
      }),
    );
    await expect(current(s, "manager")).rejects.toThrow("access");
    await expect(
      review(s, "acknowledge", { sessionToken: "manager" }),
    ).rejects.toThrow("access");
  });
  it("reports without completion or evidence credit; retries return one protected report", async () => {
    const s = await setup();
    const id = await report(s);
    expect(await report(s)).toBe(id);
    expect(await s.item()).toMatchObject({ completed: false });
    expect((await current(s)).reports).toHaveLength(1);
    await expect(
      s.edit(s.items[0], {
        completed: true,
        expectedRevision: 0,
        operationId: "normal-complete",
      }),
    ).rejects.toThrow("resolveFirst");
    await expect(
      s.t.mutation(api.mutations.forms.submit, {
        ...s.auth(),
        formId: s.formId,
      }),
    ).rejects.toThrow("resolveFirst");
  });
  it("rejects unclear Other and oversized details", async () => {
    const s = await setup();
    for (const note of [" ", "x".repeat(1001)])
      await expect(
        s.t.mutation(api.taskExceptions.report, {
          sessionToken: "A",
          itemId: s.items[0],
          reason: "other",
          note,
          operationId: "invalid-report",
        }),
      ).rejects.toThrow("details");
  });
  it("allows own amendment with retained history and rejects stale or peer edits", async () => {
    const s = await setup();
    const id = await report(s);
    await expect(
      change(s, id, "amend", { sessionToken: "B", note: "erase peer report" }),
    ).rejects.toThrow("ownership");
    await change(s, id, "amend", { note: "Key unavailable; owner contacted" });
    await expect(
      change(s, id, "amend", { operationId: "stale-amendment" }),
    ).rejects.toThrow("conflict");
    const history = await s.t.query(api.taskExceptions.history, {
      sessionToken: "owner",
      jobId: s.jobId,
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(history.page).toHaveLength(2);
    expect(history.page[0].before).toContain("Bedroom locked");
    expect(history.page[0].after).toContain("Key unavailable");
  });
  it("permits reasoned reviewer correction without granting a viewing manager review permission", async () => {
    const s = await setup();
    const id = await report(s);
    await expect(
      change(s, id, "acknowledge", { sessionToken: "manager" }),
    ).rejects.toThrow("reviewer");
    await change(s, id, "amend", {
      sessionToken: "owner",
      note: "Verified inaccessible room",
    });
    expect((await current(s)).reports[0]).toMatchObject({
      reporterId: s.users.A,
      reporterName: "A",
      note: "Verified inaccessible room",
      revision: 2,
    });
  });
  it("worker withdrawal and reviewer resolution do not complete work", async () => {
    for (const action of ["withdraw", "resolve"] as const) {
      const s = await setup();
      const id = await report(s);
      await change(s, id, action, {
        sessionToken: action === "resolve" ? "owner" : "A",
      });
      expect(await s.item()).toMatchObject({ completed: false });
      expect((await current(s)).reports[0].active).toBe(false);
    }
  });
  it("different workers preserve independent task contributions", async () => {
    const s = await setup();
    await report(s);
    await s.edit(
      s.items[1],
      { completed: true, expectedRevision: 0, operationId: "B-completion" },
      "B",
    );
    expect((await current(s, "B")).reports[0].reporterId).toBe(s.users.A);
    expect((await s.item(1))?.completionConfirmation?.confirmedById).toBe(
      s.users.B,
    );
  });
  it("explicit actual-work resolution records the completing worker and preserves original reporter", async () => {
    const s = await setup();
    const id = await report(s);
    await change(s, id, "complete", {
      sessionToken: "B",
      expectedCompletionRevision: 0,
    });
    expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
      s.users.B,
    );
    expect((await current(s)).reports[0]).toMatchObject({
      reporterId: s.users.A,
      state: "resolved",
      active: false,
    });
  });
  it("completion resolution enforces real execution photos atomically", async () => {
    const s = await setup();
    const id = await report(s);
    await s.t.run((ctx) => ctx.db.patch(s.items[0], { photoRequired: true }));
    await expect(
      change(s, id, "complete", { expectedCompletionRevision: 0 }),
    ).rejects.toThrow("photo");
    expect((await current(s)).reports[0]).toMatchObject({
      revision: 1,
      active: true,
    });
    expect((await s.item())?.completed).toBe(false);
  });
  it("Fast Mode excludes active exceptions while completing unaffected tasks in the same section", async () => {
    const s = await setup();
    await report(s);
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.items[1], { section: "Kitchen" });
      await ctx.db.insert("workerProfiles", {
        companyId: s.companyId,
        userId: s.users.A,
        workerType: "contractor_1099",
        workerStatus: "active",
        primaryRole: "cleaner",
        eligibleRoles: ["cleaner"],
        onboardingStatus: "complete",
        jobEligibilityStatus: "eligible",
        fastModeEligible: true,
        createdAt: 1,
        updatedAt: 1,
      });
    });
    expect(
      await s.t.mutation(api.mutations.forms.confirmSection, {
        ...s.auth(),
        formId: s.formId,
        section: "Kitchen",
        operationId: "fast-mode-confirm",
      }),
    ).toMatchObject({ completedCount: 1, excludedCount: 1 });
    expect((await s.item())?.completed).toBe(false);
    expect((await s.item(1))?.completed).toBe(true);
  });
  it("handoff stops canonical timing without completedAt, successful notifications or financial evidence", async () => {
    const s = await setup();
    await report(s);
    const before = await s.item();
    await handoff(s);
    expect(await s.item()).toEqual(before);
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job).toMatchObject({
      status: "exception_review",
      exceptionDisposition: "pending",
    });
    expect(job?.timerStoppedAt).toBe(job?.visitEndedAt);
    for (const key of [
      "completedAt",
      "approvedAt",
      "executionHistory",
      "submittedExecutionSequence",
      "approvedExecutionSequence",
    ] as const)
      expect(job?.[key]).toBeUndefined();
    const rows = await s.t.run(async (ctx) => ({
      notifications: await ctx.db.query("notifications").collect(),
      obligations: await ctx.db
        .query("workerCompensationObligations")
        .collect(),
      outgoingObligations: await ctx.db.query("outgoingObligations").collect(),
      settlements: await ctx.db.query("outgoingSettlements").collect(),
      financialEvents: await ctx.db.query("outgoingEvents").collect(),
    }));
    expect(rows.notifications).toHaveLength(1);
    expect(rows.notifications[0].type).not.toBe("job_submitted");
    expect(rows.obligations).toHaveLength(0);
    expect(rows.outgoingObligations).toHaveLength(0);
    expect(rows.settlements).toHaveLength(0);
    expect(rows.financialEvents).toHaveLength(0);
  });
  it("duplicate handoff has one event and notification", async () => {
    const s = await setup();
    await report(s);
    const args = {
      sessionToken: "A",
      jobId: s.jobId,
      expectedState: (await current(s)).token,
      reason: "Required room inaccessible",
      operationId: "retry-handoff",
    };
    await s.t.mutation(api.taskExceptions.handoff, args);
    await s.t.mutation(api.taskExceptions.handoff, args);
    const events = await s.t.query(api.taskExceptions.history, {
      sessionToken: "owner",
      jobId: s.jobId,
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(events.page.filter((e) => e.action === "handoff")).toHaveLength(1);
    expect(
      await s.t.run((ctx) => ctx.db.query("notifications").collect()),
    ).toHaveLength(1);
  });
  it("stale checklist and exception state reject handoff", async () => {
    const s = await setup();
    await report(s);
    const expectedState = (await current(s)).token;
    await s.edit(s.items[1], {
      completed: true,
      expectedRevision: 0,
      operationId: "changed-checklist",
    });
    await expect(handoff(s, { expectedState })).rejects.toThrow("conflict");
  });
  it("requires an active relevant exception", async () => {
    const s = await setup();
    await expect(handoff(s)).rejects.toThrow("support");
  });
  it("submission and handoff cannot produce contradictory terminal states", async () => {
    const s = await setup();
    await report(s);
    const results = await Promise.allSettled([
      handoff(s),
      s.t.mutation(api.mutations.jobs.completeJob, {
        ...s.auth(),
        jobId: s.jobId,
        performedWorkerIds: [s.users.A],
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job?.status).toBe("exception_review");
    expect(job?.completedAt).toBeUndefined();
  });
  it("acknowledgment retains unresolved work and cannot approve it", async () => {
    const s = await setup();
    await report(s);
    await handoff(s);
    await review(s, "acknowledge");
    expect((await current(s, "owner")).disposition).toBe("acknowledged");
    expect((await s.item())?.completed).toBe(false);
    await expect(
      s.t.mutation(api.mutations.forms.approve, {
        ...s.auth("owner"),
        formId: s.formId,
      }),
    ).rejects.toThrow("not submitted");
    await expect(
      review(s, "followup", { sessionToken: "manager" }),
    ).rejects.toThrow("reviewer");
  });
  it("reopening explicitly excludes the review gap and retains the first interval and history", async () => {
    const s = await setup();
    await report(s);
    const original = await s.t.run((ctx) => ctx.db.get(s.jobId));
    await handoff(s);
    const ended = await s.t.run((ctx) => ctx.db.get(s.jobId));
    await review(s, "reopen");
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job?.status).toBe("in_progress");
    expect(job?.startedAt).toBe(original?.startedAt);
    expect(job?.timerStoppedAt).toBeUndefined();
    expect(job?.visitEndedAt).toBe(ended?.visitEndedAt);
    expect(job?.pauseHistory?.at(-1)).toMatchObject({
      pausedAt: ended?.visitEndedAt,
      reason: "other",
    });
    expect((await current(s)).reports[0].active).toBe(true);
  });
  it("remediation can complete real work then use ordinary submission and approval", async () => {
    const s = await setup();
    const id = await report(s);
    await handoff(s);
    await review(s, "reopen");
    await expect(
      change(s, id, "complete", { expectedCompletionRevision: 0 }),
    ).rejects.toThrow("resume");
    await s.t.mutation(api.mutations.jobs.resumeJob, {
      ...s.auth(),
      jobId: s.jobId,
    });
    await change(s, id, "complete", { expectedCompletionRevision: 0 });
    await s.edit(s.items[1], {
      completed: true,
      expectedRevision: 0,
      operationId: "finish-other-task",
    });
    await s.t.mutation(api.mutations.forms.submit, {
      ...s.auth(),
      formId: s.formId,
      performedWorkerIds: [s.users.A],
    });
    await s.t.mutation(api.mutations.forms.approve, {
      ...s.auth("owner"),
      formId: s.formId,
    });
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "approved",
    );
    expect((await current(s, "owner")).reports[0].reporterId).toBe(s.users.A);
  });
  it.each(["outsider", "foreign"])(
    "rejects %s task reports and reads",
    async (name) => {
      const s = await setup();
      await expect(report(s, name)).rejects.toThrow();
      await expect(current(s, name)).rejects.toThrow();
    },
  );
  it("removed worker cannot amend or hand off; original report remains", async () => {
    const s = await setup();
    const id = await report(s);
    await s.t.run((ctx) => ctx.db.patch(s.jobId, { cleanerIds: [s.users.B] }));
    await expect(change(s, id, "amend")).rejects.toThrow();
    await expect(handoff(s)).rejects.toThrow();
    expect((await current(s, "B")).reports[0].reporterId).toBe(s.users.A);
  });
  it("revoked session cannot report", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const sessions = await ctx.db.query("authSessions").collect();
      for (const session of sessions)
        if (session.userId === s.users.A) await ctx.db.delete(session._id);
    });
    await expect(report(s)).rejects.toThrow();
  });
  it("closed jobs reject new reports", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.jobId, { status: "approved" }));
    await expect(report(s)).rejects.toThrow();
  });
  it("records an active pause only once at handoff and excludes the review gap on reopening", async () => {
    const s = await setup();
    await report(s);
    await s.t.mutation(api.mutations.jobs.pauseJob, {
      ...s.auth(),
      jobId: s.jobId,
      reason: "waiting_for_access",
    });
    await handoff(s);
    const ended = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(ended?.currentPauseStartedAt).toBeUndefined();
    expect(ended?.pauseHistory?.[0].resumedAt).toBe(ended?.timerStoppedAt);
    await review(s, "reopen");
    const reopened = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(reopened?.pauseHistory).toHaveLength(2);
    expect(reopened?.pauseHistory?.[0]).toEqual(ended?.pauseHistory?.[0]);
  });
  it("delegated reviewer needs both review and rework permissions to reopen", async () => {
    const s = await setup();
    await report(s);
    await handoff(s);
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canApproveForms: true }),
    );
    await review(s, "acknowledge", { sessionToken: "manager" });
    await expect(
      review(s, "reopen", { sessionToken: "manager" }),
    ).rejects.toThrow("reviewer");
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canRequestRework: true }),
    );
    await review(s, "reopen", { sessionToken: "manager" });
    expect((await current(s)).status).toBe("in_progress");
  });
  it("team member can report, while only the active lead may hand off team-only work", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const teamId = await ctx.db.insert("teams", {
        companyId: s.companyId,
        name: "Team",
        active: true,
        createdBy: s.users.owner,
        createdAt: 1,
        updatedAt: 1,
      });
      for (const name of ["A", "B"])
        await ctx.db.insert("teamMembers", {
          companyId: s.companyId,
          teamId,
          userId: s.users[name],
          role: name === "A" ? "lead" : "member",
          active: true,
          addedAt: 1,
        });
      await ctx.db.patch(s.jobId, { cleanerIds: [], assignedTeamId: teamId });
    });
    await report(s, "B");
    await expect(handoff(s, { sessionToken: "B" })).rejects.toThrow(
      "authority",
    );
    await handoff(s);
    expect((await current(s, "owner")).status).toBe("exception_review");
  });
  it("handoff is not completed analytics or compensation-eligible evidence", async () => {
    const s = await setup();
    await report(s);
    await handoff(s);
    const stats = await s.t.query(api.queries.dashboard.getStats, {
      ...s.auth("owner"),
      companyId: s.companyId,
    });
    expect(stats.awaitingApprovalCount).toBe(0);
    expect(stats.exceptionReviewCount).toBe(1);
    const analytics = await s.t.query(
      api.queries.analytics.getOperationalSummary,
      { ...s.auth("owner"), companyId: s.companyId },
    );
    expect(analytics.completedToday).toBe(0);
    expect(analytics.completed30).toBe(0);
    await expect(
      s.t.mutation(api.workerCompensation.reviewCompensation, {
        ...s.auth("owner"),
        jobId: s.jobId,
        workerId: s.users.A,
        amountCents: 1000,
        reason: "Not approved completion",
      }),
    ).rejects.toThrow();
  });
  it("supporting photo upload remains distinct and wrong-target media is rejected", async () => {
    const s = await setup();
    const upload = async (kind: "taskExceptionPhoto" | "formItemPhoto") => {
      const intent = await s.t.mutation(api.attachmentUploads.begin, {
        sessionToken: "A",
        target: { kind, itemId: s.items[0] },
        mimeType: "image/png",
      });
      const photoStorageId = await s.t.run(async (ctx) => {
        const id = await ctx.storage.store(
          new Blob(["Synthetic exception photo"], { type: intent.contentType }),
        );
        await ctx.db.patch(id, { contentType: intent.contentType });
        return id;
      });
      return { photoStorageId, uploadIntentId: intent.intentId };
    };
    const args = {
      sessionToken: "A",
      itemId: s.items[0],
      reason: "no_access" as const,
      note: "Locked room",
      operationId: "photo-report",
    };
    await expect(
      s.t.mutation(api.taskExceptions.report, {
        ...args,
        ...(await upload("formItemPhoto")),
      }),
    ).rejects.toThrow("unavailable");
    const id = await s.t.mutation(api.taskExceptions.report, {
      ...args,
      ...(await upload("taskExceptionPhoto")),
    });
    const evidence = await s.t.query(api.taskExceptions.evidence, {
      sessionToken: "owner",
      exceptionId: id,
    });
    expect(evidence).toHaveLength(1);
    expect(evidence[0].uploaderId).toBe(s.users.A);
    expect((await s.item())?.photoStorageId).toBeUndefined();
    expect((await s.item())?.completed).toBe(false);
  });
  it("secrets are not copied into retained request fingerprints", async () => {
    const s = await setup();
    await report(s);
    const events = await s.t.run((ctx) =>
      ctx.db.query("taskExceptionEvents").collect(),
    );
    expect(JSON.parse(events[0].fingerprint)).not.toHaveProperty(
      "sessionToken",
    );
  });
  it("concurrent report and completion cannot leave completed work with a new active exception", async () => {
    const s = await setup();
    const results = await Promise.allSettled([
      report(s),
      s.edit(
        s.items[0],
        {
          completed: true,
          expectedRevision: 0,
          operationId: "racing-completion",
        },
        "B",
      ),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const data = await current(s);
    expect(
      Boolean((await s.item())?.completed) &&
        data.reports.some((r) => r.active),
    ).toBe(false);
  });
  it("restricted subscriptions permit only previously admitted work through handoff and reopening", async () => {
    const now = Date.now();
    vi.useFakeTimers({ now });
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    try {
      const s = await setup();
      await s.t.run((ctx) =>
        ctx.db.patch(s.companyId, { subscriptionIdentityState: "verified" }),
      );
      await s.t.run((ctx) =>
        ctx.db.patch(s.jobId, { status: "confirmed", startedAt: undefined }),
      );
      await s.t.mutation(api.mutations.jobs.startJob, {
        ...s.auth(),
        jobId: s.jobId,
      });
      await report(s);
      await s.t.run((ctx) =>
        ctx.db.patch(s.companyId, {
          subscriptionStatus: "unpaid",
          subscriptionIdentityState: "verified",
          subscriptionRestrictionAt: now + 1000,
        }),
      );
      vi.setSystemTime(now + 2000);
      await handoff(s);
      await review(s, "reopen");
      await s.t.mutation(api.mutations.jobs.resumeJob, {
        ...s.auth(),
        jobId: s.jobId,
      });
      await s.t.run((ctx) =>
        ctx.db.patch(s.jobId, { subscriptionExecutionAdmission: undefined }),
      );
      await expect(
        handoff(s, { operationId: "unadmitted-handoff" }),
      ).rejects.toThrow("verification");
      expect((await current(s)).canReport).toBe(false);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
import type { Id } from "../../_generated/dataModel";
// Baseline scenarios preserved and strengthened after founder approval; original assertions are retained in delivery evidence.
const modules = import.meta.glob("../../**/*.ts");
beforeEach(() => {
  process.env.TOKEN_PEPPER = "test-token-pepper";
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
    const jobId = await ctx.db.insert("jobs", {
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
    return { companyId, users, jobId, formId, items };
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
async function upload(
  s: Awaited<ReturnType<typeof setup>>,
  name: string,
  correction = false,
) {
  const intent = await s.t.mutation(api.attachmentUploads.begin, {
    sessionToken: name,
    target: {
      kind: correction ? "formItemCorrectionPhoto" : "formItemPhoto",
      itemId: s.items[0],
    },
    mimeType: "image/png",
  });
  const photoStorageId = await s.t.run(async (ctx) => {
    const id = await ctx.storage.store(
      new Blob(["Synthetic photo " + name], { type: intent.contentType }),
    );
    await ctx.db.patch(id, { contentType: intent.contentType });
    return id;
  });
  return { photoStorageId, uploadIntentId: intent.intentId };
}
describe("SEV2-08 contribution protection", () => {
  it("shares one canonical form and preserves different-task writes", async () => {
    const s = await setup();
    const forms = await Promise.all(
      ["A", "B"].map((name) =>
        s.t.mutation(api.mutations.forms.createFromTemplate, {
          sessionToken: name,
          cleanerId: s.users[name],
          companyId: s.companyId,
          jobId: s.jobId,
        } as any),
      ),
    );
    expect(forms).toEqual([s.formId, s.formId]);
    await Promise.all([
      s.edit(s.items[0], { completed: true }, "A"),
      s.edit(s.items[1], { completed: true }, "B"),
    ]);
    expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
      s.users.A,
    );
    expect((await s.item(1))?.completionConfirmation?.confirmedById).toBe(
      s.users.B,
    );
    expect(
      await s.t.run((ctx) => ctx.db.query("forms").collect()),
    ).toHaveLength(1);
  });
  it("blocks peer uncompletion and retains original attribution", async () => {
    const s = await setup();
    await s.edit(s.items[0], { completed: true });
    await expect(
      s.edit(s.items[0], { completed: false, expectedRevision: 1 }, "B"),
    ).rejects.toThrow("ownership");
    expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
      s.users.A,
    );
    expect((await s.item())?.completed).toBe(true);
  });
  it("never reattributes duplicate completion and rejects peer note replacement", async () => {
    const s = await setup();
    await s.edit(s.items[0], { completed: true, note: "A original note" });
    await s.edit(s.items[0], { completed: true }, "B");
    expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
      s.users.A,
    );
    await expect(
      s.edit(s.items[0], { note: "B replaces note" }, "B"),
    ).rejects.toThrow("ownership");
    await s.edit(s.items[0], {
      note: "A current note",
      expectedContributionRevision: 0,
    });
    await expect(
      s.edit(s.items[0], {
        note: "A stale draft",
        expectedContributionRevision: 0,
      }),
    ).rejects.toThrow("conflict");
    expect((await s.item())?.note).toBe("A current note");
  });
  it("blocks peer evidence replacement but allows independently attributed additional photos", async () => {
    const s = await setup(),
      a = await upload(s, "A");
    await s.edit(s.items[0], a, "A");
    const b = await upload(s, "B");
    await expect(s.edit(s.items[0], b, "B")).rejects.toThrow("ownership");
    await s.t.mutation(api.collaborativeExecution.add, {
      sessionToken: "B",
      itemId: s.items[0],
      kind: "photo",
      operationId: crypto.randomUUID(),
      ...b,
    });
    expect((await s.item())?.photoStorageId).toBe(a.photoStorageId);
    const current = await s.t.query(api.collaborativeExecution.list, {
      sessionToken: "B",
      itemId: s.items[0],
    });
    expect(current.entries).toHaveLength(2);
    expect(current.entries.map((c) => c.authorName)).toEqual(["A", "B"]);
    expect(
      await s.t.run((ctx) => ctx.db.system.get("_storage", a.photoStorageId)),
    ).not.toBeNull();
  });
  it("preserves a photo across a disjoint status change and blocks submission without required evidence", async () => {
    const s = await setup();
    const a = await upload(s, "A");
    await s.edit(s.items[0], a);
    await s.edit(s.items[0], { completed: true }, "B");
    expect((await s.item())?.photoStorageId).toBe(a.photoStorageId);
    await s.edit(s.items[1], { completed: true }, "B");
    await s.t.run((ctx) => ctx.db.patch(s.items[1], { photoRequired: true }));
    await expect(
      s.t.mutation(api.mutations.forms.submit, {
        ...s.auth(),
        formId: s.formId,
        performedWorkerIds: [s.users.A, s.users.B],
      }),
    ).rejects.toThrow("required task photo");
  });
  it("keeps canonical submission idempotent, performed-worker confirmation explicit and edits frozen", async () => {
    const s = await setup();
    await s.edit(s.items[0], { completed: true });
    await s.edit(s.items[1], { completed: true }, "B");
    const submit = (name: string) =>
      s.t.mutation(api.mutations.forms.submit, {
        ...s.auth(name),
        formId: s.formId,
        performedWorkerIds: [s.users.A, s.users.B],
      });
    await Promise.all([submit("A"), submit("B")]);
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job?.executionHistory).toHaveLength(1);
    expect(job?.executionHistory?.[0].workers.map((w) => w.userId)).toEqual([
      s.users.A,
      s.users.B,
    ]);
    await expect(s.edit(s.items[0], { note: "late" }, "B")).rejects.toThrow(
      "submitted",
    );
    expect(
      await s.t.run((ctx) => ctx.db.query("outgoingObligations").collect()),
    ).toEqual([]);
  });
  it("rechecks current assignment and sessions; viewer privileges do not grant arbitrary execution", async () => {
    const s = await setup();
    for (const name of ["outsider", "foreign", "manager", "owner"])
      await expect(
        s.edit(s.items[0], { completed: true }, name),
      ).rejects.toThrow();
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth("owner"),
      jobId: s.jobId,
      cleanerIds: [s.users.B],
    });
    await expect(s.edit(s.items[0], { completed: true }, "A")).rejects.toThrow(
      "Not assigned",
    );
    await s.edit(s.items[0], { completed: true }, "B");
    const session = await s.t.run((ctx) =>
      ctx.db
        .query("authSessions")
        .withIndex("by_tokenHash", (q) => q.eq("tokenHash", hashToken("B")))
        .unique(),
    );
    await s.t.run((ctx) =>
      ctx.db.patch(session!._id, { revokedAt: Date.now() }),
    );
    await expect(
      s.edit(s.items[1], { completed: true }, "B"),
    ).rejects.toThrow();
  });
});
it("retains completion attribution when a different eligible worker confirms a section", async () => {
  const s = await setup();
  await s.edit(s.items[0], { completed: true });
  await s.t.mutation(api.mutations.workers.setFastModeEligibility, {
    ...s.auth("owner"),
    workerUserId: s.users.B,
    eligible: true,
  });
  await s.t.run((ctx) => ctx.db.patch(s.items[1], { section: "Kitchen" }));
  expect(
    await s.t.mutation(api.mutations.forms.confirmSection, {
      ...s.auth("B"),
      formId: s.formId,
      section: "Kitchen",
    }),
  ).toEqual({ completedCount: 1 });
  expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
    s.users.A,
  );
  expect((await s.item(1))?.completionConfirmation?.confirmedById).toBe(
    s.users.B,
  );
});
it("preserves existing team-member editing versus team-lead submission authority", async () => {
  const s = await setup();
  const team = await s.t.run(async (ctx) => {
    const team = await ctx.db.insert("teams", {
      companyId: s.companyId,
      name: "Synthetic",
      active: true,
      createdBy: s.users.owner,
      createdAt: 1,
      updatedAt: 1,
    });
    await ctx.db.insert("teamMembers", {
      companyId: s.companyId,
      teamId: team,
      userId: s.users.A,
      role: "lead",
      active: true,
      addedAt: 1,
    });
    await ctx.db.insert("teamMembers", {
      companyId: s.companyId,
      teamId: team,
      userId: s.users.B,
      role: "member",
      active: true,
      addedAt: 1,
    });
    return team;
  });
  await s.t.mutation(api.mutations.jobs.update, {
    ...s.auth("owner"),
    jobId: s.jobId,
    cleanerIds: [],
    assignedTeamId: team,
  });
  await s.edit(s.items[0], { completed: true }, "B");
  await s.edit(s.items[1], { completed: true }, "A");
  await expect(
    s.t.mutation(api.mutations.forms.submit, {
      ...s.auth("B"),
      formId: s.formId,
      performedWorkerIds: [s.users.A, s.users.B],
    }),
  ).rejects.toThrow("team lead");
  await s.t.mutation(api.mutations.forms.submit, {
    ...s.auth("A"),
    formId: s.formId,
    performedWorkerIds: [s.users.A, s.users.B],
  });
  expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
    "submitted",
  );
});
it("uses one job-level start and shared pause boundary, not individual timers", async () => {
  const s = await setup();
  await s.t.run((ctx) =>
    ctx.db.patch(s.jobId, { status: "confirmed", startedAt: undefined }),
  );
  const start = (name: string) =>
    s.t.mutation(api.mutations.jobs.startJob, {
      ...s.auth(name),
      jobId: s.jobId,
    });
  const attempts = await Promise.allSettled([start("A"), start("B")]);
  expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
  expect(await s.t.run((ctx) => ctx.db.query("forms").collect())).toHaveLength(
    1,
  );
  const startedAt = (await s.t.run((ctx) => ctx.db.get(s.jobId)))?.startedAt;
  await s.t.mutation(api.mutations.jobs.pauseJob, {
    ...s.auth("A"),
    jobId: s.jobId,
    reason: "break",
  });
  await s.t.mutation(api.mutations.jobs.resumeJob, {
    ...s.auth("B"),
    jobId: s.jobId,
  });
  const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
  expect(job?.startedAt).toBe(startedAt);
  expect(job?.pauseHistory?.[0]).toMatchObject({
    pausedByUserId: s.users.A,
    resumedByUserId: s.users.B,
  });
});
it("excludes a removed contributor from performed-worker confirmation and compensation despite retained task attribution", async () => {
  const s = await setup();
  await s.edit(s.items[0], { completed: true }, "A");
  await s.edit(s.items[1], { completed: true }, "B");
  await s.t.mutation(api.mutations.jobs.update, {
    ...s.auth("owner"),
    jobId: s.jobId,
    cleanerIds: [s.users.B],
  });
  expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
    s.users.A,
  );
  const roster = await s.t.query(api.workerCompensation.submissionCandidates, {
    ...s.auth("B"),
    jobId: s.jobId,
  });
  expect(roster.map((w) => w.userId)).toEqual([s.users.B]);
  await expect(
    s.t.mutation(api.mutations.forms.submit, {
      ...s.auth("B"),
      formId: s.formId,
      performedWorkerIds: [s.users.A, s.users.B],
    }),
  ).rejects.toThrow("current available job assignee");
  await s.t.mutation(api.mutations.forms.submit, {
    ...s.auth("B"),
    formId: s.formId,
    performedWorkerIds: [s.users.B],
  });
  await s.t.mutation(api.mutations.forms.approve, {
    ...s.auth("owner"),
    formId: s.formId,
  });
  await expect(
    s.t.mutation(api.workerCompensation.confirmHistoricalWorkers, {
      ...s.auth("owner"),
      jobId: s.jobId,
      performedWorkerIds: [s.users.A, s.users.B],
    }),
  ).rejects.toThrow("without execution evidence");
  await expect(
    s.t.mutation(api.workerCompensation.reviewCompensation, {
      ...s.auth("owner"),
      jobId: s.jobId,
      workerId: s.users.A,
      amountCents: 1000,
      reason: "Performed kitchen work",
    }),
  ).rejects.toThrow("Approved performed-worker evidence required");
});
const addNote = (
  s: Awaited<ReturnType<typeof setup>>,
  name: string,
  note: string,
  extra: any = {},
) =>
  s.t.mutation(api.collaborativeExecution.add, {
    sessionToken: name,
    itemId: s.items[0],
    kind: "note",
    operationId: crypto.randomUUID(),
    note,
    ...extra,
  });
const entries = (s: Awaited<ReturnType<typeof setup>>, name = "A") =>
  s.t.query(api.collaborativeExecution.list, {
    sessionToken: name,
    itemId: s.items[0],
  });
const history = (s: Awaited<ReturnType<typeof setup>>, name = "A") =>
  s.t.query(api.collaborativeExecution.history, {
    sessionToken: name,
    itemId: s.items[0],
    paginationOpts: { cursor: null, numItems: 20 },
  });
it("preserves concurrent independent notes and photo/status activity without lost data", async () => {
  const s = await setup();
  const a = await upload(s, "A");
  await Promise.all([
    addNote(s, "A", "A note"),
    addNote(s, "B", "B note"),
    s.t.mutation(api.collaborativeExecution.add, {
      sessionToken: "A",
      itemId: s.items[0],
      kind: "photo",
      operationId: "a-photo",
      ...a,
    }),
    s.edit(s.items[0], { completed: true }, "B"),
  ]);
  expect((await entries(s)).entries).toHaveLength(3);
  expect((await s.item())?.contributionCount).toBe(3);
  expect((await s.item())?.photoStorageId).toBe(a.photoStorageId);
  expect((await s.item())?.completionConfirmation?.confirmedById).toBe(
    s.users.B,
  );
});
it("makes append retries idempotent and rejects mismatched operation reuse", async () => {
  const s = await setup(),
    op = "one-note";
  await addNote(s, "A", "Original", { operationId: op });
  await addNote(s, "A", "Original", { operationId: op });
  expect((await entries(s)).entries).toHaveLength(1);
  await expect(
    addNote(s, "A", "Different", { operationId: op }),
  ).rejects.toThrow("request");
  expect((await history(s)).page).toHaveLength(1);
});
it("retains own note and completion corrections and rejects stale same-task versions", async () => {
  const s = await setup();
  await addNote(s, "A", "Original");
  const own = (await entries(s)).entries[0];
  const edit = {
    sessionToken: "A",
    itemId: s.items[0],
    kind: "note" as const,
    contributionId: own.id,
    expectedRevision: 0,
    operationId: "edit-own",
    note: "Corrected",
  };
  await s.t.mutation(api.collaborativeExecution.add, edit);
  await s.t.mutation(api.collaborativeExecution.add, edit);
  await expect(
    s.t.mutation(api.collaborativeExecution.add, {
      ...edit,
      operationId: "stale",
      note: "Stale",
    }),
  ).rejects.toThrow("conflict");
  await s.edit(s.items[0], { completed: true });
  await s.edit(s.items[0], { completed: false, expectedRevision: 1 });
  expect((await history(s)).page.map((e) => e.before.note)).toContain(
    "Original",
  );
  expect(
    (await history(s)).page.some(
      (e) =>
        e.before.confirmation?.confirmedById === s.users.A &&
        e.after.completed === false,
    ),
  ).toBe(true);
});
it("requires reviewer capability, current visibility and a reason for peer corrections", async () => {
  const s = await setup();
  await addNote(s, "A", "Original");
  const own = (await entries(s)).entries[0];
  const correction = {
    sessionToken: "manager",
    itemId: s.items[0],
    kind: "note" as const,
    contributionId: own.id,
    expectedRevision: 0,
    operationId: "review-correction",
    reason: "Verified correction",
    note: "Reviewed note",
  };
  await expect(
    s.t.mutation(api.collaborativeExecution.correct, correction),
  ).rejects.toThrow("reviewer");
  await s.t.run((ctx) =>
    ctx.db.patch(s.users.manager, { canApproveForms: true }),
  );
  await expect(
    s.t.mutation(api.collaborativeExecution.correct, {
      ...correction,
      reason: "",
    }),
  ).rejects.toThrow("reason");
  await s.t.mutation(api.collaborativeExecution.correct, correction);
  expect((await entries(s)).entries[0]).toMatchObject({
    authorName: "A",
    note: "Reviewed note",
    revision: 1,
  });
  const log = (await history(s)).page[0];
  expect(log).toMatchObject({
    actorName: "manager",
    reason: "Verified correction",
    before: { note: "Original" },
    after: { note: "Reviewed note" },
  });
  await s.t.run((ctx) =>
    ctx.db.patch(s.users.manager, { canSeeAllJobs: false }),
  );
  await expect(
    s.t.mutation(api.collaborativeExecution.correct, {
      ...correction,
      operationId: "invisible",
      expectedRevision: 1,
    }),
  ).rejects.toThrow("Access denied");
  await expect(
    s.t.mutation(api.collaborativeExecution.correct, {
      ...correction,
      sessionToken: "B",
      operationId: "peer",
    }),
  ).rejects.toThrow("reviewer");
});
it("preserves unattributed historical notes/photos and requires reasoned reviewer corrections", async () => {
  const s = await setup();
  const prior = await s.t.run((ctx) =>
    ctx.storage.store(new Blob(["legacy"], { type: "image/png" })),
  );
  await s.t.run((ctx) =>
    ctx.db.patch(s.items[0], {
      completed: true,
      note: "Historical",
      photoStorageId: prior,
    }),
  );
  await expect(s.edit(s.items[0], { note: "Guess owner" })).rejects.toThrow(
    "ownership",
  );
  await expect(s.edit(s.items[0], { completed: false })).rejects.toThrow(
    "ownership",
  );
  await addNote(s, "A", "New note");
  expect((await s.item())?.note).toBe("Historical");
  await s.t.mutation(api.collaborativeExecution.correct, {
    sessionToken: "owner",
    itemId: s.items[0],
    kind: "legacyNote",
    expectedRevision: 0,
    operationId: "legacy",
    reason: "Verified historical correction",
    note: "Reviewed historical",
  });
  expect((await history(s)).page[0]).toMatchObject({
    before: { note: "Historical" },
    after: { note: "Reviewed historical" },
  });
  expect((await s.item())?.completionConfirmation).toBeUndefined();
  expect((await s.item())?.photoStorageId).toBe(prior);
});
it("retains former contributors and denies new edits, while financial eligibility remains current-assignee-only", async () => {
  const s = await setup();
  await addNote(s, "A", "A performed this work");
  await s.t.mutation(api.mutations.jobs.update, {
    ...s.auth("owner"),
    jobId: s.jobId,
    cleanerIds: [s.users.B],
  });
  await expect(addNote(s, "A", "Late note")).rejects.toThrow();
  await expect(entries(s, "A")).rejects.toThrow();
  expect((await entries(s, "B")).entries[0].authorName).toBe("A");
  expect((await history(s, "owner")).page[0].actorName).toBe("A");
  expect(
    (
      await s.t.query(api.workerCompensation.submissionCandidates, {
        ...s.auth("B"),
        jobId: s.jobId,
      })
    ).map((x) => x.userId),
  ).toEqual([s.users.B]);
});
it("rejects writes after canonical submission and retains rework history", async () => {
  const s = await setup();
  await addNote(s, "A", "Before submission");
  await s.edit(s.items[0], { completed: true });
  await s.edit(s.items[1], { completed: true }, "B");
  await s.t.mutation(api.mutations.forms.submit, {
    ...s.auth(),
    formId: s.formId,
    performedWorkerIds: [s.users.A, s.users.B],
  });
  await expect(addNote(s, "B", "Too late")).rejects.toThrow("closed");
  await s.t.mutation(api.mutations.forms.requestRework, {
    ...s.auth("owner"),
    formId: s.formId,
    notes: "Please recheck",
  });
  await s.t.mutation(api.mutations.jobs.startJob, {
    ...s.auth("B"),
    jobId: s.jobId,
  });
  await addNote(s, "B", "Rework performed");
  expect(
    (await history(s)).page.some((e) => e.after.note === "Before submission"),
  ).toBe(true);
  expect(await s.t.run((ctx) => ctx.db.query("forms").collect())).toHaveLength(
    1,
  );
});
it("bounds contribution lists and paginated history without deleting earlier events", async () => {
  const s = await setup();
  await expect(
    s.t.query(api.collaborativeExecution.history, {
      sessionToken: "A",
      itemId: s.items[0],
      paginationOpts: { cursor: null, numItems: 100 },
    }),
  ).rejects.toThrow("limit");
  await addNote(s, "A", "one");
  const row = (await entries(s)).entries[0];
  for (let n = 0; n < 23; n++)
    await s.t.mutation(api.collaborativeExecution.add, {
      sessionToken: "A",
      itemId: s.items[0],
      kind: "note",
      contributionId: row.id,
      expectedRevision: n,
      note: "revision " + n,
      operationId: "revision-" + n,
    });
  const page = await history(s);
  expect(page.page).toHaveLength(20);
  expect(page.isDone).toBe(false);
  expect(
    await s.t.run((ctx) => ctx.db.query("taskContributionEvents").collect()),
  ).toHaveLength(24);
});
it("retains earlier photo bytes and versions for own and authorized reviewer corrections", async () => {
  const s = await setup();
  const a = await upload(s, "A");
  await s.t.mutation(api.collaborativeExecution.add, {
    sessionToken: "A",
    itemId: s.items[0],
    kind: "photo",
    operationId: "original",
    ...a,
  });
  let own = (await entries(s)).entries[0];
  const next = await upload(s, "A");
  await s.t.mutation(api.collaborativeExecution.add, {
    sessionToken: "A",
    itemId: s.items[0],
    kind: "photo",
    contributionId: own.id,
    expectedRevision: 0,
    operationId: "own-photo-edit",
    ...next,
  });
  expect((await s.item())?.photoStorageId).toBe(next.photoStorageId);
  await s.t.run((ctx) =>
    ctx.db.patch(s.users.manager, { canApproveForms: true }),
  );
  const reviewed = await upload(s, "manager", true);
  await s.t.mutation(api.collaborativeExecution.correct, {
    sessionToken: "manager",
    itemId: s.items[0],
    kind: "photo",
    contributionId: own.id,
    expectedRevision: 1,
    operationId: "review-photo",
    reason: "Clearer evidence after inspection",
    ...reviewed,
  });
  const inventory = await s.t.query(internal.legacyAttachmentInventory.page, {
    source: "formItems",
    paginationOpts: { cursor: null, numItems: 25 },
  });
  expect(
    inventory.page.find((row) => row.storageId === reviewed.photoStorageId)
      ?.provenance,
  ).toBe("bound");
  const events = (await history(s)).page;
  expect(
    events.some(
      (e) => e.before.photoStorageId === a.photoStorageId && !!e.beforePhotoUrl,
    ),
  ).toBe(true);
  expect(events[0]).toMatchObject({
    actorName: "manager",
    before: { photoStorageId: next.photoStorageId },
    after: { photoStorageId: reviewed.photoStorageId },
  });
  expect(
    await s.t.run((ctx) => ctx.db.system.get("_storage", a.photoStorageId)),
  ).not.toBeNull();
  expect((await entries(s)).entries[0]).toMatchObject({
    authorName: "A",
    editedByName: "manager",
  });
  const raw = await s.t.run((ctx) =>
    ctx.db.query("taskContributionEvents").collect(),
  );
  expect(raw.every((r) => !r.fingerprint.includes("sessionToken"))).toBe(true);
});
it("rechecks assignment after upload issuance without consuming the revoked worker's staged file", async () => {
  const s = await setup(),
    photo = await upload(s, "A");
  await s.t.mutation(api.mutations.jobs.update, {
    ...s.auth("owner"),
    jobId: s.jobId,
    cleanerIds: [s.users.B],
  });
  await expect(
    s.t.mutation(api.collaborativeExecution.add, {
      sessionToken: "A",
      itemId: s.items[0],
      kind: "photo",
      operationId: "revoked",
      ...photo,
    }),
  ).rejects.toThrow();
  expect(
    (await s.t.run((ctx) => ctx.db.get(photo.uploadIntentId)))?.status,
  ).toBe("pending");
  expect((await entries(s, "B")).entries).toEqual([]);
});
it("uses validated additional evidence when an earlier legacy photo is unavailable, never task references", async () => {
  const s = await setup();
  const missing = await s.t.run((ctx) =>
    ctx.storage.store(new Blob(["missing"], { type: "image/png" })),
  );
  await s.t.run(async (ctx) => {
    await ctx.storage.delete(missing);
    await ctx.db.patch(s.items[0], {
      photoRequired: true,
      photoStorageId: missing,
    });
  });
  const photo = await upload(s, "B");
  await s.t.mutation(api.collaborativeExecution.add, {
    sessionToken: "B",
    itemId: s.items[0],
    kind: "photo",
    operationId: "additional",
    ...photo,
  });
  await s.edit(s.items[0], { completed: true });
  await s.edit(s.items[1], { completed: true }, "B");
  await s.t.mutation(api.mutations.forms.submit, {
    ...s.auth(),
    formId: s.formId,
    performedWorkerIds: [s.users.A, s.users.B],
  });
  expect((await s.item())?.photoStorageId).toBe(missing);
  expect((await s.item())?.additionalPhotoStorageId).toBe(photo.photoStorageId);
});
it("isolates recipient and onward shared-job contributions by their canonical tenant-owned form", async () => {
  const s = await setup();
  const seeded = await s.t.run(async (ctx) => {
    const companyB = (await ctx.db.get(s.users.foreign))!.companyId!;
    const copy = await ctx.db.insert("jobs", {
      companyId: companyB,
      cleanerIds: [s.users.foreign],
      type: "standard",
      status: "in_progress",
      scheduledDate: "2026-12-08",
      durationMinutes: 60,
      reworkCount: 0,
      sharedFromJobId: s.jobId,
      sharedFromCompanyName: "Source",
    });
    await ctx.db.insert("sharedJobs", {
      originalJobId: s.jobId,
      copiedJobId: copy,
      fromCompanyId: s.companyId,
      toCompanyId: companyB,
      sharePackage: true,
      status: "accepted",
    });
    const form = await ctx.db.insert("forms", {
      jobId: copy,
      companyId: companyB,
      cleanerId: s.users.foreign,
      status: "in_progress",
    });
    const item = await ctx.db.insert("formItems", {
      formId: form,
      section: "Shared",
      itemName: "Shared work",
      completed: false,
      isRedFlag: false,
      order: 0,
    });
    const onward = await ctx.db.insert("jobs", {
      companyId: s.companyId,
      cleanerIds: [s.users.B],
      type: "standard",
      status: "in_progress",
      scheduledDate: "2026-12-08",
      durationMinutes: 60,
      reworkCount: 0,
      sharedFromJobId: copy,
      sharedFromCompanyName: "Partner",
    });
    await ctx.db.insert("sharedJobs", {
      originalJobId: copy,
      copiedJobId: onward,
      fromCompanyId: companyB,
      toCompanyId: s.companyId,
      sharePackage: true,
      status: "accepted",
    });
    const onwardForm = await ctx.db.insert("forms", {
      jobId: onward,
      companyId: s.companyId,
      cleanerId: s.users.B,
      status: "in_progress",
    });
    const onwardItem = await ctx.db.insert("formItems", {
      formId: onwardForm,
      section: "Onward",
      itemName: "Onward work",
      completed: false,
      isRedFlag: false,
      order: 0,
    });
    return { item, onwardItem };
  });
  const recipientReport=await s.t.mutation(api.taskExceptions.report,{sessionToken:"foreign",itemId:seeded.item,reason:"no_access",note:"Recipient access issue",operationId:"recipient-exception"});
  const onwardReport=await s.t.mutation(api.taskExceptions.report,{sessionToken:"B",itemId:seeded.onwardItem,reason:"no_access",note:"Onward access issue",operationId:"onward-exception"});
  await expect(s.t.mutation(api.taskExceptions.change,{sessionToken:"A",exceptionId:recipientReport,expectedRevision:1,action:"resolve",details:"Source cannot resolve recipient report",operationId:"source-resolve-report"})).rejects.toThrow();
  await expect(s.t.query(api.taskExceptions.evidence,{sessionToken:"foreign",exceptionId:onwardReport})).rejects.toThrow();
  await s.t.mutation(api.collaborativeExecution.add, {
    sessionToken: "foreign",
    itemId: seeded.item,
    kind: "note",
    note: "Recipient work",
    operationId: "recipient",
  });
  await expect(
    s.t.query(api.collaborativeExecution.list, {
      sessionToken: "A",
      itemId: seeded.item,
    }),
  ).rejects.toThrow("Access denied");
  await s.t.mutation(api.collaborativeExecution.add, {
    sessionToken: "B",
    itemId: seeded.onwardItem,
    kind: "note",
    note: "Onward work",
    operationId: "onward",
  });
  await expect(
    s.t.query(api.collaborativeExecution.history, {
      sessionToken: "foreign",
      itemId: seeded.onwardItem,
      paginationOpts: { cursor: null, numItems: 10 },
    }),
  ).rejects.toThrow("Access denied");
  expect((await entries(s)).entries).toEqual([]);
});
it("does not replay a Fast Mode request over a later intentional uncompletion", async () => {
  const s = await setup();
  await s.t.mutation(api.mutations.workers.setFastModeEligibility, {
    ...s.auth("owner"),
    workerUserId: s.users.A,
    eligible: true,
  });
  const request = {
    ...s.auth(),
    formId: s.formId,
    section: "Kitchen",
    operationId: "one-section-confirmation",
  };
  await s.t.mutation(api.mutations.forms.confirmSection, request);
  await s.edit(s.items[0], { completed: false, expectedRevision: 1 });
  expect(
    await s.t.mutation(api.mutations.forms.confirmSection, request),
  ).toEqual({ completedCount: 0 });
  expect((await s.item())?.completed).toBe(false);
});
it("denies correction-photo issuance to workers, undelegated managers and reviewers without job visibility", async () => {
  const s = await setup();
  for (const name of ["A", "B", "manager", "foreign"])
    await expect(upload(s, name, true)).rejects.toThrow();
  await s.t.run((ctx) =>
    ctx.db.patch(s.users.manager, {
      canApproveForms: true,
      canSeeAllJobs: false,
    }),
  );
  await expect(upload(s, "manager", true)).rejects.toThrow("Access denied");
});

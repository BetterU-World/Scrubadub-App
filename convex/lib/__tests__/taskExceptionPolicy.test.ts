import { beforeEach, describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashToken } from "../tokens";
import type { Id } from "../../_generated/dataModel";
// Investigation only: characterize existing contracts before the SEV2-09 founder decision.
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
async function flag(s: Awaited<ReturnType<typeof setup>>) {
  return s.t.mutation(api.mutations.redFlags.create, {
    ...s.auth(),
    companyId: s.companyId,
    propertyId: s.propertyId,
    jobId: s.jobId,
    formItemId: s.items[0],
    category: "other",
    severity: "medium",
    note: "Bedroom locked; required cleaning cannot be performed.",
  });
}
async function submit(s: Awaited<ReturnType<typeof setup>>) {
  return s.t.mutation(api.mutations.forms.submit, {
    ...s.auth(),
    formId: s.formId,
    performedWorkerIds: [s.users.A],
  });
}
describe("SEV2-09 existing submission-policy characterization (not an exception implementation)", () => {
  it("a required-task red flag does not permit either canonical submission entry point", async () => {
    const s = await setup();
    await flag(s);
    await expect(submit(s)).rejects.toThrow("not completed");
    await expect(
      s.t.mutation(api.mutations.jobs.completeJob, {
        ...s.auth(),
        jobId: s.jobId,
        performedWorkerIds: [s.users.A],
      }),
    ).rejects.toThrow("not completed");
    expect(await s.item()).toMatchObject({ completed: false });
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job).toMatchObject({ status: "in_progress" });
    expect(job?.completedAt).toBeUndefined();
    expect(job?.submittedExecutionSequence).toBeUndefined();
  });
  it("resolving the report does not complete or waive the required task", async () => {
    const s = await setup();
    const flagId = await flag(s);
    await s.t.mutation(api.mutations.redFlags.updateStatus, {
      ...s.auth("owner"),
      flagId,
      status: "resolved",
      ownerNote: "Access issue reviewed",
    });
    expect(await s.item()).toMatchObject({ completed: false });
    await expect(submit(s)).rejects.toThrow("not completed");
  });
  it("ordinary rework is unavailable before canonical submission", async () => {
    const s = await setup();
    await flag(s);
    await expect(
      s.t.mutation(api.mutations.forms.requestRework, {
        ...s.auth("owner"),
        formId: s.formId,
        notes: "Return after access restored",
      }),
    ).rejects.toThrow("not submitted");
  });
  it("an open red flag does not block normal submission and approval once required work is completed", async () => {
    const s = await setup();
    const flagId = await flag(s);
    for (const itemId of s.items)
      await s.edit(itemId, {
        completed: true,
        expectedRevision: 0,
        operationId: "complete-" + itemId,
      });
    await submit(s);
    await s.t.mutation(api.mutations.forms.approve, {
      ...s.auth("owner"),
      formId: s.formId,
    });
    expect(await s.t.run((ctx) => ctx.db.get(flagId))).toMatchObject({
      status: "open",
    });
    const job = await s.t.run((ctx) => ctx.db.get(s.jobId));
    expect(job).toMatchObject({ status: "approved" });
    expect(job?.completedAt).toBeTypeOf("number");
    expect(job?.approvedExecutionSequence).toBe(
      job?.submittedExecutionSequence,
    );
  });
  it("Fast Mode currently treats a red-flagged incomplete task as unfinished work, without supplying photo evidence", async () => {
    const s = await setup();
    await flag(s);
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.items[0], { photoRequired: true, isRedFlag: true });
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
        operationId: "section-confirm",
      }),
    ).toMatchObject({ completedCount: 1 });
    expect(await s.item()).toMatchObject({ completed: true, isRedFlag: true });
    await s.edit(s.items[1], {
      completed: true,
      expectedRevision: 0,
      operationId: "other-task",
    });
    await expect(submit(s)).rejects.toThrow(
      "required task photo evidence is missing",
    );
  });
  it("optional completion does not waive independently required task photos", async () => {
    const s = await setup();
    await flag(s);
    await s.t.run((ctx) =>
      ctx.db.patch(s.items[0], {
        completionRequired: false,
        photoRequired: true,
      }),
    );
    await s.edit(s.items[1], {
      completed: true,
      expectedRevision: 0,
      operationId: "other-task",
    });
    await expect(submit(s)).rejects.toThrow(
      "required task photo evidence is missing",
    );
    expect(await s.item()).toMatchObject({ completed: false });
  });
  it("red-flag supporting evidence is not execution-photo evidence", async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.items[0], { photoRequired: true }));
    const intent = await s.t.mutation(api.attachmentUploads.begin, {
      sessionToken: "A",
      target: { kind: "redFlagPhoto", jobId: s.jobId },
      mimeType: "image/png",
    });
    const photoStorageId = await s.t.run(async (ctx) => {
      const id = await ctx.storage.store(
        new Blob(["Synthetic locked door evidence"], {
          type: intent.contentType,
        }),
      );
      await ctx.db.patch(id, { contentType: intent.contentType });
      return id;
    });
    await s.t.mutation(api.mutations.redFlags.create, {
      ...s.auth(),
      companyId: s.companyId,
      propertyId: s.propertyId,
      jobId: s.jobId,
      formItemId: s.items[0],
      category: "other",
      severity: "medium",
      note: "Locked room",
      photoStorageId,
      uploadIntentId: intent.intentId,
    });
    for (const itemId of s.items)
      await s.edit(itemId, {
        completed: true,
        expectedRevision: 0,
        operationId: "done-" + itemId,
      });
    expect((await s.item())?.photoStorageId).toBeUndefined();
    expect((await s.item())?.additionalPhotoStorageId).toBeUndefined();
    await expect(submit(s)).rejects.toThrow(
      "required task photo evidence is missing",
    );
  });
});

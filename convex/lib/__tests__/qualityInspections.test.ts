import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import type { Id, Doc } from "../../_generated/dataModel";
import { hashTokenForLookup } from "../tokenHash";
import type { ChecklistEdit } from "../checklistDefinitionModel";
const modules = import.meta.glob("../../**/*.ts");
beforeEach(() => {
  process.env.TOKEN_PEPPER = "quality-formal-tests";
});
afterEach(() => vi.unstubAllEnvs());
async function setup(status: Doc<"jobs">["status"] = "submitted") {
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
    for (const name of [
      "owner",
      "manager",
      "second",
      "worker",
      "unassigned",
      "foreign",
    ]) {
      const id = await ctx.db.insert("users", {
        companyId: name === "foreign" ? foreignCompanyId : companyId,
        name,
        email: `${name}@synthetic.test`,
        passwordHash: "unused",
        status: "active",
        role:
          name === "owner" || name === "foreign"
            ? "owner"
            : ["manager", "second", "unassigned"].includes(name)
              ? "manager"
              : "cleaner",
        canSeeAllJobs: ["manager", "second"].includes(name),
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
      assignedManagerId: users.manager,
      type: "standard",
      status,
      scheduledDate: "2026-12-08",
      durationMinutes: 60,
      reworkCount: 0,
    });
    const formId = await ctx.db.insert("forms", {
      companyId,
      jobId,
      cleanerId: users.worker,
      status: "submitted",
    });
    const itemId = await ctx.db.insert("formItems", {
      formId,
      section: "Bathroom",
      itemName: "Cleaner task",
      completed: true,
      isRedFlag: false,
      completionRequired: true,
      photoRequired: true,
      notesAllowed: true,
      order: 0,
    });
    return {
      companyId,
      foreignCompanyId,
      users,
      propertyId,
      jobId,
      formId,
      itemId,
    };
  });
  const content: ChecklistEdit = {
    name: "Quality standard",
    purpose: "inspection",
    applicability: { jobTypes: ["standard"], propertyTypes: ["residential"] },
    sections: [
      {
        key: null,
        label: "Bathroom",
        tasks: [
          {
            key: null,
            label: "No residue",
            completionRequired: true,
            photoRequired: false,
            notesAllowed: true,
          },
          {
            key: null,
            label: "Supplies ready",
            completionRequired: true,
            photoRequired: false,
            notesAllowed: true,
            allowNotApplicable: true,
          },
        ],
      },
    ],
  };
  const created = await t.mutation(api.mutations.checklistDefinitions.create, {
    sessionToken: "owner",
    content,
  });
  await t.mutation(api.qualityInspections.setBinding, {
    sessionToken: "owner",
    jobType: "standard",
    propertyType: "residential",
    definitionId: created.definitionId,
  });
  const revision = (await t.run((ctx) => ctx.db.get(created.revisionId)))!;
  const begin = () =>
    t.mutation(api.qualityInspections.begin, {
      sessionToken: "manager",
      jobId: ids.jobId,
    });
  const save = (
    inspectionId: Id<"managerInspections">,
    expectedVersion: number,
    extra: Partial<{
      sessionToken: string;
      criterionKey: string;
      outcome: "pass" | "fail" | "not_applicable";
      note: string;
      reason: string;
      operationId: string;
      photos: {
        storageId: Id<"_storage">;
        intentId: Id<"attachmentUploadIntents">;
      }[];
    }> = {},
  ) =>
    t.mutation(api.qualityInspections.saveCriterion, {
      sessionToken: "manager",
      inspectionId,
      expectedVersion,
      operationId: crypto.randomUUID(),
      criterionKey: revision.sections[0].tasks[0].key,
      outcome: "pass",
      note: "",
      photos: [],
      ...extra,
    });
  const finalize = (
    inspectionId: Id<"managerInspections">,
    expectedVersion: number,
    operationId = crypto.randomUUID(),
  ) =>
    t.mutation(api.qualityInspections.finalize, {
      sessionToken: "manager",
      inspectionId,
      expectedVersion,
      operationId,
    });
  async function complete(
    inspectionId: Id<"managerInspections">,
    first: "pass" | "fail" = "pass",
  ) {
    await save(inspectionId, 0, {
      outcome: first,
      note: first === "fail" ? "Residue remains on fixture" : "",
    });
    await save(inspectionId, 1, {
      criterionKey: revision.sections[0].tasks[1].key,
    });
    return finalize(inspectionId, 2);
  }
  return {
    t,
    ...ids,
    content,
    ...created,
    revision,
    begin,
    save,
    finalize,
    complete,
  };
}
type S = Awaited<ReturnType<typeof setup>>;
async function upload(
  s: S,
  inspectionId: Id<"managerInspections">,
  key: string,
) {
  const intent = await s.t.mutation(api.attachmentUploads.begin, {
    sessionToken: "manager",
    target: { kind: "qualityInspectionPhoto", inspectionId, criterionKey: key },
    mimeType: "image/jpeg",
  });
  const storageId = await s.t.run(async (ctx) => {
    const id = await ctx.storage.store(
      new Blob(["Synthetic inspection evidence"], { type: intent.contentType }),
    );
    await ctx.db.patch(id, { contentType: intent.contentType });
    return id;
  });
  return { storageId, intentId: intent.intentId };
}
describe("formal quality inspections: registered handlers", () => {
  it("retains archived-property configuration/history reads while rejecting new property writes", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.complete(id);
    await s.t.mutation(api.qualityInspections.setBinding, {
      sessionToken: "owner",
      propertyId: s.propertyId,
      jobType: "standard",
      propertyType: "residential",
      definitionId: s.definitionId,
    });
    await s.t.run((ctx) => ctx.db.patch(s.propertyId, { active: false }));
    expect(
      await s.t.query(api.qualityInspections.getBinding, {
        sessionToken: "owner",
        propertyId: s.propertyId,
        jobType: "standard",
        propertyType: "residential",
      }),
    ).toBe(s.definitionId);
    expect(
      await s.t.query(api.qualityInspections.propertyContext, {
        sessionToken: "owner",
        propertyId: s.propertyId,
      }),
    ).toEqual({ type: "residential", active: false });
    await expect(
      s.t.query(api.qualityInspections.getBinding, {
        sessionToken: "foreign",
        propertyId: s.propertyId,
        jobType: "standard",
        propertyType: "residential",
      }),
    ).rejects.toThrow("property scope");
    await expect(
      s.t.query(api.qualityInspections.propertyContext, {
        sessionToken: "foreign",
        propertyId: s.propertyId,
      }),
    ).rejects.toThrow("Access denied");
    await expect(
      s.t.query(api.qualityInspections.getBinding, {
        sessionToken: "worker",
        propertyId: s.propertyId,
        jobType: "standard",
        propertyType: "residential",
      }),
    ).rejects.toThrow();
    expect(
      (
        await s.t.query(api.qualityInspections.jobView, {
          sessionToken: "manager",
          jobId: s.jobId,
        })
      ).assessment?.formal.outcome,
    ).toBe("passed");
    await expect(
      s.t.mutation(api.qualityInspections.setBinding, {
        sessionToken: "owner",
        propertyId: s.propertyId,
        jobType: "standard",
        propertyType: "residential",
        definitionId: null,
      }),
    ).rejects.toThrow("property scope");
    await expect(
      s.t.mutation(api.qualityInspections.copyToProperty, {
        sessionToken: "owner",
        propertyId: s.propertyId,
        sourceDefinitionId: s.definitionId,
      }),
    ).rejects.toThrow();
  });
  it("labels all-not-applicable assessments without inventing a pass or score", async () => {
    const s = await setup();
    await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, {
      sessionToken: "owner",
      definitionId: s.definitionId,
      expectedRevisionId: s.revisionId,
      content: {
        ...s.content,
        sections: s.revision.sections.map((section) => ({
          ...section,
          tasks: section.tasks.map((task) => ({
            ...task,
            allowNotApplicable: true,
          })),
        })),
      },
    });
    const id = await s.begin();
    await s.save(id, 0, {
      outcome: "not_applicable",
      note: "No fixtures included in this service",
    });
    await s.save(id, 1, {
      criterionKey: s.revision.sections[0].tasks[1].key,
      outcome: "not_applicable",
      note: "No supplies included in this service",
    });
    await s.finalize(id, 2);
    const row = await s.t.run((ctx) => ctx.db.get(id));
    expect(row?.formal?.outcome).toBe("not_applicable");
    expect(row?.readinessScore).toBeUndefined();
  });
  it("rechecks revoked visibility and does not amend findings for a different execution sequence", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canSeeAllJobs: false }),
    );
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { assignedManagerId: s.users.second }),
    );
    await expect(s.save(id, 0)).rejects.toThrow("Access denied");
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { assignedManagerId: s.users.manager }),
    );
    await s.complete(id, "fail");
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { submittedExecutionSequence: 2 }),
    );
    await expect(
      s.save(id, 3, { reason: "Inspect newly resubmitted work" }),
    ).rejects.toThrow("contextChanged");
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.formal?.outcome).toBe(
      "failed",
    );
  });
  it("keeps quality purpose and property applicability isolated from execution defaults", async () => {
    const s = await setup();
    await expect(
      s.t.mutation(api.mutations.checklistDefinitions.publishRevision, {
        sessionToken: "owner",
        definitionId: s.definitionId,
        expectedRevisionId: s.revisionId,
        content: {
          ...s.content,
          purpose: "execution",
          sections: s.revision.sections,
        },
      }),
    ).rejects.toThrow("purpose");
    await expect(
      s.t.mutation(api.qualityInspections.setBinding, {
        sessionToken: "owner",
        propertyId: s.propertyId,
        jobType: "standard",
        propertyType: "office",
        definitionId: s.definitionId,
      }),
    ).rejects.toThrow("property scope");
    await expect(
      s.t.mutation(api.mutations.checklistDefinitions.setDefault, {
        sessionToken: "owner",
        jobType: "standard",
        propertyType: "residential",
        definitionId: s.definitionId,
      }),
    ).rejects.toThrow("execution");
  });
  it("scopes references to the captured inspection and leaves generic configuration permissions unchanged", async () => {
    const s = await setup();
    const assets = await s.t.run(async (ctx) => {
      const storageId = await ctx.storage.store(
        new Blob(["Synthetic reference"], { type: "image/jpeg" }),
      );
      const stored = await ctx.db.system.get("_storage", storageId);
      const own = await ctx.db.insert("referencePhotoAssets", {
        companyId: s.companyId,
        createdByUserId: s.users.owner,
        createdAt: 1,
        state: "published",
        storageId,
        size: stored!.size,
        mimeType: "image/jpeg",
      });
      const other = await ctx.db.insert("referencePhotoAssets", {
        companyId: s.companyId,
        createdByUserId: s.users.owner,
        createdAt: 1,
        state: "published",
        storageId,
      });
      const foreign = await ctx.db.insert("referencePhotoAssets", {
        companyId: s.foreignCompanyId,
        createdByUserId: s.users.foreign,
        createdAt: 1,
        state: "published",
        storageId,
      });
      return { own, other, foreign };
    });
    await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, {
      sessionToken: "owner",
      definitionId: s.definitionId,
      expectedRevisionId: s.revisionId,
      content: {
        ...s.content,
        sections: s.revision.sections.map((section) => ({
          ...section,
          tasks: section.tasks.map((task) => ({
            ...task,
            referencePhotoIds: [assets.own],
          })),
        })),
      },
    });
    const id = await s.begin(),
      context = { kind: "inspection" as const, inspectionId: id };
    expect(
      await s.t.query(api.referencePhotos.urls, {
        sessionToken: "manager",
        context,
        assetIds: [assets.own],
      }),
    ).toHaveLength(1);
    for (const asset of [assets.other, assets.foreign])
      await expect(
        s.t.query(api.referencePhotos.urls, {
          sessionToken: "manager",
          context,
          assetIds: [asset],
        }),
      ).rejects.toThrow();
    await expect(
      s.t.query(api.referencePhotos.urls, {
        sessionToken: "manager",
        context: { kind: "configuration", revisionId: s.revisionId },
        assetIds: [assets.own],
      }),
    ).rejects.toThrow();
    await expect(
      s.t.query(api.referencePhotos.urls, {
        sessionToken: "worker",
        context,
        assetIds: [assets.own],
      }),
    ).rejects.toThrow();
  });
  it("rejects restricted subscription writes while retaining authorized historical reads", async () => {
    const s = await setup(),
      id = await s.begin();
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    await s.t.run((ctx) =>
      ctx.db.patch(s.companyId, {
        subscriptionStatus: "canceled",
        subscriptionIdentityState: "verified",
        subscriptionRestrictionAt: Date.now() - 86400000,
      }),
    );
    await expect(s.save(id, 0)).rejects.toThrow();
    expect(
      (
        await s.t.query(api.qualityInspections.jobView, {
          sessionToken: "manager",
          jobId: s.jobId,
        })
      ).assessment?.id,
    ).toBe(id);
    await expect(
      s.t.mutation(api.qualityInspections.setBinding, {
        sessionToken: "owner",
        jobType: "standard",
        propertyType: "residential",
        definitionId: s.definitionId,
      }),
    ).rejects.toThrow();
  });
  it("does not expose origin-company standards to accepted partner recipients", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const original = await ctx.db.insert("jobs", {
        companyId: s.foreignCompanyId,
        type: "standard",
        status: "approved",
        cleanerIds: [],
        scheduledDate: "2026-12-08",
        durationMinutes: 60,
        reworkCount: 0,
      });
      await ctx.db.patch(s.jobId, {
        sharedFromJobId: original,
        sharedFromCompanyName: "Partner",
        propertyId: undefined,
        propertySnapshot: {
          name: "Partner home",
          type: "residential",
          address: "Synthetic shared address",
        },
      });
      await ctx.db.insert("sharedJobs", {
        fromCompanyId: s.foreignCompanyId,
        toCompanyId: s.companyId,
        originalJobId: original,
        copiedJobId: s.jobId,
        status: "accepted",
        sharePackage: true,
      });
    });
    const id = await s.begin();
    await s.complete(id);
    await expect(
      s.t.query(api.qualityInspections.jobView, {
        sessionToken: "foreign",
        jobId: s.jobId,
      }),
    ).rejects.toThrow();
    await s.t.run(async (ctx) => {
      const row = await ctx.db
        .query("sharedJobs")
        .withIndex("by_copiedJobId", (q) => q.eq("copiedJobId", s.jobId))
        .unique();
      await ctx.db.patch(row!._id, { status: "rejected" });
    });
    await expect(
      s.t.query(api.qualityInspections.jobView, {
        sessionToken: "manager",
        jobId: s.jobId,
      }),
    ).rejects.toThrow();
  });
  it.each(["submitted", "approved"] as const)(
    "finalizes %s jobs without changing canonical execution or finance",
    async (status) => {
      const s = await setup(status),
        before = await s.t.run(async (ctx) => ({
          job: await ctx.db.get(s.jobId),
          form: await ctx.db.get(s.formId),
          item: await ctx.db.get(s.itemId),
        }));
      const id = await s.begin();
      await s.complete(id, status === "approved" ? "fail" : "pass");
      const after = await s.t.run(async (ctx) => ({
        job: await ctx.db.get(s.jobId),
        form: await ctx.db.get(s.formId),
        item: await ctx.db.get(s.itemId),
        inspection: await ctx.db.get(id),
        outgoing: await ctx.db.query("outgoingObligations").take(2),
      }));
      expect(after.job?.status).toBe(status);
      expect(after.job?.reworkCount).toBe(0);
      expect(after.form).toEqual(before.form);
      expect(after.item).toEqual(before.item);
      expect(after.outgoing).toEqual([]);
      expect(after.inspection?.readinessScore).toBeUndefined();
      expect(after.inspection?.formal).toMatchObject({
        state: "finalized",
        revisionId: s.revisionId,
        outcome: status === "approved" ? "failed" : "passed",
      });
      expect(after.job?.executionHistory).toEqual(before.job?.executionHistory);
    },
  );
  it.each([
    "in_progress",
    "exception_review",
    "rework_requested",
    "cancelled",
    "scheduled",
  ] as const)(
    "rejects begin and transactional finalization in %s",
    async (status) => {
      const s = await setup(),
        id = await s.begin();
      await s.save(id, 0);
      await s.save(id, 1, {
        criterionKey: s.revision.sections[0].tasks[1].key,
      });
      await s.t.run((ctx) => ctx.db.patch(s.jobId, { status }));
      await expect(s.finalize(id, 2)).rejects.toThrow("ineligible");
      await expect(s.begin()).rejects.toThrow("ineligible");
      expect((await s.t.run((ctx) => ctx.db.get(id)))?.formal?.state).toBe(
        "draft",
      );
    },
  );
  it("does not invent quality from old readiness observations or mix numeric analytics", async () => {
    const s = await setup();
    await s.t.mutation(api.mutations.inspections.submit, {
      sessionToken: "manager",
      userId: s.users.manager,
      jobId: s.jobId,
      readinessScore: 10,
      severity: "none",
    });
    expect(
      (
        await s.t.query(api.qualityInspections.jobView, {
          sessionToken: "manager",
          jobId: s.jobId,
        })
      ).assessment,
    ).toBeNull();
    await s.t.mutation(api.mutations.inspections.reopenInspection, {
      sessionToken: "owner",
      userId: s.users.owner,
      jobId: s.jobId,
    });
    const id = await s.begin();
    await s.complete(id, "fail");
    const summary = await s.t.query(api.queries.inspections.getSummary, {
      sessionToken: "manager",
      userId: s.users.manager,
      jobId: s.jobId,
    });
    expect(summary).toMatchObject({ count: 1, latestScore: 10 });
    const stats = await s.t.query(api.queries.performance.getWorkerSummary, {
      sessionToken: "owner",
      userId: s.users.owner,
      companyId: s.companyId,
      workerUserId: s.users.worker,
    });
    expect(stats.averageInspectionScore).toBe(10);
  });
  it("retains captured immutable standards after editing and archiving", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, {
      sessionToken: "owner",
      definitionId: s.definitionId,
      expectedRevisionId: s.revisionId,
      content: {
        ...s.content,
        name: "New future quality",
        sections: s.revision.sections.map((section) => ({
          ...section,
          tasks: section.tasks.map((task) => ({
            ...task,
            label: "Changed later",
          })),
        })),
      },
    });
    await s.t.mutation(api.mutations.checklistDefinitions.archive, {
      sessionToken: "owner",
      definitionId: s.definitionId,
    });
    await s.complete(id);
    const view = await s.t.query(api.qualityInspections.jobView, {
      sessionToken: "manager",
      jobId: s.jobId,
    });
    expect(view.standard?._id).toBe(s.revisionId);
    expect(view.standard?.sections[0].tasks[0].label).toBe("No residue");
  });
  it("resolves independent property copies and falls back after archiving without changing frozen work", async () => {
    const s = await setup(),
      copy = await s.t.mutation(api.qualityInspections.copyToProperty, {
        sessionToken: "owner",
        propertyId: s.propertyId,
        sourceDefinitionId: s.definitionId,
      });
    await s.t.mutation(api.qualityInspections.setBinding, {
      sessionToken: "owner",
      propertyId: s.propertyId,
      jobType: "standard",
      propertyType: "residential",
      definitionId: copy.definitionId,
    });
    const copied = (await s.t.run((ctx) => ctx.db.get(copy.revisionId)))!;
    expect(copied.sections[0].tasks[0].key).not.toBe(
      s.revision.sections[0].tasks[0].key,
    );
    expect(
      (
        await s.t.query(api.qualityInspections.jobView, {
          sessionToken: "manager",
          jobId: s.jobId,
        })
      ).standard?._id,
    ).toBe(copy.revisionId);
    await s.t.mutation(api.mutations.checklistDefinitions.archive, {
      sessionToken: "owner",
      definitionId: copy.definitionId,
    });
    expect(
      (
        await s.t.query(api.qualityInspections.jobView, {
          sessionToken: "manager",
          jobId: s.jobId,
        })
      ).standard?._id,
    ).toBe(s.revisionId);
  });
  it("validates required criteria, allowed N/A and meaningful finding details", async () => {
    const s = await setup(),
      id = await s.begin();
    await expect(s.finalize(id, 0)).rejects.toThrow("incomplete");
    await expect(
      s.save(id, 0, { outcome: "not_applicable", note: "Not present" }),
    ).rejects.toThrow("notApplicable");
    await expect(s.save(id, 0, { outcome: "fail", note: "x" })).rejects.toThrow(
      "details",
    );
    await s.save(id, 0);
    await s.save(id, 1, {
      criterionKey: s.revision.sections[0].tasks[1].key,
      outcome: "not_applicable",
      note: "No supplies included",
    });
    await s.finalize(id, 2);
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.formal?.outcome).toBe(
      "passed",
    );
  });
  it("requires separately scoped inspector photos and never completes cleaner evidence", async () => {
    const s = await setup();
    const current = s.revision;
    await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, {
      sessionToken: "owner",
      definitionId: s.definitionId,
      expectedRevisionId: s.revisionId,
      content: {
        ...s.content,
        sections: current.sections.map((section) => ({
          ...section,
          tasks: section.tasks.map((task) => ({
            ...task,
            photoRequired: true,
          })),
        })),
      },
    });
    const id = await s.begin();
    await s.save(id, 0);
    await s.save(id, 1, { criterionKey: current.sections[0].tasks[1].key });
    await expect(s.finalize(id, 2)).rejects.toThrow("photo");
    const photo = await upload(s, id, current.sections[0].tasks[0].key);
    await expect(
      s.save(id, 2, {
        criterionKey: current.sections[0].tasks[1].key,
        photos: [photo],
      }),
    ).rejects.toThrow();
    await s.save(id, 2, { photos: [photo] });
    expect(
      (await s.t.run((ctx) => ctx.db.get(s.itemId)))?.photoStorageId,
    ).toBeUndefined();
    expect(
      await s.t.query(api.qualityInspections.evidenceUrls, {
        sessionToken: "manager",
        inspectionId: id,
        criterionKey: current.sections[0].tasks[0].key,
      }),
    ).toHaveLength(1);
    await expect(
      s.t.query(api.qualityInspections.evidenceUrls, {
        sessionToken: "worker",
        inspectionId: id,
        criterionKey: current.sections[0].tasks[0].key,
      }),
    ).rejects.toThrow();
  });
  it("retries begin/finalization idempotently and prevents stale concurrent edits", async () => {
    const s = await setup(),
      ids = await Promise.all([s.begin(), s.begin()]);
    expect(ids[0]).toBe(ids[1]);
    const id = ids[0];
    const results = await Promise.allSettled([
      s.save(id, 0),
      s.save(id, 0, { criterionKey: s.revision.sections[0].tasks[1].key }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    const row = (await s.t.run((ctx) => ctx.db.get(id)))!;
    const missing = s.revision.sections[0].tasks.find(
      (task) => !row.formal!.results.some((r) => r.criterionKey === task.key),
    )!;
    await s.save(id, 1, { criterionKey: missing.key });
    const op = crypto.randomUUID();
    expect(await s.finalize(id, 2, op)).toBe(3);
    expect(await s.finalize(id, 2, op)).toBe(3);
  });
  it("requires correction reasons and retains original findings and attributable history", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.complete(id, "fail");
    await expect(s.save(id, 3)).rejects.toThrow("reason");
    await s.save(id, 3, {
      sessionToken: "second",
      reason: "Verified correction after review",
    });
    const row = (await s.t.run((ctx) => ctx.db.get(id)))!;
    expect(row.formal).toMatchObject({
      originalOutcome: "failed",
      outcome: "passed",
      version: 4,
    });
    const history = await s.t.query(api.qualityInspections.events, {
      sessionToken: "owner",
      inspectionId: id,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(history.page[0]).toMatchObject({
      actorName: "second",
      reason: "Verified correction after review",
      before: { outcome: "fail", note: "Residue remains on fixture" },
      after: { outcome: "pass" },
    });
  });
  it("does not permit another inspector to silently replace a draft finding", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.save(id, 0);
    await expect(
      s.save(id, 1, {
        sessionToken: "second",
        outcome: "fail",
        note: "Visible residue remains",
      }),
    ).rejects.toThrow("reason");
    await s.save(id, 1, {
      sessionToken: "second",
      outcome: "fail",
      note: "Visible residue remains",
      reason: "Second inspector verified residue",
    });
  });
  it.each(["worker", "unassigned", "foreign"])(
    "rejects %s inspection reads and writes",
    async (token) => {
      const s = await setup(),
        id = await s.begin();
      await expect(
        s.t.mutation(api.qualityInspections.begin, {
          sessionToken: token,
          jobId: s.jobId,
        }),
      ).rejects.toThrow();
      await expect(
        s.t.mutation(api.qualityInspections.finalize, {
          sessionToken: token,
          inspectionId: id,
          expectedVersion: 0,
          operationId: crypto.randomUUID(),
        }),
      ).rejects.toThrow();
      await expect(
        s.t.query(api.qualityInspections.jobView, {
          sessionToken: token,
          jobId: s.jobId,
        }),
      ).rejects.toThrow();
    },
  );
  it("preserves manager inspection versus configuration/approval permissions and owner self-assignment", async () => {
    const s = await setup();
    await expect(
      s.t.mutation(api.qualityInspections.begin, {
        sessionToken: "owner",
        jobId: s.jobId,
      }),
    ).rejects.toThrow("Assigned inspector");
    await expect(
      s.t.mutation(api.qualityInspections.setBinding, {
        sessionToken: "manager",
        jobType: "standard",
        propertyType: "residential",
        definitionId: s.definitionId,
      }),
    ).rejects.toThrow();
    const id = await s.begin();
    await s.complete(id);
    await expect(
      s.t.mutation(api.mutations.forms.approve, {
        sessionToken: "manager",
        userId: s.users.manager,
        formId: s.formId,
      }),
    ).rejects.toThrow();
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, {
        assignedManagerId: s.users.owner,
        inspectionCycleOpen: true,
      }),
    );
    expect(
      await s.t.mutation(api.qualityInspections.begin, {
        sessionToken: "owner",
        jobId: s.jobId,
      }),
    ).toBeTruthy();
  });
  it("permits inspector self-assessment without creating completion evidence", async () => {
    const s = await setup();
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { cleanerIds: [s.users.manager] }),
    );
    const id = await s.begin();
    await s.complete(id);
    expect((await s.t.run((ctx) => ctx.db.get(s.jobId)))?.status).toBe(
      "submitted",
    );
  });
  it("withdraws stale drafts without deleting findings and permits a new captured standard", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.save(id, 0);
    await s.t.run((ctx) =>
      ctx.db.patch(s.jobId, { status: "rework_requested" }),
    );
    await s.t.mutation(api.qualityInspections.withdraw, {
      sessionToken: "manager",
      inspectionId: id,
      expectedVersion: 1,
      operationId: crypto.randomUUID(),
      reason: "Execution reopened for correction",
    });
    expect(
      (await s.t.run((ctx) => ctx.db.get(id)))?.formal?.results,
    ).toHaveLength(1);
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.formal?.state).toBe(
      "withdrawn",
    );
    await s.t.run((ctx) => ctx.db.patch(s.jobId, { status: "submitted" }));
    expect(await s.begin()).not.toBe(id);
  });
  it("preserves reinspection history and existing authorized rework paths", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.complete(id, "fail");
    await s.t.mutation(api.mutations.forms.requestRework, {
      sessionToken: "owner",
      userId: s.users.owner,
      formId: s.formId,
      notes: "Correct the recorded quality finding",
    });
    expect((await s.t.run((ctx) => ctx.db.get(id)))?.formal?.outcome).toBe(
      "failed",
    );
    await expect(s.begin()).rejects.toThrow("ineligible");
    await s.t.run((ctx) => ctx.db.patch(s.jobId, { status: "submitted" }));
    await s.t.mutation(api.mutations.inspections.reopenInspection, {
      sessionToken: "owner",
      userId: s.users.owner,
      jobId: s.jobId,
    });
    const next = await s.begin();
    await s.complete(next);
    const history = await s.t.query(api.qualityInspections.history, {
      sessionToken: "owner",
      jobId: s.jobId,
      paginationOpts: { numItems: 5, cursor: null },
    });
    expect(history.page.map((r) => r.formal.outcome)).toEqual([
      "passed",
      "failed",
    ]);
  });
  it("rejects stale execution context, expired sessions, foreign standard binding and wrong applicability", async () => {
    const s = await setup(),
      id = await s.begin();
    await s.t.run((ctx) => ctx.db.patch(s.jobId, { type: "deep_clean" }));
    await expect(s.save(id, 0)).rejects.toThrow("contextChanged");
    await expect(
      s.t.mutation(api.qualityInspections.setBinding, {
        sessionToken: "foreign",
        jobType: "standard",
        propertyType: "residential",
        definitionId: s.definitionId,
      }),
    ).rejects.toThrow();
    await expect(
      s.t.mutation(api.qualityInspections.setBinding, {
        sessionToken: "owner",
        jobType: "turnover",
        propertyType: "residential",
        definitionId: s.definitionId,
      }),
    ).rejects.toThrow();
    await s.t.run(async (ctx) => {
      const tokenHash = await hashTokenForLookup("manager");
      const session = await ctx.db
        .query("authSessions")
        .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
        .first();
      if (session) await ctx.db.patch(session._id, { expiresAt: 0 });
    });
    await expect(s.begin()).rejects.toThrow();
  });
});

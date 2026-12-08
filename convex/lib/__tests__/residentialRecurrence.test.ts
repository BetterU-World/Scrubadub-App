import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
  civilDate,
  localToday,
  plusDays,
  residentialDates,
} from "../residentialDates";
import { readCapturedRequirements } from "../executionRequirements";
import { ensureJobExecutionForm } from "../jobExecutionForm";
const modules = import.meta.glob("../../**/*.ts");
const NOW = Date.parse("2030-01-07T12:00:00Z");
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const company = await ctx.db.insert("companies", {
      name: "Homes",
      timezone: "America/New_York",
      subscriptionStatus: "active",
    });
    const foreign = await ctx.db.insert("companies", {
      name: "Other",
      timezone: "UTC",
      subscriptionStatus: "active",
    });
    const users = {} as Record<string, Id<"users">>;
    for (const name of ["owner", "manager", "limited", "worker", "foreign"]) {
      const id = await ctx.db.insert("users", {
        companyId: name === "foreign" ? foreign : company,
        name,
        email: "",
        passwordHash: "unused",
        status: "active",
        role:
          name === "worker"
            ? "cleaner"
            : name === "manager" || name === "limited"
              ? "manager"
              : "owner",
        canManageSchedule: name === "manager",
        canCreateJobs: name === "manager",
        canAssignCleaners: name === "manager",
        canManageBusinessConfiguration: name === "manager",
      });
      users[name] = id;
      await ctx.db.insert("authSessions", {
        principalType: "staff",
        userId: id,
        version: 1,
        tokenHash: createHash("sha256")
          .update(name + process.env.TOKEN_PEPPER)
          .digest("hex"),
        createdAt: NOW,
        lastUsedAt: NOW,
        expiresAt: Date.now() + 86400000,
        idleExpiresAt: Date.now() + 86400000,
      });
    }
    const client = await ctx.db.insert("clientRelationships", {
      companyId: company,
      displayName: "Home client",
      clientType: "residential",
      status: "active",
      createdAt: NOW,
      updatedAt: NOW,
    });
    const property = await ctx.db.insert("properties", {
      companyId: company,
      clientRelationshipId: client,
      name: "Home",
      address: "1 Home",
      type: "residential",
      active: true,
      amenities: [],
    });
    const foreignProperty = await ctx.db.insert("properties", {
      companyId: foreign,
      name: "Other",
      address: "Other",
      type: "residential",
      active: true,
      amenities: [],
    });
    const addOn = await ctx.db.insert("companyAddOns", {
      companyId: company,
      name: "Oven",
      pricingMethod: "flat",
      priceCents: 1000,
      isActive: true,
      isPublic: true,
      displayOrder: 1,
      createdByUserId: users.owner,
      createdAt: NOW,
      updatedAt: NOW,
    });
    return {
      company,
      foreign,
      users,
      client,
      property,
      foreignProperty,
      addOn,
    };
  });
  const auth = (name = "owner") => ({ sessionToken: name });
  const settings = {
    propertyId: ids.property,
    type: "standard" as const,
    frequency: "weekly" as const,
    intervalWeeks: 1,
    daysOfWeek: [1],
    startDate: "2030-01-07",
    startTime: "09:00",
    durationMinutes: 120,
    cleanerIds: [ids.users.worker],
    addOns: [] as { addOnId: Id<"companyAddOns">; quantity: number }[],
  };
  const save = (change = {}, name = "owner") =>
    t.mutation(api.residentialSchedules.save, {
      ...auth(name),
      settings: { ...settings, ...change },
    });
  const generate = (
    scheduleId: Id<"residentialSchedules">,
    startDate = "2030-01-07",
    endDate = startDate,
    name = "owner",
  ) =>
    t.mutation(api.residentialSchedules.generate, {
      ...auth(name),
      scheduleId,
      startDate,
      endDate,
    });
  const rows = () =>
    t.run(async (ctx) => ({
      jobs: await ctx.db.query("jobs").collect(),
      occurrences: await ctx.db.query("residentialOccurrences").collect(),
      snapshots: await ctx.db.query("jobExecutionSnapshots").collect(),
    }));
  const status = async (
    scheduleId: Id<"residentialSchedules">,
    status: "active" | "paused" | "ended",
  ) => {
    const row = await t.run((ctx) => ctx.db.get(scheduleId));
    return t.mutation(api.residentialSchedules.setStatus, {
      ...auth(),
      scheduleId,
      expectedRevision: row!.revision,
      status,
    });
  };
  return { t, ...ids, auth, settings, save, generate, rows, status };
}
const rule = {
  frequency: "weekly" as const,
  intervalWeeks: 1,
  daysOfWeek: [1],
  startDate: "2030-01-07",
};
describe("residential civil recurrence", () => {
  it.each([1, 2, 4, 12])(
    "anchors every %s weeks without changing calendar months",
    (intervalWeeks) => {
      expect(
        residentialDates(
          { ...rule, intervalWeeks },
          "2030-01-07",
          "2030-01-20",
        ),
      ).toEqual(
        intervalWeeks === 1 ? ["2030-01-07", "2030-01-14"] : ["2030-01-07"],
      );
      expect(
        residentialDates(
          { ...rule, intervalWeeks },
          plusDays(rule.startDate, 7 * intervalWeeks),
          plusDays(rule.startDate, 7 * intervalWeeks),
        ),
      ).toHaveLength(1);
    },
  );
  it("anchors selected weekdays in rolling start-date weeks and respects inclusive bounds", () => {
    expect(
      residentialDates(
        {
          ...rule,
          startDate: "2030-01-09",
          intervalWeeks: 2,
          daysOfWeek: [1, 3],
          endDate: "2030-01-14",
        },
        "2030-01-07",
        "2030-01-20",
      ),
    ).toEqual(["2030-01-09", "2030-01-14"]);
  });
  it("skips missing month days and supports leap February", () => {
    const monthly = {
      ...rule,
      frequency: "monthly" as const,
      startDate: "2032-01-31",
    };
    expect(residentialDates(monthly, "2032-02-20", "2032-03-04")).toEqual([]);
    expect(
      residentialDates(
        { ...monthly, startDate: "2032-01-29" },
        "2032-02-20",
        "2032-03-04",
      ),
    ).toEqual(["2032-02-29"]);
    expect(
      residentialDates(
        { ...monthly, startDate: "2031-01-29" },
        "2031-02-20",
        "2031-03-04",
      ),
    ).toEqual([]);
  });
  it("uses timezone-local dates at UTC boundaries and across both DST transitions", () => {
    expect(
      localToday("America/Los_Angeles", Date.parse("2030-01-07T01:00Z")),
    ).toBe("2030-01-06");
    expect(
      localToday("Pacific/Auckland", Date.parse("2030-01-07T12:00Z")),
    ).toBe("2030-01-08");
    for (const startDate of ["2030-03-03", "2030-10-27"]) {
      const dates = residentialDates(
        { ...rule, startDate, daysOfWeek: [0] },
        startDate,
        plusDays(startDate, 13),
      );
      expect(dates).toEqual([startDate, plusDays(startDate, 7)]);
    }
  });
  it.each(["2030-02-30", "2029-02-29", "2030-13-01", "bad"])(
    "rejects invalid civil date %s",
    (date) => expect(() => civilDate(date)).toThrow(),
  );
});
describe("registered residential schedule handlers", () => {
  it("permanently consumes Monday after actual reschedule and cancellation, including edits and pause/resume", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id);
    const before = (await s.rows()).jobs[0];
    expect(before).toMatchObject({
      residentialScheduleId: id,
      originalOccurrenceDate: "2030-01-07",
      clientRelationshipId: s.client,
    });
    expect(before.executionSnapshotId).toBeTruthy();
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth("manager"),
      jobId: before._id,
      scheduledDate: "2030-01-08",
      expectedScheduleRevision: 0,
    });
    expect(await s.generate(id)).toEqual({ createdCount: 0, skippedCount: 1 });
    await s.t.mutation(api.mutations.jobs.cancel, {
      ...s.auth("manager"),
      jobId: before._id,
      reason: "client_cancelled",
    });
    await s.status(id, "paused");
    await expect(s.generate(id)).rejects.toThrow("inactive");
    await s.status(id, "active");
    const row = await s.t.run((ctx) => ctx.db.get(id));
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: row!.revision,
      settings: { ...s.settings, startTime: "10:00" },
    });
    expect(await s.generate(id)).toEqual({ createdCount: 0, skippedCount: 1 });
    const state = await s.rows();
    expect(state.jobs).toHaveLength(1);
    expect(state.jobs[0]).toMatchObject({
      scheduledDate: "2030-01-08",
      originalOccurrenceDate: "2030-01-07",
      status: "cancelled",
      executionSnapshotId: before.executionSnapshotId,
    });
    expect(state.occurrences).toHaveLength(1);
    expect(state.occurrences[0]).toMatchObject({
      originalDate: "2030-01-07",
      jobId: before._id,
      status: "cancelled",
    });
    expect(
      (
        await s.t.query(api.residentialSchedules.occurrences, {
          ...s.auth(),
          scheduleId: id,
          paginationOpts: { cursor: null, numItems: 10 },
        })
      ).page[0],
    ).toMatchObject({
      originalDate: "2030-01-07",
      scheduledDate: "2030-01-08",
      status: "cancelled",
    });
  });
  it("keeps concurrent/retried generation idempotent and never deduplicates independent sources or schedules", async () => {
    const s = await setup(),
      id = await s.save();
    await s.t.mutation(api.mutations.jobs.create, {
      ...s.auth(),
      companyId: s.company,
      propertyId: s.property,
      cleanerIds: [],
      type: "standard",
      scheduledDate: "2030-01-07",
      durationMinutes: 60,
    });
    await Promise.all([s.generate(id), s.generate(id), s.generate(id)]);
    await s.generate(id);
    const second = await s.save();
    await s.generate(second);
    const state = await s.rows();
    expect(state.jobs).toHaveLength(3);
    expect(state.occurrences).toHaveLength(2);
    expect(new Set(state.occurrences.map((o) => o.jobId)).size).toBe(2);
  });
  it("generates selected weekdays, biweekly, monthly and inclusive end dates through real mutations", async () => {
    const s = await setup();
    const weekly = await s.save({ daysOfWeek: [1, 3], endDate: "2030-01-09" });
    expect(
      (await s.generate(weekly, "2030-01-07", "2030-01-20")).createdCount,
    ).toBe(2);
    const biweekly = await s.save({ intervalWeeks: 2 });
    expect(
      (await s.generate(biweekly, "2030-01-07", "2030-01-20")).createdCount,
    ).toBe(1);
    const monthly = await s.save({
      frequency: "monthly",
      startDate: "2030-01-31",
    });
    expect(
      (await s.generate(monthly, "2030-02-20", "2030-03-05")).createdCount,
    ).toBe(0);
    expect(
      (await s.generate(monthly, "2030-03-24", "2030-04-06")).createdCount,
    ).toBe(1);
  });
  it("bounds generation and never creates past jobs; ended schedules cannot resume", async () => {
    const s = await setup(),
      id = await s.save();
    for (const [start, end] of [
      ["2030-01-06", "2030-01-07"],
      ["2030-01-07", "2030-01-21"],
      ["2030-04-07", "2030-04-08"],
    ])
      await expect(s.generate(id, start, end)).rejects.toThrow("window");
    await s.status(id, "ended");
    await expect(s.status(id, "active")).rejects.toThrow("stale");
    expect((await s.rows()).jobs).toEqual([]);
  });
  it("automatic preparation is bounded, retries failures, and does not backfill a missed window", async () => {
    const s = await setup(),
      id = await s.save({
        startDate: "2029-12-01",
        daysOfWeek: [1, 2, 3, 4, 5, 6, 0],
      });
    await s.t.mutation(internal.residentialSchedules.tick, { scheduleId: id });
    expect((await s.rows()).jobs).toHaveLength(14);
    await s.t.mutation(internal.residentialSchedules.tick, { scheduleId: id });
    expect((await s.rows()).jobs).toHaveLength(14);
    const other = await s.save();
    await s.t.run((ctx) => ctx.db.patch(s.property, { active: false }));
    await s.t.mutation(internal.residentialSchedules.tick, {
      scheduleId: other,
    });
    expect(await s.t.run((ctx) => ctx.db.get(other))).toMatchObject({
      generationError: "generationFailed",
    });
    expect((await s.rows()).jobs).toHaveLength(14);
  });
  it.each(["limited", "worker", "foreign"])(
    "rejects %s schedule operations and tenant leaks",
    async (name) => {
      const s = await setup(),
        id = await s.save();
      await expect(s.save({}, name)).rejects.toThrow();
      await expect(
        s.generate(id, "2030-01-07", "2030-01-07", name),
      ).rejects.toThrow();
      if (name !== "foreign")
        await expect(
          s.t.query(api.residentialSchedules.list, {
            ...s.auth(name),
            paginationOpts: { cursor: null, numItems: 10 },
          }),
        ).rejects.toThrow();
      else
        expect(
          (
            await s.t.query(api.residentialSchedules.list, {
              ...s.auth(name),
              paginationOpts: { cursor: null, numItems: 10 },
            })
          ).page,
        ).toEqual([]);
    },
  );
  it("allows delegated scheduling manager without granting configuration or finance; validates property/client/assignment and subscription", async () => {
    const s = await setup();
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canManageBusinessConfiguration: false }),
    );
    const id = await s.save({}, "manager");
    expect(
      (await s.generate(id, "2030-01-07", "2030-01-07", "manager"))
        .createdCount,
    ).toBe(1);
    await expect(s.save({ propertyId: s.foreignProperty })).rejects.toThrow(
      "property",
    );
    await expect(s.save({ cleanerIds: [s.users.foreign] })).rejects.toThrow();
    await s.t.run((ctx) =>
      ctx.db.patch(s.client, { status: "inactive" as any }),
    );
    await expect(s.save()).rejects.toThrow("client");
    await s.t.run((ctx) => ctx.db.patch(s.client, { status: "active" }));
    await s.t.run((ctx) =>
      ctx.db.patch(s.company, { subscriptionStatus: "canceled" }),
    );
    await expect(s.save()).rejects.toThrow();
    await expect(s.generate(id)).rejects.toThrow();
  });
  it("pins future settings revision and preserves generated jobs and forms", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id);
    const job = (await s.rows()).jobs[0];
    const formId = await s.t.run((ctx) =>
      ensureJobExecutionForm(ctx, job, s.users.worker),
    );
    const before = await s.rows();
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: 1,
      settings: { ...s.settings, startTime: "11:00", cleanerIds: [] },
    });
    await expect(
      s.t.mutation(api.residentialSchedules.save, {
        ...s.auth(),
        scheduleId: id,
        expectedRevision: 1,
        settings: s.settings,
      }),
    ).rejects.toThrow("stale");
    expect(await s.rows()).toEqual(before);
    expect(await s.t.run((ctx) => ctx.db.get(formId))).toBeTruthy();
    await s.generate(id, "2030-01-14");
    expect((await s.rows()).jobs[1]).toMatchObject({
      startTime: "11:00",
      cleanerIds: [],
    });
  });
  it("captures property and company revisions plus every-job add-ons, without financial or form/evidence changes", async () => {
    const s = await setup();
    const content = {
      name: "Home work",
      purpose: "execution" as const,
      applicability: {
        jobTypes: ["standard" as const],
        propertyTypes: ["residential" as const],
      },
      sections: [
        {
          key: null,
          label: "Work",
          tasks: [
            {
              key: null,
              label: "Base task",
              completionRequired: true,
              photoRequired: false,
              notesAllowed: true,
            },
          ],
        },
      ],
    };
    const created = await s.t.mutation(
      api.mutations.checklistDefinitions.create,
      { ...s.auth(), content },
    );
    await s.t.mutation(api.mutations.checklistDefinitions.setDefault, {
      ...s.auth(),
      definitionId: created.definitionId,
      jobType: "standard",
      propertyType: "residential",
    });
    await s.t.mutation(api.addOnChecklists.save, {
      ...s.auth(),
      addOnId: s.addOn,
      expectedDefinitionId: null,
      expectedRevisionId: null,
      content: {
        ...content,
        purpose: "add_on",
        sections: [
          {
            ...content.sections[0],
            tasks: [
              {
                ...content.sections[0].tasks[0],
                label: "Oven task",
                photoRequired: true,
              },
            ],
          },
        ],
      },
    });
    const id = await s.save({ addOns: [{ addOnId: s.addOn, quantity: 10 }] });
    await s.generate(id);
    const first = (await s.rows()).jobs[0];
    const capture = () =>
      s.t.run((ctx) => readCapturedRequirements(ctx, first));
    const frozen = await capture();
    expect(frozen?.snapshot.source).toBe("company");
    expect(
      frozen?.sections.flatMap((s) => s.tasks.map((t) => t.label)),
    ).toEqual(["Base task", "Oven task"]);
    expect(frozen?.sections.at(-1)?.addOn?.quantity).toBe(10);
    await s.t.mutation(api.propertyStandards.customize, {
      ...s.auth(),
      propertyId: s.property,
      jobType: "standard",
    });
    await s.generate(id, "2030-01-14");
    const next = (await s.rows()).jobs[1];
    expect(
      (await s.t.run((ctx) => readCapturedRequirements(ctx, next)))?.snapshot
        .source,
    ).toBe("property");
    expect(await capture()).toEqual(frozen);
    await s.t.run(async (ctx) => {
      await ctx.db.patch(first._id, { status: "confirmed" });
      await ctx.db.insert("workerProfiles", {
        companyId: s.company,
        userId: s.users.worker,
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
    await s.t.mutation(api.mutations.jobs.startJob, {
      ...s.auth("worker"),
      jobId: first._id,
    });
    const formId = await s.t.run(async (ctx) =>
      ensureJobExecutionForm(
        ctx,
        (await ctx.db.get(first._id))!,
        s.users.worker,
      ),
    );
    const items = await s.t.run((ctx) =>
      ctx.db
        .query("formItems")
        .withIndex("by_formId", (q) => q.eq("formId", formId))
        .collect(),
    );
    for (const item of items)
      await s.t.mutation(api.mutations.forms.confirmSection, {
        ...s.auth("worker"),
        formId,
        section: item.section,
        sectionKey: item.sectionKey,
      });
    await expect(
      s.t.mutation(api.mutations.forms.submit, {
        ...s.auth("worker"),
        formId,
        performedWorkerIds: [s.users.worker],
      }),
    ).rejects.toThrow(/photo/i);
    const state = await s.rows();
    expect(
      state.jobs.every(
        (j) => j.customerChargeCents === undefined && !j.commercialAccountId,
      ),
    ).toBe(true);
    expect(
      await s.t.run((ctx) => ctx.db.query("servicePriceOffers").collect()),
    ).toEqual([]);
  });
  it("rolls back jobs, captures, notifications and ledger when a later occurrence fails", async () => {
    const s = await setup(),
      id = await s.save({ daysOfWeek: [1, 2] });
    // Database fault after the first job has been inserted exercises the registered mutation transaction.
    const { generate } = await import("../../residentialSchedules");
    const before = await s.rows();
    let insertCount = 0;
    await expect(
      s.t.run(async (ctx) => {
        const original = ctx.db.insert.bind(ctx.db);
        const fault = new Proxy(ctx.db, {
          get(target, key) {
            if (key === "insert")
              return async (table: string, value: any) => {
                if (table === "residentialOccurrences" && ++insertCount === 2)
                  throw new Error("injected second occurrence failure");
                return (original as any)(table, value);
              };
            const value = (target as any)[key];
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
        await (generate as any)._handler(
          { ...ctx, db: fault },
          {
            ...s.auth(),
            scheduleId: id,
            startDate: "2030-01-07",
            endDate: "2030-01-08",
          },
        );
      }),
    ).rejects.toThrow("injected");
    expect(await s.rows()).toEqual(before);
  });
  it.each([
    { intervalWeeks: 0 },
    { daysOfWeek: [] },
    { daysOfWeek: [1, 1] },
    { startDate: "2030-02-30" },
    { durationMinutes: 0 },
    { startTime: "25:00" },
    {
      addOns: Array.from({ length: 11 }, () => ({ addOnId: "", quantity: 1 })),
    },
  ])("rejects invalid settings %j", async (change) => {
    const s = await setup();
    await expect(s.save(change)).rejects.toThrow();
  });
});

it("retains configuration photo membership and explicit eligible refresh on generated future jobs", async () => {
  const s = await setup();
  const issued = await s.t.mutation(api.referencePhotos.begin, {
    ...s.auth(),
    mimeType: "image/png",
  });
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const storageId = await s.t.run(async (ctx) => {
    const id = await ctx.storage.store(
      new Blob([png], { type: issued.contentType }),
    );
    await ctx.db.patch(id, { contentType: issued.contentType });
    return id;
  });
  await s.t.mutation(api.referencePhotos.finish, {
    ...s.auth(),
    assetId: issued.assetId,
    intentId: issued.intentId,
    storageId,
  });
  const content = {
    name: "Reference standard",
    purpose: "execution" as const,
    applicability: {
      jobTypes: ["standard" as const],
      propertyTypes: ["residential" as const],
    },
    sections: [
      {
        key: null,
        label: "Work",
        tasks: [
          {
            key: null,
            label: "Original",
            completionRequired: true,
            photoRequired: false,
            notesAllowed: true,
            referencePhotoIds: [issued.assetId],
          },
        ],
      },
    ],
  };
  const created = await s.t.mutation(
    api.mutations.checklistDefinitions.create,
    { ...s.auth(), content },
  );
  await s.t.mutation(api.mutations.checklistDefinitions.setDefault, {
    ...s.auth(),
    definitionId: created.definitionId,
    jobType: "standard",
    propertyType: "residential",
  });
  const id = await s.save();
  await s.generate(id, "2030-01-14");
  const first = (await s.rows()).jobs[0];
  expect(
    await s.t.query(api.referencePhotos.urls, {
      ...s.auth(),
      assetIds: [issued.assetId],
      context: { kind: "job", jobId: first._id },
    }),
  ).toHaveLength(1);
  await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, {
    ...s.auth(),
    definitionId: created.definitionId,
    expectedRevisionId: created.revisionId,
    content: {
      ...content,
      sections: [
        {
          ...content.sections[0],
          tasks: [{ ...content.sections[0].tasks[0], label: "Updated" }],
        },
      ],
    },
  });
  expect(
    (await s.t.run((ctx) => readCapturedRequirements(ctx, first)))?.sections[0]
      .tasks[0].label,
  ).toBe("Original");
  const preview = await s.t.query(api.jobRequirements.previewRefresh, {
    ...s.auth(),
    jobId: first._id,
    refreshMinute: Math.floor(Date.now() / 60000),
  });
  expect(preview.differs).toBe(true);
  await s.t.mutation(api.jobRequirements.refresh, {
    ...s.auth(),
    jobId: first._id,
    expectedSnapshotId: first.executionSnapshotId!,
    expectedApplicableVersion: preview.applicable!.version,
    requestId: "residential-refresh-0001",
  });
  const refreshed = await s.t.run(async (ctx) =>
    readCapturedRequirements(ctx, (await ctx.db.get(first._id))!),
  );
  expect(refreshed?.sections[0].tasks[0].label).toBe("Updated");
});
it.each(["2030-03-03", "2030-10-27"])(
  "generates ordinary wall-time jobs through the DST window anchored %s",
  async (startDate) => {
    vi.setSystemTime(Date.parse(startDate + "T12:00:00Z"));
    const s = await setup(),
      id = await s.save({ startDate, daysOfWeek: [0] });
    await s.generate(id, startDate, plusDays(startDate, 13));
    const jobs = (await s.rows()).jobs;
    expect(jobs.map((j) => j.scheduledDate)).toEqual([
      startDate,
      plusDays(startDate, 7),
    ]);
    expect(jobs.map((j) => j.startTime)).toEqual(["09:00", "09:00"]);
  },
);
it("validates current assignees on each batch and honors assignment capability without broadening it", async () => {
  const s = await setup(),
    id = await s.save();
  await s.t.run((ctx) => ctx.db.patch(s.users.worker, { status: "inactive" }));
  await expect(s.generate(id)).rejects.toThrow();
  expect((await s.rows()).occurrences).toEqual([]);
  await s.t.run((ctx) =>
    ctx.db.patch(s.users.manager, { canAssignCleaners: false }),
  );
  await expect(s.save({}, "manager")).rejects.toThrow("assignment");
  expect(await s.save({ cleanerIds: [] }, "manager")).toBeTruthy();
});

it("requires deliberate future-setting saves after a property client or company timezone changes", async () => {
  const s = await setup(),
    id = await s.save();
  await s.t.run((ctx) =>
    ctx.db.patch(s.property, { clientRelationshipId: undefined }),
  );
  await expect(s.generate(id)).rejects.toThrow("client");
  await s.t.mutation(api.residentialSchedules.save, {
    ...s.auth(),
    scheduleId: id,
    expectedRevision: 1,
    settings: s.settings,
  });
  await s.generate(id);
  await s.t.run((ctx) =>
    ctx.db.patch(s.company, { timezone: "Pacific/Auckland" }),
  );
  await expect(s.generate(id, "2030-01-14")).rejects.toThrow("timezone");
  await s.t.mutation(api.residentialSchedules.save, {
    ...s.auth(),
    scheduleId: id,
    expectedRevision: 2,
    settings: s.settings,
  });
  expect((await s.generate(id, "2030-01-14")).createdCount).toBe(1);
  expect((await s.rows()).jobs[0].clientRelationshipId).toBeUndefined();
});
it("dispatches only a bounded due active schedule batch and respects paused/ended parents", async () => {
  const s = await setup();
  for (let n = 0; n < 12; n++) await s.save();
  const first = await s.t.run((ctx) =>
    ctx.db.query("residentialSchedules").first(),
  );
  await s.status(first!._id, "paused");
  const count = () =>
    s.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  const before = (await count()).length;
  await s.t.mutation(internal.residentialSchedules.dispatch, {});
  expect((await count()).length - before).toBe(10);
  await s.t.mutation(internal.residentialSchedules.generateDue, {
    scheduleId: first!._id,
  });
  expect((await s.rows()).jobs).toEqual([]);
});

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
import { slotOrdinal } from "../recurrenceEpochs";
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

const content = (label: string, photo = false) => ({
  name: label,
  purpose: "add_on" as const,
  applicability: {
    jobTypes: ["standard" as const],
    propertyTypes: ["residential" as const],
  },
  sections: [
    {
      key: null,
      label,
      tasks: [
        {
          key: null,
          label,
          completionRequired: true,
          photoRequired: photo,
          notesAllowed: true,
        },
      ],
    },
  ],
});
async function configure(
  s: Awaited<ReturnType<typeof setup>>,
  scheduleId: Id<"residentialSchedules">,
  change: any = {},
) {
  return s.t.mutation(api.periodicRules.save, {
    ...s.auth(),
    scheduleId,
    expectedRevisionId: null,
    name: "Periodic work",
    cadence: "nth",
    every: 4,
    enabled: true,
    effectiveDate: "2030-01-07",
    slots: [{ key: null, name: "Fans", content: content("Fans", true) }],
    ...change,
    ...(change.slots
      ? {
          slots: change.slots.map(({ key, name, content }: any) => ({
            key,
            name,
            content,
          })),
        }
      : {}),
  });
}
async function captures(s: Awaited<ReturnType<typeof setup>>) {
  return s.t.run(async (ctx) =>
    Promise.all(
      (await ctx.db.query("jobs").collect()).map(async (job) => ({
        job,
        captured: await readCapturedRequirements(ctx, job),
      })),
    ),
  );
}
const labels = (row: Awaited<ReturnType<typeof captures>>[number]) =>
  row
    .captured!.sections.filter((s) => s.periodic)
    .flatMap((s) => s.tasks.map((t) => t.label));
describe("immutable periodic scheduled slots", () => {
  it("restarts weekly → biweekly after three slots, keeps prior epoch and never duplicates overlaps", async () => {
    const s = await setup(),
      id = await s.save();
    await configure(s, id);
    for (const date of ["2030-01-07", "2030-01-14", "2030-01-21"])
      await s.generate(id, date);
    const old = await captures(s);
    expect(old.map((r) => r.job.residentialSlot)).toEqual([1, 2, 3]);
    const parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: parent.revision,
      settings: { ...s.settings, intervalWeeks: 2 },
    });
    await s.generate(id, "2030-02-04");
    let rows = await captures(s);
    expect(rows[3].job.residentialSlot).toBe(1);
    expect(rows[3].job.residentialEpochId).not.toBe(
      rows[0].job.residentialEpochId,
    );
    expect(labels(rows[3])).toEqual([]);
    expect(rows.slice(0, 3)).toEqual(old);
    await s.generate(id, "2030-01-21");
    expect(await captures(s)).toHaveLength(4);
    await s.generate(id, "2030-03-18");
    rows = await captures(s);
    expect(rows.at(-1)!.job.residentialSlot).toBe(4);
    expect(labels(rows.at(-1)!)).toEqual(["Fans"]);
  });
  it("counts planned slots through missed/paused dates, assignment edits, retries and out-of-order generation", async () => {
    const s = await setup(),
      id = await s.save();
    await configure(s, id);
    await s.status(id, "paused");
    await s.status(id, "active");
    const parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
    const epoch = parent.currentEpochId;
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: parent.revision,
      settings: { ...s.settings, cleanerIds: [], notes: "Same cadence" },
    });
    expect((await s.t.run((ctx) => ctx.db.get(id)))!.currentEpochId).toBe(
      epoch,
    );
    await Promise.all([
      s.generate(id, "2030-01-28"),
      s.generate(id, "2030-01-28"),
    ]);
    await s.generate(id, "2030-01-07");
    const rows = await captures(s);
    expect(rows).toHaveLength(2);
    expect(rows[0].job.residentialSlot).toBe(4);
    expect(labels(rows[0])).toEqual(["Fans"]);
    expect(rows[1].job.residentialSlot).toBe(1);
    expect(labels(rows[1])).toEqual([]);
  });
  it("preserves actual reschedule/cancel identity and consumes monthly claims across epoch changes", async () => {
    const s = await setup(),
      id = await s.save();
    const ruleId = await configure(s, id, { cadence: "monthly", every: 1 });
    await s.generate(id);
    let rows = await captures(s);
    expect(labels(rows[0])).toEqual(["Fans"]);
    const original = rows[0].job;
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth(),
      jobId: original._id,
      scheduledDate: "2030-02-01",
      expectedScheduleRevision: 0,
    });
    await s.t.mutation(api.mutations.jobs.cancel, {
      ...s.auth(),
      jobId: original._id,
      reason: "client_cancelled",
    });
    const parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: parent.revision,
      settings: { ...s.settings, daysOfWeek: [3] },
    });
    await s.generate(id, "2030-01-09");
    await s.generate(id, "2030-01-16");
    await s.generate(id, "2030-02-06");
    rows = await captures(s);
    expect(rows[0].job).toMatchObject({
      status: "cancelled",
      originalOccurrenceDate: "2030-01-07",
      residentialEpochId: original.residentialEpochId,
      residentialSlot: original.residentialSlot,
    });
    expect(labels(rows[1])).toEqual([]);
    expect(labels(rows[2])).toEqual([]);
    expect(labels(rows[3])).toEqual(["Fans"]);
    await s.generate(id);
    expect(await captures(s)).toHaveLength(4);
    const claims = await s.t.run((ctx) =>
      ctx.db
        .query("periodicMonthClaims")
        .withIndex("by_ruleId_month", (q) => q.eq("ruleId", ruleId))
        .collect(),
    );
    expect(claims.map((c) => c.month)).toEqual(["2030-01", "2030-02"]);
  });
  it("rotates stable named sections and freezes old versions during edits/disable", async () => {
    const s = await setup(),
      id = await s.save();
    const ruleId = await configure(s, id, {
      cadence: "rotation",
      every: 1,
      slots: [
        { key: null, name: "Fans", content: content("Fans") },
        { key: null, name: "Vents", content: content("Vents") },
      ],
    });
    await s.generate(id, "2030-01-07", "2030-01-20");
    let rows = await captures(s);
    expect(rows.map(labels)).toEqual([["Fans"], ["Vents"]]);
    const frozen = rows;
    const [current] = await s.t.query(api.periodicRules.list, {
      ...s.auth(),
      scheduleId: id,
    });
    await configure(s, id, {
      ruleId,
      expectedRevisionId: current.revisionId,
      cadence: "rotation",
      every: 1,
      slots: current.slots.map((slot) => ({
        ...slot,
        content: {
          ...slot.content,
          sections: slot.content.sections.map((section) => ({
            ...section,
            tasks: section.tasks.map((t) => ({
              ...t,
              label: t.label + " updated",
            })),
          })),
        },
      })),
    });
    await s.generate(id, "2030-01-21");
    rows = await captures(s);
    expect(rows.slice(0, 2)).toEqual(frozen);
    expect(labels(rows[2])).toEqual(["Fans updated"]);
    const [latest] = await s.t.query(api.periodicRules.list, {
      ...s.auth(),
      scheduleId: id,
    });
    await configure(s, id, {
      ruleId,
      expectedRevisionId: latest.revisionId,
      cadence: "rotation",
      every: 1,
      slots: latest.slots,
      enabled: false,
    });
    await s.generate(id, "2030-01-28");
    expect(labels((await captures(s))[3])).toEqual([]);
    expect((await captures(s)).slice(0, 3)).toEqual(rows);
  });
  it("protects stale rule edits and owner/manager/tenant/configuration/subscription boundaries", async () => {
    const s = await setup(),
      id = await s.save();
    const ruleId = await configure(s, id);
    for (const actor of ["limited", "worker", "foreign"])
      await expect(configure(s, id, { ...s.auth(actor) })).rejects.toThrow();
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canManageBusinessConfiguration: false }),
    );
    await expect(configure(s, id, { ...s.auth("manager") })).rejects.toThrow();
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canManageBusinessConfiguration: true }),
    );
    expect(
      await configure(s, id, { ...s.auth("manager"), name: "Manager rule" }),
    ).toBeTruthy();
    await expect(
      configure(s, id, { ruleId, expectedRevisionId: null }),
    ).rejects.toThrow("stale");
    await s.t.run((ctx) =>
      ctx.db.patch(s.company, { subscriptionStatus: "canceled" }),
    );
    await expect(configure(s, id)).rejects.toThrow();
  });
  it("keeps ordinary recurrence and one-time jobs free of inferred periodic work", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id);
    const before = await captures(s);
    expect(before[0].job.residentialEpochId).toBeUndefined();
    await configure(s, id, { cadence: "nth", every: 1 });
    const job = await s.t.mutation(api.mutations.jobs.create, {
      ...s.auth(),
      companyId: s.company,
      propertyId: s.property,
      cleanerIds: [],
      type: "standard",
      scheduledDate: "2030-01-14",
      durationMinutes: 60,
    });
    const rows = await captures(s);
    expect(rows[0]).toEqual(before[0]);
    expect(labels(rows.find((r) => r.job._id === job)!)).toEqual([]);
    expect(
      (await s.t.run((ctx) => ctx.db.get(id)))!.currentEpochId,
    ).toBeTruthy();
  });
  it("handles selected days, biweekly, monthly short months/leap years with arithmetic ordinals", async () => {
    const s = await setup(),
      id = await s.save({ daysOfWeek: [1, 3], intervalWeeks: 2 });
    await configure(s, id, {
      cadence: "rotation",
      every: 1,
      slots: [
        { key: null, name: "A", content: content("A") },
        { key: null, name: "B", content: content("B") },
      ],
    });
    await s.generate(id, "2030-01-21", "2030-02-03");
    expect((await captures(s)).map((r) => r.job.residentialSlot)).toEqual([
      3, 4,
    ]);
    for (const [startDate, date, expected] of [
      ["2032-01-31", "2032-03-31", 2],
      ["2032-01-29", "2032-02-29", 2],
      ["2031-01-29", "2031-03-29", 2],
      ["2000-01-01", "2030-01-01", 361],
    ] as const)
      expect(
        slotOrdinal(
          {
            frequency: "monthly",
            intervalWeeks: 1,
            daysOfWeek: [],
            startDate,
            firstDate: startDate,
          },
          date,
        ),
      ).toBe(expected);
  });
  it("refreshes deliberately with the saved epoch and current content, never the new parent phase", async () => {
    const s = await setup(),
      id = await s.save();
    const ruleId = await configure(s, id, { cadence: "nth", every: 1 });
    await s.generate(id, "2030-01-14");
    const first = (await captures(s))[0];
    const [current] = await s.t.query(api.periodicRules.list, {
      ...s.auth(),
      scheduleId: id,
    });
    await configure(s, id, {
      ruleId,
      expectedRevisionId: current.revisionId,
      cadence: "nth",
      every: 1,
      slots: current.slots.map((slot) => ({
        ...slot,
        content: {
          ...slot.content,
          sections: [
            {
              ...slot.content.sections[0],
              tasks: [
                {
                  ...slot.content.sections[0].tasks[0],
                  label: "New instruction",
                },
              ],
            },
          ],
        },
      })),
    });
    const parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: parent.revision,
      settings: { ...s.settings, intervalWeeks: 2 },
    });
    const preview = await s.t.query(api.jobRequirements.previewRefresh, {
      ...s.auth(),
      jobId: first.job._id,
      refreshMinute: Math.floor(Date.now() / 60000),
    });
    expect(preview.differs).toBe(true);
    await s.t.mutation(api.jobRequirements.refresh, {
      ...s.auth(),
      jobId: first.job._id,
      expectedSnapshotId: first.job.executionSnapshotId!,
      expectedApplicableVersion: preview.applicable!.version,
      requestId: "periodic-refresh-0001",
    });
    const row = (await captures(s))[0];
    expect(row.job.residentialEpochId).toBe(first.job.residentialEpochId);
    expect(labels(row)).toEqual(["New instruction"]);
  });
});

it("keeps frozen references job-scoped through sharing and one-tap Fast Mode requires execution photos", async () => {
  const s = await setup(),
    id = await s.save();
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
    const storage = await ctx.storage.store(
      new Blob([png], { type: issued.contentType }),
    );
    await ctx.db.patch(storage, { contentType: issued.contentType });
    return storage;
  });
  await s.t.mutation(
    api.referencePhotos.finish,
    { ...s.auth(), ...issued, storageId }.intentId
      ? {
          ...s.auth(),
          assetId: issued.assetId,
          intentId: issued.intentId,
          storageId,
        }
      : ({} as any),
  );
  const value = content("Fans", true);
  (value.sections[0].tasks[0] as any).referencePhotoIds = [issued.assetId];
  await configure(s, id, {
    every: 1,
    slots: [{ key: null, name: "Fans", content: value }],
  });
  await s.generate(id);
  const row = (await captures(s))[0];
  expect(
    await s.t.query(api.referencePhotos.urls, {
      ...s.auth(),
      assetIds: [issued.assetId],
      context: { kind: "job", jobId: row.job._id },
    }),
  ).toHaveLength(1);
  await s.t.run(async (ctx) => {
    await ctx.db.insert("ownerConnections", {
      companyAId: s.company,
      companyBId: s.foreign,
      status: "active",
      createdAt: 1,
    });
    await ctx.db.patch(row.job._id, { status: "confirmed" });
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
  const share = await s.t.mutation(api.mutations.partners.shareJob, {
    ...s.auth(),
    jobId: row.job._id,
    toCompanyId: s.foreign,
    sharePackage: false,
  });
  await s.t.mutation(api.mutations.partners.acceptSharedJob, {
    ...s.auth("foreign"),
    sharedJobId: share.sharedJobId,
  });
  let shared = (await captures(s)).find(
    (r) => r.job._id === share.copiedJobId,
  )!;
  expect(labels(shared)).toEqual(["Fans"]);
  expect(shared.captured!.snapshot.periodicIdentity).toBeUndefined();
  expect(shared.captured!.snapshot.periodicRevisions).toBeUndefined();
  expect(shared.job.residentialEpochId).toBeUndefined();
  expect(JSON.stringify(shared.captured!.sections)).not.toContain(
    row.job.residentialEpochId!,
  );
  const alias =
    shared.captured!.sections.at(-1)!.tasks[0].referencePhotoIds![0];
  expect(alias).not.toBe(issued.assetId);
  expect(
    await s.t.query(api.referencePhotos.urls, {
      ...s.auth("foreign"),
      assetIds: [alias],
      context: { kind: "job", jobId: shared.job._id },
    }),
  ).toHaveLength(1);
  await s.t.mutation(api.mutations.jobs.startJob, {
    ...s.auth("worker"),
    jobId: row.job._id,
  });
  const formId = await s.t.run(async (ctx) =>
    ensureJobExecutionForm(
      ctx,
      (await ctx.db.get(row.job._id))!,
      s.users.worker,
    ),
  );
  const items = await s.t.run((ctx) =>
    ctx.db
      .query("formItems")
      .withIndex("by_formId", (q) => q.eq("formId", formId))
      .collect(),
  );
  const periodic = items.find((i) => i.periodic)!;
  await s.t.mutation(api.mutations.forms.confirmSection, {
    ...s.auth("worker"),
    formId,
    section: periodic.section,
    sectionKey: periodic.sectionKey,
  });
  expect((await s.t.run((ctx) => ctx.db.get(periodic._id)))!.completed).toBe(
    true,
  );
  expect(items[0].periodic).toBeUndefined();
  for (const item of items.filter((i) => !i.periodic))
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
  await s.t.run((ctx) =>
    ctx.db.insert("ownerConnections", {
      companyAId: s.foreign,
      companyBId: s.company,
      status: "active",
      createdAt: 1,
    }),
  );
  const onward = await s.t.mutation(api.mutations.partners.shareJob, {
    ...s.auth("foreign"),
    jobId: shared.job._id,
    toCompanyId: s.company,
    sharePackage: false,
  });
  shared = (await captures(s)).find((r) => r.job._id === onward.copiedJobId)!;
  expect(labels(shared)).toEqual(["Fans"]);
  expect(shared.captured!.snapshot.periodicRevisions).toBeUndefined();
});
it("rejects oversized periodic configuration atomically without adopting an epoch or orphan checklist", async () => {
  const s = await setup(),
    id = await s.save();
  const before = await s.t.run(async (ctx) => ({
    epochs: await ctx.db.query("residentialEpochs").collect(),
    defs: await ctx.db.query("checklistDefinitions").collect(),
  }));
  const value = content("Large");
  value.sections[0].tasks = Array.from({ length: 101 }, () => ({
    ...value.sections[0].tasks[0],
  }));
  await expect(
    configure(s, id, { slots: [{ key: null, name: "Large", content: value }] }),
  ).rejects.toThrow("bounds");
  expect(
    await s.t.run(async (ctx) => ({
      epochs: await ctx.db.query("residentialEpochs").collect(),
      defs: await ctx.db.query("checklistDefinitions").collect(),
    })),
  ).toEqual(before);
  expect(
    (await s.t.run((ctx) => ctx.db.get(id)))!.currentEpochId,
  ).toBeUndefined();
});

it("versions end-date eligibility boundaries without inventing slots beyond the prior end", async () => {
  const s = await setup(),
    id = await s.save({ endDate: "2030-01-14" });
  await configure(s, id);
  await s.generate(id, "2030-01-07", "2030-01-20");
  const before = await captures(s),
    parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
  await s.t.mutation(api.residentialSchedules.save, {
    ...s.auth(),
    scheduleId: id,
    expectedRevision: parent.revision,
    settings: { ...s.settings, endDate: "2030-03-01" },
  });
  await s.generate(id, "2030-01-21");
  const rows = await captures(s);
  expect(rows.slice(0, 2)).toEqual(before);
  expect(rows[2].job.residentialSlot).toBe(1);
  expect(rows[2].job.residentialEpochId).not.toBe(
    rows[0].job.residentialEpochId,
  );
});

it("rolls the entire mixed-eligibility batch back when a later periodic capture exceeds aggregate limits", async () => {
  const s = await setup(),
    id = await s.save({ daysOfWeek: [1, 2] });
  const base = content("Base");
  base.purpose = "execution" as any;
  base.sections[0].tasks = Array.from({ length: 1999 }, () => ({
    ...base.sections[0].tasks[0],
  }));
  const created = await s.t.mutation(
    api.mutations.checklistDefinitions.create,
    { ...s.auth(), content: base },
  );
  await s.t.mutation(api.mutations.checklistDefinitions.setDefault, {
    ...s.auth(),
    definitionId: created.definitionId,
    jobType: "standard",
    propertyType: "residential",
  });
  const extra = content("Extra");
  extra.sections[0].tasks.push({ ...extra.sections[0].tasks[0] });
  await configure(s, id, {
    every: 2,
    slots: [{ key: null, name: "Extra", content: extra }],
  });
  await expect(s.generate(id, "2030-01-07", "2030-01-08")).rejects.toThrow(
    "safe limits",
  );
  expect((await s.rows()).jobs).toEqual([]);
  expect((await s.rows()).occurrences).toEqual([]);
  expect((await s.rows()).snapshots).toEqual([]);
  expect(
    await s.t.run((ctx) => ctx.db.query("periodicMonthClaims").collect()),
  ).toEqual([]);
  expect(
    await s.t.run((ctx) => ctx.db.query("notifications").collect()),
  ).toEqual([]);
});
it("composes base then catalog add-ons then periodic work without pricing, task multiplication or duplicate jobs", async () => {
  const s = await setup();
  await s.t.mutation(api.addOnChecklists.save, {
    ...s.auth(),
    addOnId: s.addOn,
    expectedDefinitionId: null,
    expectedRevisionId: null,
    content: content("Oven"),
  });
  const id = await s.save({ addOns: [{ addOnId: s.addOn, quantity: 10 }] });
  const ruleId = await configure(s, id, { every: 1 });
  await s.generate(id);
  const row = (await captures(s))[0];
  expect(row.captured!.sections.at(-2)!.addOn?.quantity).toBe(10);
  expect(row.captured!.sections.at(-1)!.periodic).toBeTruthy();
  expect(
    row
      .captured!.sections.flatMap((s) => s.tasks)
      .filter((t) => t.label === "Oven"),
  ).toHaveLength(1);
  const [current] = await s.t.query(api.periodicRules.list, {
    ...s.auth(),
    scheduleId: id,
  });
  const edit = {
    ruleId,
    expectedRevisionId: current.revisionId,
    every: 1,
    slots: current.slots,
  };
  const result = await Promise.allSettled([
    configure(s, id, { ...edit, name: "A" }),
    configure(s, id, { ...edit, name: "B" }),
  ]);
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(result.filter((r) => r.status === "rejected")).toHaveLength(1);
  await s.generate(id);
  expect(await captures(s)).toHaveLength(1);
  expect(row.job.customerChargeCents).toBeUndefined();
  expect(
    await s.t.run((ctx) => ctx.db.query("servicePriceOffers").collect()),
  ).toEqual([]);
});
it("does not move missed monthly candidates and respects year/month boundaries and short monthly schedules", async () => {
  const s = await setup(),
    id = await s.save();
  await configure(s, id, { cadence: "monthly", every: 1 });
  await s.generate(id, "2030-01-14");
  expect(labels((await captures(s))[0])).toEqual([]);
  await s.generate(id, "2030-02-04");
  expect(labels((await captures(s))[1])).toEqual(["Fans"]);
  const monthly = await s.save({
    frequency: "monthly",
    startDate: "2030-01-31",
  });
  await configure(s, monthly, { every: 2 });
  await s.generate(monthly, "2030-01-31");
  await s.generate(monthly, "2030-03-31");
  const rows = (await captures(s)).filter(
    (r) => r.job.residentialScheduleId === monthly,
  );
  expect(rows.map((r) => r.job.residentialSlot)).toEqual([1, 2]);
  expect(rows.map(labels)).toEqual([[], ["Fans"]]);
  expect(
    slotOrdinal(
      {
        frequency: "monthly",
        intervalWeeks: 1,
        daysOfWeek: [],
        startDate: "2029-12-31",
        firstDate: "2029-12-31",
      },
      "2030-01-31",
    ),
  ).toBe(2);
});

it("bounds unique prepared body bytes for a varied periodic batch and rolls back cleanly",async()=>{const s=await setup(),id=await s.save({daysOfWeek:[0,1,2,3,4,5,6]});const base=content("Base");base.purpose="execution" as any;base.sections[0].tasks=Array.from({length:1800},()=>({...base.sections[0].tasks[0],instructions:"x".repeat(80)}));const created=await s.t.mutation(api.mutations.checklistDefinitions.create,{...s.auth(),content:base});await s.t.mutation(api.mutations.checklistDefinitions.setDefault,{...s.auth(),definitionId:created.definitionId,jobType:"standard",propertyType:"residential"});await configure(s,id,{cadence:"rotation",every:1,slots:Array.from({length:8},(_,i)=>({key:null,name:"Position "+i,content:content("Task "+i)}))});await configure(s,id,{name:"Third service",every:3});await expect(s.generate(id,"2030-01-07","2030-01-20")).rejects.toThrow("batch");expect((await s.rows()).jobs).toEqual([]);expect((await s.rows()).occurrences).toEqual([]);});

it("preserves ordinary unprepared services before a prospective periodic cutoff after out-of-order generation",async()=>{const s=await setup(),id=await s.save();await s.generate(id,"2030-01-28");const ruleId=await configure(s,id,{every:1,enabled:false});const parent=(await s.t.run(ctx=>ctx.db.get(id)))!,epoch=(await s.t.run(ctx=>ctx.db.get(parent.currentEpochId!)))!;expect(epoch.firstDate).toBe("2030-02-04");await s.generate(id,"2030-01-07","2030-01-20");let rows=await captures(s);expect(rows).toHaveLength(3);expect(rows.every(r=>r.job.residentialEpochId===undefined)).toBe(true);expect(rows.every(r=>labels(r).length===0)).toBe(true);const [current]=await s.t.query(api.periodicRules.list,{...s.auth(),scheduleId:id});await configure(s,id,{ruleId,expectedRevisionId:current.revisionId,slots:current.slots,every:1,enabled:true});await s.generate(id,"2030-02-04");rows=await captures(s);expect(rows[3].job.residentialSlot).toBe(1);expect(labels(rows[3])).toEqual(["Fans"]);expect((await s.t.run(ctx=>ctx.db.get(parent.currentEpochId!)))!.firstDate).toBe(epoch.firstDate);});

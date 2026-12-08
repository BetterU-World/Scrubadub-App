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

const preview = (
  s: Awaited<ReturnType<typeof setup>>,
  scheduleId: Id<"residentialSchedules">,
  extra: any = {},
) =>
  s.t.query(api.upcomingServices.preview, {
    ...s.auth(),
    scheduleId,
    offsetDays: 0,
    days: 14,
    refreshMinute: Math.floor(Date.now() / 60000),
    ...extra,
  });
const taskLabels = (
  card: Awaited<ReturnType<typeof preview>>["cards"][number],
) =>
  card.sections.flatMap((section) => section.tasks.map((task) => task.label));
const allState = (s: Awaited<ReturnType<typeof setup>>) =>
  s.t.run(async (ctx) => {
    const result: Record<string, unknown> = {};
    for (const table of Object.keys(schema.tables))
      result[table] = await ctx.db.query(table as any).collect();
    result.scheduled = await ctx.db.system
      .query("_scheduled_functions")
      .collect();
    return result;
  });
describe("read-only upcoming service previews", () => {
  it("uses frozen saved work and current projected work, matches the generator and never writes", async () => {
    const s = await setup(),
      id = await s.save();
    const ruleId = await configure(s, id, { every: 1 });
    await s.generate(id);
    const frozen = (await captures(s))[0];
    const [current] = await s.t.query(api.periodicRules.list, {
      ...s.auth(),
      scheduleId: id,
    });
    await configure(s, id, {
      ruleId,
      expectedRevisionId: current.revisionId,
      every: 1,
      slots: current.slots.map((slot) => ({
        ...slot,
        content: {
          ...slot.content,
          sections: [
            {
              ...slot.content.sections[0],
              tasks: [
                { ...slot.content.sections[0].tasks[0], label: "Current Fans" },
              ],
            },
          ],
        },
      })),
    });
    const before = await allState(s);
    const result = await preview(s, id);
    expect(await allState(s)).toEqual(before);
    expect(result.cards.map((c) => c.state)).toEqual(["saved", "projected"]);
    expect(taskLabels(result.cards[0])).toContain("Fans");
    expect(taskLabels(result.cards[0])).not.toContain("Current Fans");
    expect(taskLabels(result.cards[1])).toContain("Current Fans");
    expect(result.cards[1].jobId).toBeUndefined();
    expect(result.cards[0].jobId).toBe(frozen.job._id);
    expect(JSON.stringify(result)).not.toMatch(
      /referencePhotoIds|revisionId|epochId|ruleId|priceCents|sourceCompanyAddOnId/,
    );
    await s.generate(id, "2030-01-14");
    const generated = (await captures(s))[1];
    expect(
      generated.captured!.sections.flatMap((s) => s.tasks.map((t) => t.label)),
    ).toEqual(taskLabels(result.cards[1]));
  });
  it("respects original-month claims across epoch changes, cancelled reschedules, and query ordering", async () => {
    const s = await setup(),
      id = await s.save();
    await configure(s, id, { cadence: "monthly", every: 1 });
    await s.generate(id);
    const job = (await captures(s))[0].job;
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth(),
      jobId: job._id,
      scheduledDate: "2030-02-01",
      expectedScheduleRevision: 0,
    });
    await s.t.mutation(api.mutations.jobs.cancel, {
      ...s.auth(),
      jobId: job._id,
      reason: "client_cancelled",
    });
    const parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: parent.revision,
      settings: { ...s.settings, daysOfWeek: [3] },
    });
    const before = await allState(s);
    const feb = await preview(s, id, { offsetDays: 28 });
    const jan = await preview(s, id);
    expect(await allState(s)).toEqual(before);
    expect(jan.cards.filter((c) => c.jobId === job._id)).toHaveLength(1);
    expect(jan.cards.find((c) => c.jobId === job._id)).toMatchObject({
      state: "saved",
      cancelled: true,
      originalDate: "2030-01-07",
      currentDate: "2030-02-01",
      hasMonthly: true,
    });
    expect(
      jan.cards
        .filter((c) => c.state === "projected")
        .every((c) => c.periodic.length === 0),
    ).toBe(true);
    expect(jan.monthlyConsumed).toEqual([
      { name: "Periodic work", month: "2030-01" },
    ]);
    expect(
      feb.cards.find((c) => c.originalDate === "2030-02-06")?.periodic,
    ).toHaveLength(1);
    expect((await preview(s, id)).cards).toEqual(jan.cards);
  });
  it("finds moved-in jobs by bounded current-date index and deduplicates jobs visible by both dates", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id, "2030-02-04");
    let job = (await captures(s))[0].job;
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth(),
      jobId: job._id,
      scheduledDate: "2030-01-10",
      expectedScheduleRevision: 0,
    });
    let result = await preview(s, id);
    expect(result.cards.filter((c) => c.jobId === job._id)).toHaveLength(1);
    expect(result.cards.find((c) => c.jobId === job._id)).toMatchObject({
      originalDate: "2030-02-04",
      currentDate: "2030-01-10",
    });
    expect(result.cards.filter((c) => c.state === "projected")).toHaveLength(2);
    await s.generate(id, "2030-01-07");
    job = (await captures(s)).find(
      (r) => r.job.originalOccurrenceDate === "2030-01-07",
    )!.job;
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth(),
      jobId: job._id,
      scheduledDate: "2030-01-09",
      expectedScheduleRevision: 0,
    });
    result = await preview(s, id);
    expect(result.cards.filter((c) => c.jobId === job._id)).toHaveLength(1);
    expect(
      result.cards.some(
        (c) => c.state === "projected" && c.originalDate === "2030-01-07",
      ),
    ).toBe(false);
  });
  it("never invents periodic work for pre-activation jobs or missing captures and reads existing forms without materializing", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id);
    const job = (await captures(s))[0].job;
    await configure(s, id, { every: 1 });
    let result = await preview(s, id);
    expect(result.cards.find((c) => c.jobId === job._id)?.periodic).toEqual([]);
    await s.t.run((ctx) =>
      ctx.db.patch(job._id, { executionSnapshotId: undefined }),
    );
    const before = await allState(s);
    result = await preview(s, id);
    expect(result.cards.find((c) => c.jobId === job._id)).toMatchObject({
      state: "saved",
      requirements: "unavailable",
    });
    expect(await allState(s)).toEqual(before);
    const form = await s.t.run(async (ctx) =>
      ensureJobExecutionForm(ctx, (await ctx.db.get(job._id))!, s.users.worker),
    );
    const state = await allState(s);
    result = await preview(s, id);
    expect(result.cards.find((c) => c.jobId === job._id)?.requirements).toBe(
      "materialized",
    );
    expect(await allState(s)).toEqual(state);
    expect(await s.t.run((ctx) => ctx.db.get(form))).toBeTruthy();
  });
  it("uses current epochs for projections and frozen epochs for saved jobs; pause/end never advertise generation", async () => {
    const s = await setup(),
      id = await s.save();
    await configure(s, id, {
      cadence: "rotation",
      every: 1,
      slots: [
        { key: null, name: "A", content: content("A") },
        { key: null, name: "B", content: content("B") },
      ],
    });
    await s.generate(id, "2030-01-07", "2030-01-20");
    const before = await preview(s, id);
    let parent = (await s.t.run((ctx) => ctx.db.get(id)))!;
    await s.t.mutation(api.residentialSchedules.save, {
      ...s.auth(),
      scheduleId: id,
      expectedRevision: parent.revision,
      settings: { ...s.settings, intervalWeeks: 2 },
    });
    const result = await preview(s, id);
    expect(result.cards).toEqual(before.cards);
    const later = await preview(s, id, { offsetDays: 14 });
    expect(later.cards[0]).toMatchObject({
      state: "projected",
      originalDate: "2030-01-21",
    });
    expect(later.cards[0].periodic).toEqual([
      { name: "Periodic work", slot: "A" },
    ]);
    const epoch = (await s.t.run((ctx) => ctx.db.get(id)))!.currentEpochId;
    await s.status(id, "paused");
    expect((await preview(s, id, { offsetDays: 14 })).cards).toEqual([]);
    expect((await preview(s, id)).cards).toHaveLength(2);
    await s.status(id, "active");
    expect((await s.t.run((ctx) => ctx.db.get(id)))!.currentEpochId).toBe(
      epoch,
    );
    await s.status(id, "ended");
    expect((await preview(s, id)).cards).toHaveLength(2);
    expect((await preview(s, id, { offsetDays: 14 })).cards).toEqual([]);
  });
  it("enforces scheduling and job visibility without granting authoring or exposing photo/provenance IDs", async () => {
    const s = await setup(),
      id = await s.save();
    await configure(s, id, { every: 1 });
    await s.generate(id);
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, {
        canManageBusinessConfiguration: false,
        canSeeAllJobs: true,
      }),
    );
    let result = await preview(s, id, s.auth("manager"));
    expect(result.cards.map((c) => c.state)).toEqual(["saved", "projected"]);
    await expect(
      s.t.query(api.periodicRules.list, {
        ...s.auth("manager"),
        scheduleId: id,
      }),
    ).rejects.toThrow();
    await s.t.run((ctx) =>
      ctx.db.patch(s.users.manager, { canSeeAllJobs: false }),
    );
    result = await preview(s, id, s.auth("manager"));
    expect(
      result.cards.every(
        (c) =>
          c.state === "restricted" &&
          c.sections.length === 0 &&
          c.jobId === undefined,
      ),
    ).toBe(true);
    await s.t.run((ctx) =>
      ctx.db.patch(id, { assignedManagerId: s.users.manager }),
    );
    result = await preview(s, id, s.auth("manager"));
    expect(
      result.cards.find((c) => c.originalDate === "2030-01-14")?.state,
    ).toBe("projected");
    expect(
      result.cards.find((c) => c.originalDate === "2030-01-07")?.state,
    ).toBe("restricted");
    for (const actor of ["limited", "worker", "foreign"])
      await expect(preview(s, id, s.auth(actor))).rejects.toThrow();
    await expect(
      preview(s, id, { ...s.auth("worker"), userId: s.users.owner }),
    ).rejects.toThrow();
  });
  it("keeps saved reads available during subscription restriction and flags projections without granting new work", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id);
    await s.t.run((ctx) =>
      ctx.db.patch(s.company, { subscriptionStatus: "canceled" }),
    );
    const before = await allState(s),
      result = await preview(s, id);
    expect(result.issues).toContain("subscription");
    expect(result.cards[0].state).toBe("saved");
    expect(result.cards[1].state).toBe("review");
    expect(result.cards[1].sections).toEqual([]);
    expect(await allState(s)).toEqual(before);
    await expect(s.generate(id, "2030-01-14")).rejects.toThrow();
  });
  it.each([
    "property",
    "relationship",
    "timezone",
    "assignments",
    "addOns",
    "permissions",
  ])(
    "flags current %s validation without altering saved requirements",
    async (reason) => {
      const s = await setup(),
        id = await s.save(
          reason === "addOns"
            ? { addOns: [{ addOnId: s.addOn, quantity: 1 }] }
            : {},
        );
      await s.generate(id);
      const saved = (await preview(s, id)).cards[0];
      await s.t.run(async (ctx) => {
        if (reason === "property")
          await ctx.db.patch(s.property, { active: false });
        if (reason === "relationship")
          await ctx.db.patch(s.property, { clientRelationshipId: undefined });
        if (reason === "timezone")
          await ctx.db.patch(s.company, { timezone: "Pacific/Auckland" });
        if (reason === "assignments")
          await ctx.db.patch(s.users.worker, { status: "inactive" });
        if (reason === "addOns")
          await ctx.db.patch(s.addOn, { isActive: false });
        if (reason === "permissions")
          await ctx.db.patch(s.users.owner, { status: "inactive" });
      });
      if (reason === "permissions") {
        await s.t.run((ctx) => ctx.db.patch(id, { updatedBy: s.users.worker }));
        await s.t.run((ctx) =>
          ctx.db.patch(s.users.owner, { status: "active" }),
        );
      }
      const result = await preview(s, id);
      expect(result.issues).toContain(reason);
      expect(result.cards[0]).toEqual(saved);
      expect(result.cards[1].state).toBe("review");
    },
  );
  it("uses company-local date bounds, leap months and explicit empty later windows", async () => {
    vi.setSystemTime(Date.parse("2032-02-28T12:00:00Z"));
    const s = await setup();
    await s.t.run((ctx) =>
      ctx.db.patch(s.company, { timezone: "Pacific/Auckland" }),
    );
    const id = await s.save({ frequency: "monthly", startDate: "2032-02-29" });
    await configure(s, id, { every: 2 });
    const first = await preview(s, id);
    expect(first.today).toBe("2032-02-29");
    expect(first.cards.map((c) => c.originalDate)).toEqual(["2032-02-29"]);
    expect(first.cards[0].periodic).toEqual([]);
    const empty = await preview(s, id, { offsetDays: 14 });
    expect(empty.cards).toEqual([]);
    const march = await preview(s, id, { offsetDays: 28 });
    expect(
      march.cards.find((c) => c.originalDate === "2032-03-29")?.periodic,
    ).toHaveLength(1);
    for (const offsetDays of [-1, 90, 1.5])
      await expect(preview(s, id, { offsetDays })).rejects.toThrow("window");
    const last = await preview(s, id, { offsetDays: 84 });
    expect(last.hasLater).toBe(false);
  });
  it("returns an explicit narrower-window state for excessive moved-in saved jobs without truncating them", async () => {
    const s = await setup(),
      id = await s.save();
    await s.t.run(async (ctx) => {
      for (let i = 0; i < 21; i++) {
        const originalDate = plusDays("2029-01-01", i);
        const occurrence = await ctx.db.insert("residentialOccurrences", {
          companyId: s.company,
          scheduleId: id,
          originalDate,
          originalStartTime: "09:00",
          originalDurationMinutes: 60,
          timezone: "America/New_York",
          scheduleRevision: 1,
          status: "generated",
          generatedAt: NOW,
        });
        const jobId = await ctx.db.insert("jobs", {
          companyId: s.company,
          propertyId: s.property,
          cleanerIds: [],
          type: "standard",
          status: "scheduled",
          scheduledDate: "2030-01-08",
          durationMinutes: 60,
          reworkCount: 0,
          residentialScheduleId: id,
          residentialOccurrenceId: occurrence,
          originalOccurrenceDate: originalDate,
        });
        await ctx.db.patch(occurrence, { jobId });
      }
    });
    const before = await allState(s),
      result = await preview(s, id);
    expect(result.overflow).toBe(true);
    expect(result.cards).toEqual([]);
    expect(await allState(s)).toEqual(before);
  });
  it("uses frozen property-condition policy rather than current configuration for saved jobs", async () => {
    const s = await setup(),
      id = await s.save();
    await s.generate(id);
    await s.t.run((ctx) =>
      ctx.db.patch(s.property, {
        propertyConditionCheckOverride: "not_required",
      }),
    );
    const result = await preview(s, id);
    expect(
      result.cards[0].sections.some(
        (s) => s.label === "General Property Check",
      ),
    ).toBe(true);
    expect(
      result.cards[1].sections.some(
        (s) => s.label === "General Property Check",
      ),
    ).toBe(false);
    await s.generate(id, "2030-01-14");
    const job = (await captures(s))[1].job;
    const form = await s.t.run((ctx) =>
      ensureJobExecutionForm(ctx, job, s.users.worker),
    );
    const items = await s.t.run((ctx) =>
      ctx.db
        .query("formItems")
        .withIndex("by_formId", (q) => q.eq("formId", form))
        .collect(),
    );
    expect(items.map((i) => i.itemName)).toEqual(taskLabels(result.cards[1]));
  });
});

it("projects current property and catalog work but retains saved selections and never exposes reference assets", async () => {
  const s = await setup();
  const base = content("Company base");
  base.purpose = "execution" as any;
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
  await s.t.mutation(api.addOnChecklists.save, {
    ...s.auth(),
    addOnId: s.addOn,
    expectedDefinitionId: null,
    expectedRevisionId: null,
    content: content("Oven work"),
  });
  const issued = await s.t.mutation(api.referencePhotos.begin, {
    ...s.auth(),
    mimeType: "image/png",
  });
  const storageId = await s.t.run(async (ctx) => {
    const id = await ctx.storage.store(
      new Blob(
        [
          Uint8Array.from(
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=",
              "base64",
            ),
          ),
        ],
        { type: issued.contentType },
      ),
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
  const periodicContent = content("Fans", true);
  (periodicContent.sections[0].tasks[0] as any).referencePhotoIds = [
    issued.assetId,
  ];
  const id = await s.save({ addOns: [{ addOnId: s.addOn, quantity: 10 }] });
  await configure(s, id, {
    every: 1,
    slots: [{ key: null, name: "Fans", content: periodicContent }],
  });
  await s.generate(id);
  const first = (await preview(s, id)).cards[0];
  const effective = await s.t.query(api.propertyStandards.effective, {
    ...s.auth(),
    propertyId: s.property,
    jobType: "standard",
  });
  await s.t.mutation(api.propertyStandards.save, {
    ...s.auth(),
    propertyId: s.property,
    jobType: "standard",
    expectedVersion: effective.version,
    content: {
      ...effective.content,
      name: "Property base",
      sections: effective.content.sections.map((section) => ({
        ...section,
        tasks: section.tasks.map((task) => ({
          ...task,
          label: "Property base",
        })),
      })),
    },
  });
  const addon = await s.t.query(api.addOnChecklists.get, {
    ...s.auth(),
    addOnId: s.addOn,
  });
  await s.t.mutation(api.addOnChecklists.save, {
    ...s.auth(),
    addOnId: s.addOn,
    expectedDefinitionId: addon.definition!._id,
    expectedRevisionId: addon.revision!._id,
    content: content("New oven work"),
  });
  await s.t.run((ctx) => ctx.db.patch(s.addOn, { name: "Renamed oven" }));
  const before = await allState(s),
    result = await preview(s, id);
  expect(await allState(s)).toEqual(before);
  expect(result.cards[0]).toEqual(first);
  expect(taskLabels(result.cards[1])).toEqual([
    "Property base",
    "New oven work",
    "Fans",
  ]);
  expect(result.cards[1].addOns).toEqual([
    { name: "Renamed oven", quantity: 10 },
  ]);
  expect(result.cards[0].addOns[0].name).toBe("Oven");
  expect(JSON.stringify(result)).not.toContain(issued.assetId);
  expect(JSON.stringify(result)).not.toContain(storageId);
  expect(result.cards[1].sections.at(-1)?.tasks[0]).toMatchObject({
    hasReference: true,
    photoRequired: true,
  });
});
it("does not fold unrelated manual work into recurring projections", async () => {
  const s = await setup(),
    id = await s.save();
  const manual = await s.t.mutation(api.mutations.jobs.create, {
    ...s.auth(),
    companyId: s.company,
    propertyId: s.property,
    cleanerIds: [],
    type: "standard",
    scheduledDate: "2030-01-07",
    durationMinutes: 60,
  });
  const result = await preview(s, id);
  expect(
    result.cards.every((c) => c.state === "projected" && c.jobId === undefined),
  ).toBe(true);
  expect(JSON.stringify(result)).not.toContain(manual);
});
it("returns a whole-window content bound instead of partially returning large saved checklists", async () => {
  const s = await setup(),
    id = await s.save();
  const base = content("Large base");
  base.purpose = "execution" as any;
  base.sections[0].tasks = Array.from({ length: 1800 }, () => ({
    ...base.sections[0].tasks[0],
    instructions: "x".repeat(80),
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
  for (const date of [
    "2030-01-07",
    "2030-01-14",
    "2030-01-21",
    "2030-01-28",
    "2030-02-04",
    "2030-02-11",
  ]) {
    await s.generate(id, date);
    const row = (await captures(s)).at(-1)!;
    await s.t.mutation(api.mutations.jobs.update, {
      ...s.auth(),
      jobId: row.job._id,
      scheduledDate: "2030-01-08",
      expectedScheduleRevision: 0,
    });
  }
  const before = await allState(s),
    result = await preview(s, id);
  expect(result.overflow).toBe(true);
  expect(result.cards).toEqual([]);
  expect(await allState(s)).toEqual(before);
});
it.each([
  {
    name: "weekly every second slot",
    settings: {},
    rule: { cadence: "nth", every: 2 },
    offset: 0,
    expected: [[], ["Fans"]],
  },
  {
    name: "biweekly three-slot rotation and missed slots",
    settings: { intervalWeeks: 2 },
    rule: {
      cadence: "rotation",
      every: 1,
      slots: [
        { key: null, name: "A", content: content("A") },
        { key: null, name: "B", content: content("B") },
        { key: null, name: "C", content: content("C") },
      ],
    },
    offset: 28,
    expected: [["C"]],
  },
  {
    name: "year boundary monthly first eligible slot",
    settings: { startDate: "2029-12-24" },
    rule: { cadence: "monthly", every: 1, effectiveDate: "2030-01-07" },
    offset: 0,
    expected: [["Fans"], []],
  },
])("matches real generation for $name", async (test) => {
  const s = await setup(),
    id = await s.save(test.settings);
  await configure(s, id, test.rule);
  const before = await allState(s);
  const result = await preview(s, id, { offsetDays: test.offset });
  expect(await allState(s)).toEqual(before);
  expect(
    result.cards.map((c) =>
      c.sections
        .filter((s) => s.kind === "periodic")
        .flatMap((s) => s.tasks.map((t) => t.label)),
    ),
  ).toEqual(test.expected);
  await s.generate(id, result.startDate, result.endDate);
  const after = await preview(s, id, { offsetDays: test.offset });
  expect(after.cards.every((c) => c.state === "saved")).toBe(true);
  expect(after.cards.map(taskLabels)).toEqual(result.cards.map(taskLabels));
});

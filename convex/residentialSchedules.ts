import { cadenceKey, newEpoch, slotOrdinal } from "./lib/recurrenceEpochs";
import { periodicCache } from "./lib/periodicRequirements";
import { prepareJobRequirements } from "./lib/executionRequirements";
import { v, ConvexError, type Infer } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import {
  mutation,
  query,
  internalMutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  residentialSettings,
  residentialStatus,
} from "./lib/residentialRecurrenceModel";
import {
  civilDate,
  plusDays,
  localToday,
  residentialDates,
} from "./lib/residentialDates";
import { requireOwnerManagerSession } from "./lib/sessionAuth";
import { hasOwnerOrManagerPermission } from "./lib/auth";
import { requireActiveSubscription } from "./lib/subscriptionGating";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { assertValidJobExecutionAssignees } from "./lib/jobExecutionAuth";
import { assertTeamInCompany, getActiveTeamMembers } from "./lib/teams";
import { createCanonicalJobForActor } from "./lib/canonicalJobCreation";
import { logAudit } from "./lib/helpers";

type Ctx = MutationCtx | QueryCtx;
const settingsValidator = v.object(residentialSettings);
type Settings = Infer<typeof settingsValidator>;
const auth = { sessionToken: v.string(), userId: v.optional(v.id("users")) };
function fail(code: string): never {
  throw new ConvexError("residential.errors." + code);
}
function permissions(actor: Doc<"users">) {
  if (
    actor.status !== "active" ||
    !["owner", "manager"].includes(actor.role) ||
    !hasOwnerOrManagerPermission(actor, "canManageSchedule") ||
    !hasOwnerOrManagerPermission(actor, "canCreateJobs")
  )
    fail("permission");
}
async function actorFor(
  ctx: Ctx,
  args: { sessionToken: string; userId?: Id<"users"> },
) {
  const actor = await requireOwnerManagerSession(
    ctx,
    args.sessionToken,
    args.userId,
  );
  permissions(actor);
  return actor;
}
async function owned(
  ctx: Ctx,
  actor: Doc<"users">,
  id: Id<"residentialSchedules">,
) {
  const row = await ctx.db.get(id);
  if (!row || row.companyId !== actor.companyId) fail("notFound");
  return row;
}
async function validate(ctx: Ctx, actor: Doc<"users">, settings: Settings) {
  const property = (await ctx.db.get(
    settings.propertyId,
  )) as Doc<"properties"> | null;
  if (
    !property ||
    property.companyId !== actor.companyId ||
    !property.active ||
    property.type !== "residential"
  )
    fail("property");
  if (property.clientRelationshipId) {
    const client = await ctx.db.get(property.clientRelationshipId);
    if (
      !client ||
      client.companyId !== actor.companyId ||
      client.status !== "active"
    )
      fail("client");
  }
  try {
    civilDate(settings.startDate);
    if (settings.endDate) civilDate(settings.endDate);
  } catch {
    fail("dates");
  }
  if (settings.endDate && settings.endDate < settings.startDate) fail("dates");
  if (
    !Number.isInteger(settings.intervalWeeks) ||
    settings.intervalWeeks < 1 ||
    settings.intervalWeeks > 12 ||
    settings.daysOfWeek.length > 7 ||
    new Set(settings.daysOfWeek).size !== settings.daysOfWeek.length ||
    settings.daysOfWeek.some(
      (day: number) => !Number.isInteger(day) || day < 0 || day > 6,
    ) ||
    (settings.frequency === "weekly" && !settings.daysOfWeek.length)
  )
    fail("rule");
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.startTime) ||
    !Number.isInteger(settings.durationMinutes) ||
    settings.durationMinutes < 15 ||
    settings.durationMinutes > 1440 ||
    (settings.notes?.length ?? 0) > 2000
  )
    fail("time");
  if (
    settings.cleanerIds.length > 10 ||
    new Set(settings.cleanerIds).size !== settings.cleanerIds.length
  )
    fail("assignment");
  if (
    actor.role === "manager" &&
    !actor.canAssignCleaners &&
    (settings.cleanerIds.length ||
      settings.assignedTeamId ||
      settings.assignedManagerId)
  )
    fail("assignment");
  await assertValidJobExecutionAssignees(
    ctx,
    actor.companyId!,
    settings.type,
    settings.cleanerIds,
  );
  if (settings.assignedTeamId) {
    await assertTeamInCompany(ctx, settings.assignedTeamId, actor.companyId!, {
      requireActive: true,
    });
    const members = await getActiveTeamMembers(ctx, settings.assignedTeamId);
    if (members.length > 25) fail("assignment");
  }
  if (settings.assignedManagerId) {
    const manager = (await ctx.db.get(
      settings.assignedManagerId,
    )) as Doc<"users"> | null;
    if (
      !manager ||
      manager.companyId !== actor.companyId ||
      manager.role !== "manager" ||
      manager.status !== "active"
    )
      fail("assignment");
  }
  if (
    settings.addOns.length > 10 ||
    new Set(settings.addOns.map((line: any) => line.addOnId)).size !==
      settings.addOns.length
  )
    fail("addOns");
  const operational: NonNullable<Doc<"jobs">["requiredAddOnSnapshots"]> = [];
  for (const line of settings.addOns) {
    const addOn = (await ctx.db.get(
      line.addOnId,
    )) as Doc<"companyAddOns"> | null;
    if (
      !addOn ||
      addOn.companyId !== actor.companyId ||
      !addOn.isActive ||
      addOn.archivedAt ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 10000
    )
      fail("addOns");
    operational.push({
      snapshotId: "residential:" + line.addOnId,
      sourceCompanyAddOnId: addOn._id,
      name: addOn.name,
      quantity: line.quantity,
      unitLabel: addOn.unitLabel,
      executionRequirement: "every_job",
    });
  }
  return { property, operational };
}
async function generateWindow(
  ctx: MutationCtx,
  schedule: Doc<"residentialSchedules">,
  actor: Doc<"users">,
  start: string,
  end: string,
) {
  permissions(actor);
  await requireActiveSubscription(ctx, schedule.companyId);
  if (schedule.companyId !== actor.companyId) fail("notFound");
  await requireSubscriptionOperation(
    ctx,
    schedule.companyId,
    "new_operational_work",
  );
  if (schedule.status !== "active") fail("inactive");
  const today = localToday(schedule.timezone);
  try {
    civilDate(start);
    civilDate(end);
  } catch {
    fail("dates");
  }
  if (
    start < today ||
    end < start ||
    end > plusDays(start, 13) ||
    end > plusDays(today, 89)
  )
    fail("window");
  const { property, operational } = await validate(ctx, actor, schedule);
  if (property.clientRelationshipId !== schedule.clientRelationshipId)
    fail("client");
  const company = await ctx.db.get(schedule.companyId);
  if (company?.timezone !== schedule.timezone) fail("timezone");
  let prepared: Awaited<ReturnType<typeof prepareJobRequirements>> | undefined;
  const epoch = schedule.currentEpochId ? await ctx.db.get(schedule.currentEpochId) : null;
  if (schedule.currentEpochId && (!epoch || epoch.companyId !== schedule.companyId || epoch.scheduleId !== schedule._id)) fail("notFound");
  const cache = periodicCache();
  let createdCount = 0,
    skippedCount = 0;
  for (const originalDate of residentialDates(schedule, start, end)) {
    const existing = await ctx.db
      .query("residentialOccurrences")
      .withIndex("by_scheduleId_originalDate", (q) =>
        q.eq("scheduleId", schedule._id).eq("originalDate", originalDate),
      )
      .unique();
    if (existing) {
      skippedCount++;
      continue;
    }
    const applicableEpoch = epoch && originalDate >= epoch.firstDate ? epoch : null;
    const identity = applicableEpoch ? { residentialScheduleId: schedule._id, residentialEpochId: applicableEpoch._id, residentialSlot: slotOrdinal(applicableEpoch, originalDate), originalOccurrenceDate: originalDate } : {};
    if (applicableEpoch || !prepared) prepared = await prepareJobRequirements(ctx, {
      ...identity,
      companyId: schedule.companyId,
      propertyId: schedule.propertyId,
      type: schedule.type,
      requiredAddOnSnapshots: operational,
    }, cache);
    const occurrenceId = await ctx.db.insert("residentialOccurrences", {
      companyId: schedule.companyId,
      scheduleId: schedule._id,
      originalDate,
      scheduleRevision: schedule.revision,
      ...(applicableEpoch ? { epochId: applicableEpoch._id, slot: identity.residentialSlot } : {}),
      status: "generated",
      generatedAt: Date.now(),
      originalStartTime: schedule.startTime,
      originalDurationMinutes: schedule.durationMinutes,
      timezone: schedule.timezone,
    });
    const jobId = await createCanonicalJobForActor(ctx, actor, {
      companyId: schedule.companyId,
      propertyId: schedule.propertyId,
      type: schedule.type,
      cleanerIds: schedule.cleanerIds,
      assignedTeamId: schedule.assignedTeamId,
      assignedManagerId: schedule.assignedManagerId,
      scheduledDate: originalDate,
      startTime: schedule.startTime,
      durationMinutes: schedule.durationMinutes,
      notes: schedule.notes,
      requiredAddOnSnapshots: operational.length ? operational : undefined,
      residentialScheduleId: schedule._id,
      residentialOccurrenceId: occurrenceId,
      originalOccurrenceDate: originalDate,
      residentialEpochId: identity.residentialEpochId, residentialSlot: identity.residentialSlot,
      preparedRequirements: prepared,
    });
    await ctx.db.patch(occurrenceId, { jobId });
    createdCount++;
  }
  await ctx.db.patch(schedule._id, {
    lastGeneratedAt: Date.now(),
    lastGeneratedThrough: end,
    generationError: undefined,
  });
  await logAudit(ctx, {
    companyId: schedule.companyId,
    userId: actor._id,
    action: "generate_residential_jobs",
    entityType: "residential_schedule",
    entityId: schedule._id,
    details: JSON.stringify({ start, end, createdCount, skippedCount }),
  });
  return { createdCount, skippedCount };
}
const resultValidator = v.object({
  createdCount: v.number(),
  skippedCount: v.number(),
});
export const save = mutation({
  args: {
    ...auth,
    scheduleId: v.optional(v.id("residentialSchedules")),
    expectedRevision: v.optional(v.number()),
    settings: settingsValidator,
  },
  returns: v.id("residentialSchedules"),
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    await requireActiveSubscription(ctx, actor.companyId!);
    await requireSubscriptionOperation(
      ctx,
      actor.companyId!,
      "new_operational_work",
    );
    const current = args.scheduleId
      ? await owned(ctx, actor, args.scheduleId)
      : null;
    if (
      current &&
      (current.revision !== args.expectedRevision || current.status === "ended")
    )
      fail("stale");
    const { property } = await validate(ctx, actor, args.settings);
    const company = await ctx.db.get(actor.companyId!);
    if (!company) fail("notFound");
    try {
      localToday(company.timezone);
    } catch {
      fail("timezone");
    }
    const now = Date.now();
    const patch = {
      ...args.settings,
      clientRelationshipId: property.clientRelationshipId,
      timezone: company.timezone,
      revision: (current?.revision ?? 0) + 1,
      updatedBy: actor._id,
      updatedAt: now,
      nextGenerationAt: now,
      generationError: undefined,
    };
    let id: Id<"residentialSchedules">;
    if (current) {
      id = current._id;
      await ctx.db.patch(id, patch);
      if (current.currentEpochId && cadenceKey({ ...current, ...patch }) !== cadenceKey(current)) {
        const next = (await ctx.db.get(id))!;
        await ctx.db.patch(id, { currentEpochId: await newEpoch(ctx, next, actor._id) });
      }
    } else
      id = await ctx.db.insert("residentialSchedules", {
        ...patch,
        companyId: actor.companyId!,
        status: "active",
        createdBy: actor._id,
        createdAt: now,
      });
    await logAudit(ctx, {
      companyId: actor.companyId!,
      userId: actor._id,
      action: current
        ? "edit_residential_schedule"
        : "create_residential_schedule",
      entityType: "residential_schedule",
      entityId: id,
    });
    await ctx.scheduler.runAfter(0, internal.residentialSchedules.tick, {
      scheduleId: id,
    });
    return id;
  },
});
export const setStatus = mutation({
  args: {
    ...auth,
    scheduleId: v.id("residentialSchedules"),
    expectedRevision: v.number(),
    status: residentialStatus,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    const schedule = await owned(ctx, actor, args.scheduleId);
    if (
      schedule.revision !== args.expectedRevision ||
      schedule.status === "ended"
    )
      fail("stale");
    if (args.status === "active") {
      await requireActiveSubscription(ctx, schedule.companyId);
      await requireSubscriptionOperation(
        ctx,
        schedule.companyId,
        "new_operational_work",
      );
      await validate(ctx, actor, schedule);
    }
    await ctx.db.patch(schedule._id, {
      status: args.status,
      revision: schedule.revision + 1,
      updatedBy: actor._id,
      updatedAt: Date.now(),
      nextGenerationAt: Date.now(),
    });
    await logAudit(ctx, {
      companyId: schedule.companyId,
      userId: actor._id,
      action: "residential_schedule_" + args.status,
      entityType: "residential_schedule",
      entityId: schedule._id,
    });
    if (args.status === "active")
      await ctx.scheduler.runAfter(0, internal.residentialSchedules.tick, {
        scheduleId: schedule._id,
      });
    return null;
  },
});
export const generate = mutation({
  args: {
    ...auth,
    scheduleId: v.id("residentialSchedules"),
    startDate: v.string(),
    endDate: v.string(),
  },
  returns: resultValidator,
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    return generateWindow(
      ctx,
      await owned(ctx, actor, args.scheduleId),
      actor,
      args.startDate,
      args.endDate,
    );
  },
});
// Separate registered transaction: failures roll back the complete batch before tick records an error.
export const generateDue = internalMutation({
  args: { scheduleId: v.id("residentialSchedules") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const schedule = await ctx.db.get(args.scheduleId);
    if (
      !schedule ||
      schedule.status !== "active" ||
      schedule.nextGenerationAt > Date.now()
    )
      return null;
    const actor = await ctx.db.get(schedule.updatedBy);
    if (!actor) fail("permission");
    const today = localToday(schedule.timezone);
    await generateWindow(ctx, schedule, actor, today, plusDays(today, 13));
    await ctx.db.patch(schedule._id, {
      nextGenerationAt: Date.now() + 86400000,
    });
    return null;
  },
});
export const tick = internalMutation({
  args: { scheduleId: v.id("residentialSchedules") },
  returns: v.null(),
  handler: async (ctx, args) => {
    // A nested mutation has its own rollback boundary; no caught partial batch is committed.
    try {
      await ctx.runMutation(internal.residentialSchedules.generateDue, args);
    } catch {
      const row = await ctx.db.get(args.scheduleId);
      if (row?.status === "active")
        await ctx.db.patch(row._id, {
          generationError: "generationFailed",
          nextGenerationAt: Date.now() + 3600000,
        });
    }
    return null;
  },
});
export const dispatch = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const due = await ctx.db
      .query("residentialSchedules")
      .withIndex("by_status_nextGenerationAt", (q) =>
        q.eq("status", "active").lte("nextGenerationAt", Date.now()),
      )
      .take(10);
    for (const row of due)
      await ctx.scheduler.runAfter(0, internal.residentialSchedules.tick, {
        scheduleId: row._id,
      });
    return null;
  },
});
const scheduleView = v.object({
  ...residentialSettings,
  _id: v.id("residentialSchedules"),
  propertyName: v.string(),
  status: residentialStatus,
  revision: v.number(),
  timezone: v.string(),
  generationError: v.optional(v.string()),
  lastGeneratedThrough: v.optional(v.string()),
});
export const list = query({
  args: { ...auth, paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(scheduleView),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      fail("page");
    const result = await ctx.db
      .query("residentialSchedules")
      .withIndex("by_companyId", (q) => q.eq("companyId", actor.companyId!))
      .order("desc")
      .paginate(args.paginationOpts);
    const page = await Promise.all(
      result.page.map(async (row) => {
        const property = await ctx.db.get(row.propertyId);
        const {
          _id,
          status,
          revision,
          timezone,
          generationError,
          lastGeneratedThrough,
        } = row;
        const settings: Settings = {
          propertyId: row.propertyId,
          type: row.type,
          frequency: row.frequency,
          intervalWeeks: row.intervalWeeks,
          daysOfWeek: row.daysOfWeek,
          startDate: row.startDate,
          endDate: row.endDate,
          startTime: row.startTime,
          durationMinutes: row.durationMinutes,
          cleanerIds: row.cleanerIds,
          assignedTeamId: row.assignedTeamId,
          assignedManagerId: row.assignedManagerId,
          notes: row.notes,
          addOns: row.addOns,
        };
        return {
          ...settings,
          _id,
          status,
          revision,
          timezone,
          generationError,
          lastGeneratedThrough,
          propertyName: property?.name ?? "",
        };
      }),
    );
    return {
      page,
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});
export const occurrences = query({
  args: {
    ...auth,
    scheduleId: v.id("residentialSchedules"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(
      v.object({
        _id: v.id("residentialOccurrences"),
        originalDate: v.string(),
        status: v.union(v.literal("generated"), v.literal("cancelled")),
        jobId: v.optional(v.id("jobs")),
        scheduledDate: v.optional(v.string()),
        jobStatus: v.optional(v.string()),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    await owned(ctx, actor, args.scheduleId);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      fail("page");
    const result = await ctx.db
      .query("residentialOccurrences")
      .withIndex("by_scheduleId_originalDate", (q) =>
        q.eq("scheduleId", args.scheduleId),
      )
      .order("desc")
      .paginate(args.paginationOpts);
    const page = await Promise.all(
      result.page.map(async (row) => {
        const job = row.jobId ? await ctx.db.get(row.jobId) : null;
        return {
          _id: row._id,
          originalDate: row.originalDate,
          status: row.status,
          jobId: row.jobId,
          scheduledDate: job?.scheduledDate,
          jobStatus: job?.status,
        };
      }),
    );
    return {
      page,
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

export const properties = query({
  args: { ...auth, paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(
      v.object({
        _id: v.id("properties"),
        name: v.string(),
        address: v.string(),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      fail("page");
    const result = await ctx.db
      .query("properties")
      .withIndex("by_companyId", (q) => q.eq("companyId", actor.companyId!))
      .paginate(args.paginationOpts);
    return {
      page: result.page
        .filter((p) => p.active && p.type === "residential")
        .map((p) => ({ _id: p._id, name: p.name, address: p.address })),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});
export const addOns = query({
  args: { ...auth, paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(
      v.object({
        _id: v.id("companyAddOns"),
        name: v.string(),
        unitLabel: v.optional(v.string()),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      fail("page");
    const result = await ctx.db
      .query("companyAddOns")
      .withIndex("by_companyId_active_displayOrder", (q) =>
        q.eq("companyId", actor.companyId!).eq("isActive", true),
      )
      .paginate(args.paginationOpts);
    return {
      page: result.page
        .filter((p) => !p.archivedAt)
        .map((p) => ({ _id: p._id, name: p.name, unitLabel: p.unitLabel })),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

import { resolvePropertyConditionRequirement } from "./lib/propertyConditionRequirements";
import { v, ConvexError } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  actorFor,
  owned,
  permissions,
  validate,
} from "./lib/residentialScheduleAccess";
import { localToday, plusDays, residentialDates } from "./lib/residentialDates";
import { slotOrdinal } from "./lib/recurrenceEpochs";
import { periodicCache } from "./lib/periodicRequirements";
import {
  readCapturedRequirements,
  legacyMaterializedSections,
  resolveExecutionRequirements,
} from "./lib/executionRequirements";
import type { ChecklistContent } from "./lib/checklistDefinitionModel";
import { getActiveTeamIdsForUser } from "./lib/teams";
import { requireActiveSubscription } from "./lib/subscriptionGating";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { sharedJobAccess } from "./lib/sharedJobAuthorization";

const issue = v.union(
  v.literal("reported"),
  v.literal("permissions"),
  v.literal("subscription"),
  v.literal("property"),
  v.literal("relationship"),
  v.literal("timezone"),
  v.literal("assignments"),
  v.literal("addOns"),
  v.literal("requirements"),
  v.literal("integrity"),
  v.literal("configuration"),
);
const task = v.object({
  label: v.string(),
  instructions: v.optional(v.string()),
  completionRequired: v.boolean(),
  photoRequired: v.boolean(),
  notesAllowed: v.boolean(),
  hasReference: v.boolean(),
});
const section = v.object({
  label: v.string(),
  kind: v.union(v.literal("base"), v.literal("addon"), v.literal("periodic")),
  tasks: v.array(task),
});
const operational = v.object({
  name: v.string(),
  quantity: v.optional(v.number()),
  unitLabel: v.optional(v.string()),
});
const periodic = v.object({ name: v.string(), slot: v.string() });
const card = v.object({
  key: v.string(),
  state: v.union(
    v.literal("saved"),
    v.literal("projected"),
    v.literal("review"),
    v.literal("restricted"),
    v.literal("missing"),
  ),
  originalDate: v.string(),
  currentDate: v.optional(v.string()),
  startTime: v.optional(v.string()),
  durationMinutes: v.optional(v.number()),
  type: v.string(),
  propertyName: v.string(),
  jobId: v.optional(v.id("jobs")),
  jobStatus: v.optional(v.string()),
  cancelled: v.boolean(),
  requirements: v.union(
    v.literal("captured"),
    v.literal("materialized"),
    v.literal("unavailable"),
    v.literal("projected"),
  ),
  baseSource: v.optional(v.string()),
  baseTasks: v.number(),
  addOns: v.array(operational),
  periodic: v.array(periodic),
  sections: v.array(section),
  hasMonthly: v.boolean(),
});
function sanitize(sections: ChecklistContent["sections"]) {
  return sections.map((s) => ({
    label: s.label,
    kind: s.periodic
      ? ("periodic" as const)
      : s.addOn
        ? ("addon" as const)
        : ("base" as const),
    tasks: s.tasks.map((t) => ({
      label: t.label,
      ...(t.instructions ? { instructions: t.instructions } : {}),
      completionRequired: t.completionRequired,
      photoRequired: t.photoRequired,
      notesAllowed: t.notesAllowed,
      hasReference: !!t.referencePhotoIds?.length,
    })),
  }));
}
function periodicNames(sections: ChecklistContent["sections"]) {
  const names = new Map<string, { name: string; slot: string }>();
  for (const section of sections)
    if (section.periodic)
      names.set(JSON.stringify(section.periodic), {
        name: section.periodic.name,
        slot: section.periodic.slotName,
      });
  return [...names.values()];
}
function addOns(job: Doc<"jobs">) {
  return (
    job.acceptedProposalAddOnSnapshots ??
    job.requiredAddOnSnapshots ??
    []
  ).map((line) => ({
    name: line.name,
    ...(line.quantity !== undefined ? { quantity: line.quantity } : {}),
    ...(line.unitLabel ? { unitLabel: line.unitLabel } : {}),
  }));
}
// Reuse current generation gates without preparing jobs or promising whole-batch success.
async function generationContext(
  ctx: QueryCtx,
  schedule: Doc<"residentialSchedules">,
) {
  const issues: (
    | "reported"
    | "permissions"
    | "subscription"
    | "property"
    | "relationship"
    | "timezone"
    | "assignments"
    | "addOns"
    | "configuration"
  )[] = [];
  if (schedule.generationError) issues.push("reported");
  try {
    await requireActiveSubscription(ctx, schedule.companyId);
    await requireSubscriptionOperation(
      ctx,
      schedule.companyId,
      "new_operational_work",
    );
  } catch {
    issues.push("subscription");
  }
  const company = await ctx.db.get(schedule.companyId);
  if (company?.timezone !== schedule.timezone) issues.push("timezone");
  const actor = await ctx.db.get(schedule.updatedBy);
  try {
    if (!actor || actor.companyId !== schedule.companyId)
      throw Error("Missing actor");
    permissions(actor);
  } catch {
    issues.push("permissions");
    return { issues, operational: null };
  }
  let validationStage:
    | "property"
    | "relationship"
    | "configuration"
    | "assignments"
    | "addOns" = "configuration";
  try {
    const result = await validate(ctx, actor!, schedule, (stage) => {
      validationStage = stage;
    });
    if (result.property.clientRelationshipId !== schedule.clientRelationshipId)
      issues.push("relationship");
    return { issues, operational: result.operational };
  } catch (error) {
    issues.push(validationStage);
    return { issues, operational: null };
  }
}
export const preview = query({
  args: {
    sessionToken: v.string(),
    userId: v.optional(v.id("users")),
    scheduleId: v.id("residentialSchedules"),
    offsetDays: v.optional(v.number()),
    days: v.optional(v.union(v.literal(1), v.literal(7), v.literal(14))),
    refreshMinute: v.number(),
  },
  returns: v.object({
    startDate: v.string(),
    endDate: v.string(),
    today: v.string(),
    timezone: v.string(),
    propertyName: v.string(),
    scheduleStatus: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("ended"),
    ),
    issues: v.array(issue),
    validationLimited: v.boolean(),
    overflow: v.boolean(),
    hasEarlier: v.boolean(),
    hasLater: v.boolean(),
    cards: v.array(card),
    monthlyConsumed: v.array(v.object({ name: v.string(), month: v.string() })),
  }),
  handler: async (ctx, args) => {
    const user = await actorFor(ctx, args),
      schedule = await owned(ctx, user, args.scheduleId);
    const offset = args.offsetDays ?? 0,
      days = args.days ?? 14;
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 89 ||
      !Number.isInteger(args.refreshMinute)
    )
      throw new ConvexError("upcoming.errors.window");
    let today: string;
    try {
      today = localToday(schedule.timezone);
    } catch {
      throw new ConvexError("upcoming.errors.timezone");
    }
    const startDate = plusDays(today, offset),
      endDate = plusDays(today, Math.min(offset + days - 1, 89));
    const parentProperty = await ctx.db.get(schedule.propertyId),
      propertyName =
        parentProperty?.companyId === user.companyId ? parentProperty.name : "";
    const context = await generationContext(ctx, schedule);
    const issues: Set<
      | "reported"
      | "permissions"
      | "subscription"
      | "property"
      | "relationship"
      | "timezone"
      | "assignments"
      | "addOns"
      | "requirements"
      | "integrity"
      | "configuration"
    > = new Set(context.issues);
    const propertyCache = new Map<string, Doc<"properties"> | null>([
      [schedule.propertyId, parentProperty],
    ]);
    const teamIds =
      user.role === "manager" && !user.canSeeAllJobs
        ? await getActiveTeamIdsForUser(ctx, user._id, user.companyId)
        : new Set<string>();
    const visible = (job: {
      cleanerIds: Doc<"jobs">["cleanerIds"];
      assignedTeamId?: Doc<"jobs">["assignedTeamId"];
      assignedManagerId?: Doc<"jobs">["assignedManagerId"];
    }) =>
      user.role === "owner" ||
      user.canSeeAllJobs === true ||
      job.cleanerIds.includes(user._id) ||
      job.assignedManagerId === user._id ||
      (!!job.assignedTeamId && teamIds.has(job.assignedTeamId));
    const canProject = visible(schedule);
    const result = (
      cards: (typeof card.type)[] = [],
      overflow = false,
      monthlyConsumed: { name: string; month: string }[] = [],
    ) => ({
      startDate,
      endDate,
      today,
      timezone: schedule.timezone,
      propertyName,
      scheduleStatus: schedule.status,
      issues: [...issues],
      validationLimited: true,
      overflow,
      hasEarlier: offset > 0,
      hasLater: endDate < plusDays(today, 89),
      cards,
      monthlyConsumed,
    });
    // Union the original ledger window with moved-in current dates; never infer from mutable dates.
    const original = await ctx.db
      .query("residentialOccurrences")
      .withIndex("by_scheduleId_originalDate", (q) =>
        q
          .eq("scheduleId", schedule._id)
          .gte("originalDate", startDate)
          .lte("originalDate", endDate),
      )
      .take(21);
    const current = await ctx.db
      .query("jobs")
      .withIndex("by_residentialScheduleId_scheduledDate", (q) =>
        q
          .eq("residentialScheduleId", schedule._id)
          .gte("scheduledDate", startDate)
          .lte("scheduledDate", endDate),
      )
      .take(21);
    if (original.length > 20 || current.length > 20) return result([], true);
    const originals = new Map(original.map((row) => [row.originalDate, row]));
    const jobs = new Map(current.map((job) => [job._id, job]));
    for (const row of original) {
      if (row.companyId !== user.companyId) {
        issues.add("integrity");
        continue;
      }
      if (row.jobId && !jobs.has(row.jobId)) {
        const job = await ctx.db.get(row.jobId);
        if (job) jobs.set(job._id, job);
      }
    }
    if (jobs.size > 20) return result([], true);
    const cards: (typeof card.type)[] = [];
    // Fail the entire window explicitly rather than silently dropping saved jobs.
    let contentBytes = 0;
    const seenBodies = new Set<string>();
    const accountContent = (
      key: string,
      sections: ChecklistContent["sections"],
    ) => {
      if (!seenBodies.has(key)) {
        contentBytes += new TextEncoder().encode(
          JSON.stringify(sections),
        ).byteLength;
        seenBodies.add(key);
      }
      return contentBytes <= 2 * 1024 * 1024;
    };
    const visited = new Set<string>();
    for (const job of jobs.values()) {
      if (
        job.companyId !== user.companyId ||
        job.residentialScheduleId !== schedule._id
      ) {
        issues.add("integrity");
        continue;
      }
      const occurrence = job.residentialOccurrenceId
        ? await ctx.db.get(job.residentialOccurrenceId)
        : null;
      if (
        occurrence &&
        (occurrence.companyId !== job.companyId ||
          occurrence.scheduleId !== schedule._id ||
          occurrence.jobId !== job._id)
      ) {
        issues.add("integrity");
        continue;
      }
      const originalDate =
        occurrence?.originalDate ?? job.originalOccurrenceDate;
      if (!originalDate) {
        issues.add("integrity");
        continue;
      }
      visited.add(originalDate);
      if (!visible(job)) {
        cards.push({
          key: "restricted:" + originalDate,
          state: "restricted",
          originalDate,
          type: schedule.type,
          propertyName,
          requirements: "unavailable",
          baseTasks: 0,
          addOns: [],
          periodic: [],
          sections: [],
          cancelled: false,
          hasMonthly: false,
        });
        continue;
      }
      let sections: ChecklistContent["sections"] = [],
        requirements: "captured" | "materialized" | "unavailable" =
          "unavailable",
        baseSource: string | undefined,
        hasMonthly = false;
      try {
        if (!(await sharedJobAccess(ctx, job)).allowed)
          throw Error("Shared job requires review");
        const captured = await readCapturedRequirements(ctx, job);
        if (captured) {
          sections = captured.sections.filter(
            (s) =>
              !s.propertyConditionCheck ||
              captured.snapshot.requiresPropertyConditionCheck,
          );
          requirements = "captured";
          baseSource = captured.snapshot.source;
          hasMonthly = !!captured.snapshot.periodicRevisions?.some(
            (row) => row.monthly,
          );
        } else {
          const materialized = await legacyMaterializedSections(ctx, job);
          if (materialized) {
            sections = materialized;
            requirements = "materialized";
            baseSource = "legacy";
          }
        }
        if (!accountContent(job.executionSnapshotId ?? job._id, sections))
          return result([], true);
      } catch {
        issues.add("integrity");
      }
      if (job.propertyId && !propertyCache.has(job.propertyId))
        propertyCache.set(job.propertyId, await ctx.db.get(job.propertyId));
      const property = job.propertyId
        ? propertyCache.get(job.propertyId)
        : null;
      cards.push({
        key: "saved:" + job._id,
        state: "saved",
        originalDate,
        currentDate: job.scheduledDate,
        startTime: job.startTime,
        durationMinutes: job.durationMinutes,
        type: job.type,
        propertyName:
          property?.companyId === user.companyId ? property.name : propertyName,
        jobId: job._id,
        jobStatus: job.status,
        cancelled:
          occurrence?.status === "cancelled" || job.status === "cancelled",
        requirements,
        baseSource,
        baseTasks: sections
          .filter((s) => !s.addOn && !s.periodic)
          .reduce((n, s) => n + s.tasks.length, 0),
        addOns: addOns(job),
        periodic: periodicNames(sections),
        sections: sanitize(sections),
        hasMonthly,
      });
    }
    for (const row of original)
      if (!visited.has(row.originalDate)) {
        issues.add("integrity");
        cards.push({
          key: "missing:" + row.originalDate,
          state: "missing",
          originalDate: row.originalDate,
          type: schedule.type,
          propertyName,
          requirements: "unavailable",
          baseTasks: 0,
          addOns: [],
          periodic: [],
          sections: [],
          cancelled: row.status === "cancelled",
          hasMonthly: false,
        });
      }
    // Saved captures above are authoritative. Only ungenerated slots use current configuration.
    const conditionRequired = await resolvePropertyConditionRequirement(ctx, {
      companyId: schedule.companyId,
      propertyId:
        parentProperty?.companyId === schedule.companyId
          ? schedule.propertyId
          : undefined,
    });
    const cache = periodicCache();
    const epoch = schedule.currentEpochId
      ? await ctx.db.get(schedule.currentEpochId)
      : null;
    const blocked =
      [...issues].some((code) => code !== "reported" && code !== "integrity") ||
      !context.operational;
    let dates: string[] = [];
    if (schedule.status === "active")
      try {
        dates = residentialDates(schedule, startDate, endDate);
      } catch {
        issues.add("configuration");
      }
    for (const originalDate of dates) {
      if (originals.has(originalDate) || visited.has(originalDate)) continue;
      const base = {
        key: "projected:" + originalDate,
        state: canProject ? ("projected" as const) : ("restricted" as const),
        originalDate,
        currentDate: originalDate,
        startTime: schedule.startTime,
        durationMinutes: schedule.durationMinutes,
        type: schedule.type,
        propertyName,
        cancelled: false,
        requirements: "projected" as const,
        baseTasks: 0,
        addOns: [] as (typeof operational.type)[],
        periodic: [] as (typeof periodic.type)[],
        sections: [] as (typeof section.type)[],
        hasMonthly: false,
      };
      if (!canProject) {
        cards.push({
          ...base,
          requirements: "unavailable",
          currentDate: undefined,
          startTime: undefined,
          durationMinutes: undefined,
        });
        continue;
      }
      if (blocked) {
        cards.push({ ...base, state: "review", requirements: "unavailable" });
        continue;
      }
      try {
        if (
          epoch &&
          (epoch.companyId !== schedule.companyId ||
            epoch.scheduleId !== schedule._id)
        )
          throw Error("Invalid epoch");
        const applicable =
          epoch && originalDate >= epoch.firstDate ? epoch : null;
        const resolved = await resolveExecutionRequirements(
          ctx,
          {
            companyId: schedule.companyId,
            propertyId: schedule.propertyId,
            type: schedule.type,
            requiredAddOnSnapshots: context.operational!,
            ...(applicable
              ? {
                  residentialScheduleId: schedule._id,
                  residentialEpochId: applicable._id,
                  residentialSlot: slotOrdinal(applicable, originalDate),
                  originalOccurrenceDate: originalDate,
                }
              : {}),
          },
          { periodicCache: cache },
        );
        resolved.sections = resolved.sections.filter(
          (s) => !s.propertyConditionCheck || conditionRequired,
        );
        if (!accountContent("projected:" + originalDate, resolved.sections))
          return result([], true);
        cards.push({
          ...base,
          baseSource: resolved.source,
          baseTasks: resolved.sections
            .filter((s) => !s.addOn && !s.periodic)
            .reduce((n, s) => n + s.tasks.length, 0),
          addOns: context.operational!.map(({ name, quantity, unitLabel }) => ({
            name,
            quantity,
            unitLabel,
          })),
          periodic: periodicNames(resolved.sections),
          sections: sanitize(resolved.sections),
          hasMonthly: resolved.periodicRevisions.some((r) => r.monthly),
        });
      } catch {
        issues.add("requirements");
        cards.push({ ...base, state: "review", requirements: "unavailable" });
      }
    }
    const monthlyConsumed: { name: string; month: string }[] = [];
    if (canProject)
      for (const rule of cache.rules ?? []) {
        if (rule.companyId !== user.companyId || !rule.currentRevisionId)
          continue;
        const revision = cache.revisions.get(rule.currentRevisionId);
        if (revision?.cadence !== "monthly") continue;
        for (const month of new Set([
          startDate.slice(0, 7),
          endDate.slice(0, 7),
        ])) {
          const claim = await ctx.db
            .query("periodicMonthClaims")
            .withIndex("by_ruleId_month", (q) =>
              q.eq("ruleId", rule._id).eq("month", month),
            )
            .unique();
          if (
            claim &&
            claim.companyId === user.companyId &&
            claim.scheduleId === schedule._id
          )
            monthlyConsumed.push({ name: revision.name, month });
        }
      }
    cards.sort(
      (a, b) =>
        (a.currentDate ?? a.originalDate).localeCompare(
          b.currentDate ?? b.originalDate,
        ) || a.key.localeCompare(b.key),
    );
    if (
      new TextEncoder().encode(JSON.stringify(cards)).byteLength >
      2 * 1024 * 1024
    )
      return result([], true);
    return result(cards, false, monthlyConsumed);
  },
});

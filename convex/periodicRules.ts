import { v, ConvexError } from "convex/values";
import {
  query,
  mutation,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { cadence } from "./lib/periodicModel";
import {
  checklistEdit,
  checklistContentValidator,
} from "./lib/checklistDefinitionModel";
import {
  requireChecklistManager,
  insertChecklist,
} from "./lib/checklistDefinitions";
import { validateChecklistEdit } from "./lib/checklistDefinitionValidation";
import { hasOwnerOrManagerPermission } from "./lib/auth";
import { requireActiveSubscription } from "./lib/subscriptionGating";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { ensureEpoch, firstPlanned } from "./lib/recurrenceEpochs";
import { civilDate, localToday, plusDays } from "./lib/residentialDates";
import { logAudit } from "./lib/helpers";
const auth = {
  sessionToken: v.string(),
  userId: v.optional(v.id("users")),
  scheduleId: v.id("residentialSchedules"),
};
export async function periodicManager(
  ctx: QueryCtx | MutationCtx,
  args: {
    sessionToken: string;
    userId?: Id<"users">;
    scheduleId: Id<"residentialSchedules">;
  },
) {
  const user = await requireChecklistManager(
    ctx,
    args.sessionToken,
    args.userId,
  );
  if (
    !hasOwnerOrManagerPermission(user, "canManageSchedule") ||
    !hasOwnerOrManagerPermission(user, "canCreateJobs")
  )
    throw new ConvexError("periodic.errors.permission");
  const schedule = await ctx.db.get(args.scheduleId);
  if (!schedule || schedule.companyId !== user.companyId)
    throw new ConvexError("periodic.errors.access");
  return { user, schedule };
}
const slotView = v.object({
  key: v.string(),
  name: v.string(),
  checklistRevisionId: v.id("checklistRevisions"),
  content: checklistContentValidator,
});
export const list = query({
  args: auth,
  returns: v.array(
    v.object({
      id: v.id("periodicRules"),
      enabled: v.boolean(),
      revisionId: v.id("periodicRuleRevisions"),
      name: v.string(),
      cadence,
      every: v.number(),
      effectiveDate: v.string(),
      slots: v.array(slotView),
    }),
  ),
  handler: async (ctx, args) => {
    const { user } = await periodicManager(ctx, args);
    const rules = await ctx.db
      .query("periodicRules")
      .withIndex("by_scheduleId_enabled", (q) =>
        q.eq("scheduleId", args.scheduleId),
      )
      .take(33);
    if (rules.length > 32) throw new ConvexError("periodic.errors.bounds");
    return Promise.all(
      rules.map(async (rule) => {
        const revision = rule.currentRevisionId
          ? await ctx.db.get(rule.currentRevisionId)
          : null;
        if (
          !revision ||
          revision.companyId !== user.companyId ||
          revision.ruleId !== rule._id
        )
          throw new ConvexError("periodic.errors.access");
        const slots = await Promise.all(
          revision.slots.map(async (slot) => {
            const content = await ctx.db.get(slot.checklistRevisionId);
            if (!content || content.companyId !== user.companyId)
              throw new ConvexError("periodic.errors.access");
            return {
              ...slot,
              content: {
                name: content.name,
                purpose: content.purpose,
                applicability: content.applicability,
                sections: content.sections,
              },
            };
          }),
        );
        return {
          id: rule._id,
          enabled: rule.enabled,
          revisionId: revision._id,
          name: revision.name,
          cadence: revision.cadence,
          every: revision.every,
          effectiveDate: revision.effectiveDate,
          slots,
        };
      }),
    );
  },
});
export const save = mutation({
  args: {
    ...auth,
    ruleId: v.optional(v.id("periodicRules")),
    expectedRevisionId: v.union(v.id("periodicRuleRevisions"), v.null()),
    name: v.string(),
    cadence,
    every: v.number(),
    enabled: v.boolean(),
    effectiveDate: v.optional(v.string()),
    slots: v.array(
      v.object({
        key: v.union(v.string(), v.null()),
        name: v.string(),
        content: checklistEdit,
      }),
    ),
  },
  returns: v.id("periodicRules"),
  handler: async (ctx, args) => {
    const { user, schedule } = await periodicManager(ctx, args);
    await requireActiveSubscription(ctx, user.companyId);
    await requireSubscriptionOperation(
      ctx,
      user.companyId,
      "operational_configuration",
    );
    const property = await ctx.db.get(schedule.propertyId);
    if (
      !property ||
      property.companyId !== user.companyId ||
      !property.active ||
      property.type !== "residential"
    )
      throw new ConvexError("periodic.errors.access");
    if (schedule.status === "ended")
      throw new ConvexError("periodic.errors.ended");
    const rule = args.ruleId ? await ctx.db.get(args.ruleId) : null;
    if (
      args.ruleId &&
      (!rule ||
        rule.companyId !== user.companyId ||
        rule.scheduleId !== schedule._id)
    )
      throw new ConvexError("periodic.errors.access");
    if ((rule?.currentRevisionId ?? null) !== args.expectedRevisionId)
      throw new ConvexError("periodic.errors.stale");
    if (
      !args.name.trim() ||
      args.name.length > 100 ||
      !Number.isInteger(args.every) ||
      args.every < 1 ||
      args.every > 52 ||
      args.slots.length < 1 ||
      (args.cadence === "rotation" && args.slots.length < 2) ||
      args.slots.length > 8 ||
      (args.cadence !== "rotation" && args.slots.length !== 1)
    )
      throw new ConvexError("periodic.errors.bounds");
    const all = await ctx.db
      .query("periodicRules")
      .withIndex("by_scheduleId_enabled", (q) =>
        q.eq("scheduleId", schedule._id),
      )
      .take(33);
    if (
      all.length > 32 ||
      (!rule && all.length >= 32) ||
      (args.enabled &&
        all.filter((r) => r.enabled && r._id !== rule?._id).length >= 8)
    )
      throw new ConvexError("periodic.errors.bounds");
    const previous = rule?.currentRevisionId
      ? await ctx.db.get(rule.currentRevisionId)
      : null;
    const epochId = await ensureEpoch(ctx, schedule, user._id);
    const epoch = (await ctx.db.get(epochId))!;
    let effectiveDate = previous?.effectiveDate;
    if (!effectiveDate) {
      const last = await ctx.db
        .query("residentialOccurrences")
        .withIndex("by_scheduleId_originalDate", (q) =>
          q.eq("scheduleId", schedule._id),
        )
        .order("desc")
        .first();
      const today = localToday(schedule.timezone);
      let from =
        last && last.originalDate >= today
          ? plusDays(last.originalDate, 1)
          : today;
      if (args.effectiveDate) {
        try {
          civilDate(args.effectiveDate);
        } catch {
          throw new ConvexError("periodic.errors.date");
        }
        if (args.effectiveDate > from) from = args.effectiveDate;
      }
      if (epoch.firstDate > from) from = epoch.firstDate;
      effectiveDate = firstPlanned(epoch, from);
    }
    const keySet = new Set<string>();
    let totalTasks = 0,
      totalSections = 0,
      totalRefs = 0,
      totalBytes = 0;
    const slots = [];
    for (const slot of args.slots) {
      if (!slot.name.trim() || slot.name.length > 100)
        throw new ConvexError("periodic.errors.bounds");
      const key = slot.key ?? crypto.randomUUID();
      if (
        keySet.has(key) ||
        key.length > 100 ||
        (slot.key && !previous?.slots.some((s) => s.key === key))
      )
        throw new ConvexError("periodic.errors.bounds");
      keySet.add(key);
      const oldSlot = slot.key
        ? previous?.slots.find((s) => s.key === slot.key)
        : null;
      const parentContent = oldSlot
        ? await ctx.db.get(oldSlot.checklistRevisionId)
        : undefined;
      const content = validateChecklistEdit(
        slot.content,
        parentContent ?? undefined,
      );
      if (
        content.purpose !== "add_on" ||
        content.sections.some((s) => s.propertyConditionCheck) ||
        content.applicability.jobTypes.length !== 1 ||
        content.applicability.jobTypes[0] !== schedule.type ||
        content.applicability.propertyTypes.length !== 1 ||
        content.applicability.propertyTypes[0] !== "residential"
      )
        throw new ConvexError("periodic.errors.content");
      totalTasks += content.sections.reduce((n, s) => n + s.tasks.length, 0);
      totalSections += content.sections.length;
      totalRefs += content.sections.reduce(
        (n, s) =>
          n +
          s.tasks.reduce((a, t) => a + (t.referencePhotoIds?.length ?? 0), 0),
        0,
      );
      totalBytes += new TextEncoder().encode(JSON.stringify(content)).length;
      if (
        totalTasks > 100 ||
        totalSections > 20 ||
        totalRefs > 20 ||
        totalBytes > 65536
      )
        throw new ConvexError("periodic.errors.bounds");
      const saved = await insertChecklist(ctx, user, content, {
        scopePropertyId: schedule.propertyId,
      });
      slots.push({
        key,
        name: slot.name.trim(),
        checklistRevisionId: saved.revisionId,
      });
    }
    const id = rule
      ? rule._id
      : await ctx.db.insert("periodicRules", {
          companyId: user.companyId,
          scheduleId: schedule._id,
          key: crypto.randomUUID(),
          enabled: args.enabled,
          currentRevisionId: null,
          createdAt: Date.now(),
          createdBy: user._id,
        });
    const revisionId = await ctx.db.insert("periodicRuleRevisions", {
      companyId: user.companyId,
      ruleId: id,
      parentRevisionId: previous?._id,
      name: args.name.trim(),
      enabled: args.enabled,
      cadence: args.cadence,
      every: args.every,
      effectiveDate,
      slots,
      createdAt: Date.now(),
      createdBy: user._id,
    });
    await ctx.db.patch(id, {
      enabled: args.enabled,
      currentRevisionId: revisionId,
    });
    await logAudit(ctx, {
      companyId: user.companyId,
      userId: user._id,
      action: "publish_periodic_rule",
      entityType: "periodic_rule",
      entityId: id,
      details: JSON.stringify({ revisionId, enabled: args.enabled }),
    });
    return id;
  },
});

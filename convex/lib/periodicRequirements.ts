import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { ChecklistContent } from "./checklistDefinitionModel";
import { slotOrdinal, firstPlanned } from "./recurrenceEpochs";
import { validateComposedRequirements } from "./addOnRequirements";
import type { Infer } from "convex/values";
import { periodicProvenance } from "./periodicModel";
type Context = Pick<Doc<"jobs">, "companyId" | "type"> &
  Partial<
    Pick<
      Doc<"jobs">,
      | "residentialScheduleId"
      | "residentialEpochId"
      | "residentialSlot"
      | "originalOccurrenceDate"
      | "sharedFromJobId"
    >
  >;
export type PeriodicCache = {
  scheduleId?: Id<"residentialSchedules">;
  preparedBodies?: Set<string>;
  preparedBytes?: number;
  rules?: Doc<"periodicRules">[];
  revisions: Map<string, Doc<"periodicRuleRevisions"> | null>;
  checklists: Map<string, Doc<"checklistRevisions"> | null>;
};
export const periodicCache = (): PeriodicCache => ({
  revisions: new Map(),
  checklists: new Map(),
});
export async function composePeriodicRequirements(
  ctx: QueryCtx | MutationCtx,
  job: Context,
  base: ChecklistContent["sections"],
  cache = periodicCache(),
) {
  const revisions: Infer<typeof periodicProvenance>[] = [];
  const sections = [...base];
  if (
    job.sharedFromJobId ||
    !job.residentialEpochId ||
    !job.residentialScheduleId ||
    !job.originalOccurrenceDate ||
    !job.residentialSlot
  )
    return { sections, periodicRevisions: revisions };
  const epoch = await ctx.db.get(job.residentialEpochId);
  if (
    !epoch ||
    epoch.companyId !== job.companyId ||
    epoch.scheduleId !== job.residentialScheduleId ||
    slotOrdinal(epoch, job.originalOccurrenceDate) !== job.residentialSlot
  )
    throw Error("periodic.errors.identity");
  if (cache.scheduleId && cache.scheduleId !== job.residentialScheduleId)
    throw Error("Invalid periodic cache");
  cache.scheduleId = job.residentialScheduleId;
  const rules =
    cache.rules ??
    (await ctx.db
      .query("periodicRules")
      .withIndex("by_scheduleId_enabled", (q) =>
        q.eq("scheduleId", job.residentialScheduleId!).eq("enabled", true),
      )
      .take(9));
  cache.rules = rules;
  if (rules.length > 8) throw Error("periodic.errors.bounds");
  for (const rule of rules) {
    if (rule.companyId !== job.companyId || !rule.currentRevisionId)
      throw Error("periodic.errors.access");
    let revision = cache.revisions.get(rule.currentRevisionId);
    if (revision === undefined) {
      revision = await ctx.db.get(rule.currentRevisionId);
      cache.revisions.set(rule.currentRevisionId, revision);
    }
    if (
      !revision ||
      revision.companyId !== job.companyId ||
      revision.ruleId !== rule._id
    )
      throw Error("periodic.errors.access");
    if (job.originalOccurrenceDate < revision.effectiveDate) continue;
    let index = 0;
    if (
      revision.cadence === "nth" &&
      job.residentialSlot % revision.every !== 0
    )
      continue;
    if (revision.cadence === "rotation")
      index = (job.residentialSlot - 1) % revision.slots.length;
    if (revision.cadence === "monthly") {
      const month = job.originalOccurrenceDate.slice(0, 7);
      let start = month + "-01";
      if (revision.effectiveDate > start) start = revision.effectiveDate;
      if (epoch.firstDate > start) start = epoch.firstDate;
      if (firstPlanned(epoch, start) !== job.originalOccurrenceDate) continue;
      const claim = await ctx.db
        .query("periodicMonthClaims")
        .withIndex("by_ruleId_month", (q) =>
          q.eq("ruleId", rule._id).eq("month", month),
        )
        .unique();
      if (claim && claim.originalDate !== job.originalOccurrenceDate) continue;
    }
    const slot = revision.slots[index];
    if (!slot) throw Error("periodic.errors.content");
    let content = cache.checklists.get(slot.checklistRevisionId);
    if (content === undefined) {
      content = await ctx.db.get(slot.checklistRevisionId);
      cache.checklists.set(slot.checklistRevisionId, content);
    }
    if (
      !content ||
      content.companyId !== job.companyId ||
      content.purpose !== "add_on" ||
      !content.applicability.jobTypes.includes(job.type) ||
      !content.applicability.propertyTypes.includes("residential")
    )
      throw Error("periodic.errors.content");
    const prefix = "periodic:" + rule.key + ":" + slot.key + ":";
    for (const section of content.sections) {
      const key = prefix + section.key;
      sections.push({
        key,
        label: section.label,
        periodic: { name: revision.name, slotName: slot.name },
        tasks: section.tasks.map((task) => ({
          ...task,
          key: prefix + task.key,
        })),
      });
      revisions.push({
        ruleId: rule._id,
        revisionId: revision._id,
        slotKey: slot.key,
        sectionKey: key,
        checklistRevisionId: content._id,
        monthly: revision.cadence === "monthly",
      });
    }
    validateComposedRequirements(sections);
  }
  return { sections, periodicRevisions: revisions };
}
export async function claimPeriodicMonths(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  revisions: Infer<typeof periodicProvenance>[],
) {
  if (
    !job.residentialScheduleId ||
    !job.originalOccurrenceDate ||
    job.sharedFromJobId
  )
    return;
  const seen = new Set<string>();
  for (const revision of revisions) {
    if (!revision.monthly || seen.has(revision.ruleId)) continue;
    seen.add(revision.ruleId);
    const month = job.originalOccurrenceDate.slice(0, 7);
    const old = await ctx.db
      .query("periodicMonthClaims")
      .withIndex("by_ruleId_month", (q) =>
        q.eq("ruleId", revision.ruleId).eq("month", month),
      )
      .unique();
    if (old) {
      if (
        old.companyId !== job.companyId ||
        old.scheduleId !== job.residentialScheduleId ||
        old.originalDate !== job.originalOccurrenceDate ||
        old.jobId !== job._id
      )
        throw Error("periodic.errors.month");
    } else
      await ctx.db.insert("periodicMonthClaims", {
        companyId: job.companyId,
        scheduleId: job.residentialScheduleId,
        ruleId: revision.ruleId,
        month,
        originalDate: job.originalOccurrenceDate,
        jobId: job._id,
        revisionId: revision.revisionId,
        createdAt: Date.now(),
      });
  }
}

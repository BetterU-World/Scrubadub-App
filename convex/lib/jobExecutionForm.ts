import { requireSharedJobAccepted } from "./sharedJobAuthorization";
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { getFormTemplate } from "./constants";
import { isPropertyConditionSection, jobRequiresPropertyConditionCheck } from "./propertyConditionRequirements";
import { resolveChecklistDefault } from "./checklistDefaultResolution";
import { readCapturedRequirements } from "./executionRequirements";

/** Ensures every execution path shares one canonical job form and checklist. */
export async function ensureJobExecutionForm(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  executorId: Id<"users">,
) {
  await requireSharedJobAccepted(ctx, job);
  const existing = await ctx.db
    .query("forms")
    .withIndex("by_jobId", (q) => q.eq("jobId", job._id))
    .first();
  if (existing) {
    if (job.status === "rework_requested" && existing.status === "rework_requested") {
      await ctx.db.patch(existing._id, { status: "in_progress", submittedAt: undefined });
    }
    return existing._id;
  }

  const captured = await readCapturedRequirements(ctx, job);
  if (captured) {
    const formId = await ctx.db.insert("forms", {
      jobId: job._id, companyId: job.companyId, cleanerId: executorId, status: "in_progress",
      executionSnapshotId: captured.snapshot._id,
      ...(captured.snapshot.revisionId ? { definitionId: captured.snapshot.definitionId, definitionRevisionId: captured.snapshot.revisionId } : {}),
    });
    let order = 0;
    for (const section of captured.sections) {
      if (section.propertyConditionCheck && !captured.snapshot.requiresPropertyConditionCheck) continue;
      for (const task of section.tasks) await ctx.db.insert("formItems", {
        formId, periodic: section.periodic, addOn: section.addOn, section: section.label, sectionKey: section.key, itemName: task.label, taskKey: task.key,
        instructions: task.instructions, referencePhotoIds: task.referencePhotoIds, completionRequired: task.completionRequired, photoRequired: task.photoRequired, notesAllowed: task.notesAllowed,
        completed: false, isRedFlag: false, order: order++,
      });
    }
    return formId;
  }
  const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
  // Legacy jobs only: preserve SEV2-01B first-materialization selection and its
  // shared/propertyless fallback. Never fabricate a historical snapshot.
  const binding = !job.sharedFromJobId && property?.companyId === job.companyId
    ? await ctx.db.query("checklistDefaults").withIndex("by_companyId_jobType_propertyType", q =>
      q.eq("companyId", job.companyId).eq("jobType", job.type).eq("propertyType", property.type)).unique()
    : null;
  const resolved = binding ? await resolveChecklistDefault(ctx, binding) : null;
  const revision = resolved?.status === "valid" ? resolved.revision : null;
  const formId = await ctx.db.insert("forms", {
    jobId: job._id,
    companyId: job.companyId,
    cleanerId: executorId,
    status: "in_progress",
    ...(revision ? { definitionId: revision.definitionId, definitionRevisionId: revision._id } : {}),
  });
  if (revision) {
    let order = 0;
    for (const section of revision.sections) {
      if (section.propertyConditionCheck && !jobRequiresPropertyConditionCheck(job)) continue;
      for (const task of section.tasks) {
        await ctx.db.insert("formItems", {
          formId, section: section.label, sectionKey: section.key, itemName: task.label, taskKey: task.key,
          instructions: task.instructions, referencePhotoIds: task.referencePhotoIds, completionRequired: task.completionRequired,
          photoRequired: task.photoRequired, notesAllowed: task.notesAllowed,
          completed: false, isRedFlag: false, order: order++,
        });
      }
    }
    return formId;
  }
  const template = getFormTemplate(job.type, property?.type).filter(
    (section) => jobRequiresPropertyConditionCheck(job) || !isPropertyConditionSection(section.section),
  );
  let order = 0;
  for (const section of template) {
    for (const itemName of section.items) {
      await ctx.db.insert("formItems", {
        formId,
        section: section.section,
        itemName,
        completed: false,
        isRedFlag: false,
        order: order++,
      });
    }
  }
  return formId;
}

import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { hasOwnerOrManagerPermission } from "./lib/auth";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireChecklistManager } from "./lib/checklistDefinitions";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { restrictedOperations, requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { captureJobRequirements, readCapturedRequirements, resolveExecutionRequirements } from "./lib/executionRequirements";
import { checklistSection } from "./lib/checklistDefinitionModel";
import { requirementSource } from "./lib/executionRequirementsModel";
import { recipientSharedJob } from "./lib/sharedJobAuthorization";
import { logAudit } from "./lib/helpers";
import type { ChecklistContent } from "./lib/checklistDefinitionModel";

// Database object field order is not a semantic checklist difference.
async function comparisonDigest(sections: ChecklistContent["sections"]) {
  const value = sections.map(section => [section.key, section.label, section.propertyConditionCheck ?? false, section.addOn ?? null, section.periodic ?? null,
    section.tasks.map(task => [task.key, task.label, task.instructions ?? "", task.completionRequired, task.photoRequired, task.notesAllowed, task.referencePhotoIds ?? []])]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export const get = query({
  args: { sessionToken: v.string(), userId: v.optional(v.id("users")), jobId: v.id("jobs") },
  returns: v.union(v.null(), v.object({ snapshotId: v.id("jobExecutionSnapshots"), source: requirementSource,
    capturedAt: v.number(), previousSnapshotId: v.union(v.id("jobExecutionSnapshots"), v.null()),
    definitionId: v.union(v.id("checklistDefinitions"), v.null()), revisionId: v.union(v.id("checklistRevisions"), v.null()),
    requiresPropertyConditionCheck: v.boolean(), sections: v.array(checklistSection) })),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== user.companyId) throw new Error("Job not found or access denied");
    const captured = await readCapturedRequirements(ctx, job);
    if (!captured) return null;
    return { snapshotId: captured.snapshot._id, source: captured.snapshot.source, capturedAt: captured.snapshot.capturedAt,
      previousSnapshotId: captured.snapshot.previousSnapshotId ?? null, definitionId: captured.snapshot.definitionId ?? null,
      revisionId: captured.snapshot.revisionId ?? null, requiresPropertyConditionCheck: captured.snapshot.requiresPropertyConditionCheck, sections: captured.sections };
  },
});

export const refresh = mutation({
  args: { sessionToken: v.string(), userId: v.optional(v.id("users")), jobId: v.id("jobs"),
    expectedSnapshotId: v.union(v.id("jobExecutionSnapshots"), v.null()), requestId: v.string(), expectedApplicableVersion: v.optional(v.string()) },
  returns: v.id("jobExecutionSnapshots"),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    // Changing job requirements needs both configuration and scheduling authority.
    await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSchedule");
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== user.companyId) throw new Error("Job not found or access denied");
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(args.requestId)) throw new Error("Invalid refresh request ID");
    const replay = await ctx.db.query("jobExecutionSnapshots").withIndex("by_jobId_refreshRequestId", q =>
      q.eq("jobId", job._id).eq("refreshRequestId", args.requestId)).unique();
    if (replay) {
      if ((replay.previousSnapshotId ?? null) !== args.expectedSnapshotId) throw new Error("Refresh request ID already used");
      return replay._id; // A retry does not change current requirements, even after work starts.
    }
    if ((job.executionSnapshotId ?? null) !== args.expectedSnapshotId) throw new Error("Job requirements changed; reload before refreshing");
    if (job.executionSnapshotId) await readCapturedRequirements(ctx, job);
    const reason = await refreshIneligibility(ctx, job);
    if (reason) throw new Error(reason === "shared" ? "Transferred partner requirements cannot be refreshed by the receiving company" : reason === "evidence" ? "Jobs with forms, inspections or execution evidence cannot refresh requirements" : "Only future jobs without execution activity can refresh requirements");
    if (args.expectedApplicableVersion) {
      const applicable = await resolveExecutionRequirements(ctx, job);
      if (args.expectedApplicableVersion !== JSON.stringify([applicable.source, applicable.revision?._id ?? null, await comparisonDigest(applicable.sections), applicable.addOnRevisions, applicable.periodicRevisions])) throw new Error("Job requirements changed; review the current standard before refreshing");
    }
    const snapshotId = await captureJobRequirements(ctx, job._id, { actorId: user._id, refreshRequestId: args.requestId });
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "refresh_job_requirements", entityType: "job", entityId: job._id,
      details: JSON.stringify({ previousSnapshotId: job.executionSnapshotId ?? null, snapshotId, requestId: args.requestId }) });
    return snapshotId;
  },
});

export const previewRefresh = query({
  args: { sessionToken: v.string(), userId: v.optional(v.id("users")), jobId: v.id("jobs"), refreshMinute: v.number() },
  returns: v.object({ reason: v.union(v.null(), v.literal("permission"), v.literal("subscription"), v.literal("shared"), v.literal("activity"), v.literal("evidence")),
    applicable: v.union(v.null(), v.object({ referenceRevisions: v.array(v.object({ sectionKey: v.string(), revisionId: v.id("checklistRevisions") })), source: requirementSource, revisionId: v.union(v.id("checklistRevisions"), v.null()), name: v.string(), sections: v.array(checklistSection), version: v.string(), requiresPropertyConditionCheck: v.boolean() })), differs: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== user.companyId) throw new Error("Job not found or access denied");
    const reason = !hasOwnerOrManagerPermission(user, "canManageSchedule") ? "permission" as const
      : await restrictedOperations(ctx, user.companyId) ? "subscription" as const : await refreshIneligibility(ctx, job);
    if (reason) return { reason, applicable: null, differs: false };
    const resolved = await resolveExecutionRequirements(ctx, job);
    const saved = await readCapturedRequirements(ctx, job);
    const differs = !saved || saved.snapshot.source !== resolved.source || (saved.snapshot.revisionId ?? saved.snapshot.baseRevisionId) !== resolved.revision?._id ||
      JSON.stringify((saved.snapshot.addOnRevisions ?? []).map(row => [row.sectionKey, row.revisionId])) !== JSON.stringify(resolved.addOnRevisions.map(row => [row.sectionKey, row.revisionId])) ||
      JSON.stringify((saved.snapshot.periodicRevisions ?? []).map(r => [r.ruleId, r.revisionId, r.slotKey, r.sectionKey, r.checklistRevisionId, r.monthly])) !== JSON.stringify(resolved.periodicRevisions.map(r => [r.ruleId, r.revisionId, r.slotKey, r.sectionKey, r.checklistRevisionId, r.monthly])) ||
      await comparisonDigest(saved.sections) !== await comparisonDigest(resolved.sections);
    return { reason: null, applicable: { referenceRevisions: resolved.referenceRevisions, source: resolved.source, revisionId: resolved.revision?._id ?? null, name: resolved.revision?.name ?? "SCRUB", sections: resolved.sections,
      version: JSON.stringify([resolved.source, resolved.revision?._id ?? null, await comparisonDigest(resolved.sections), resolved.addOnRevisions, resolved.periodicRevisions]), requiresPropertyConditionCheck: job.requiresPropertyConditionCheck ?? true }, differs };
  },
});

async function refreshIneligibility(ctx: QueryCtx | MutationCtx, job: Doc<"jobs">) {
    if (await recipientSharedJob(ctx, job)) return "shared" as const;
    const company = await ctx.db.get(job.companyId);
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: company?.timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const datePart = (type: string) => parts.find(part => part.type === type)!.value;
    const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
    // Conservative day boundary: only later company-local calendar dates qualify.
    if (job.scheduledDate <= today || !["scheduled", "confirmed"].includes(job.status) ||
      job.arrivedAt !== undefined || job.startedAt !== undefined || job.completedAt !== undefined ||
      job.approvedAt !== undefined || job.cancelledAt !== undefined || job.timerStoppedAt !== undefined ||
      job.currentPauseStartedAt !== undefined || job.pauseHistory?.length || job.executionHistory?.length ||
      job.submittedExecutionSequence !== undefined || job.approvedExecutionSequence !== undefined ||
      job.subscriptionExecutionAdmission !== undefined || job.reworkCount !== 0 || job.inventoryChecklist?.length) {
      return "activity" as const;
    }
    const [form, inspection, flag] = await Promise.all([
      ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
      ctx.db.query("managerInspections").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
      ctx.db.query("redFlags").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
    ]);
    if (form || inspection || flag) return "evidence" as const;
    return null;
}

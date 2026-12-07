import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireChecklistManager } from "./lib/checklistDefinitions";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { captureJobRequirements, readCapturedRequirements } from "./lib/executionRequirements";
import { checklistSection } from "./lib/checklistDefinitionModel";
import { requirementSource } from "./lib/executionRequirementsModel";
import { recipientSharedJob } from "./lib/sharedJobAuthorization";
import { logAudit } from "./lib/helpers";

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
    expectedSnapshotId: v.union(v.id("jobExecutionSnapshots"), v.null()), requestId: v.string() },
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
    if (await recipientSharedJob(ctx, job)) throw new Error("Transferred partner requirements cannot be refreshed by the receiving company");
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
      throw new Error("Only future jobs without execution activity can refresh requirements");
    }
    const [form, inspection, flag] = await Promise.all([
      ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
      ctx.db.query("managerInspections").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
      ctx.db.query("redFlags").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
    ]);
    if (form || inspection || flag) throw new Error("Jobs with forms, inspections or execution evidence cannot refresh requirements");
    const snapshotId = await captureJobRequirements(ctx, job._id, { actorId: user._id, refreshRequestId: args.requestId });
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "refresh_job_requirements", entityType: "job", entityId: job._id,
      details: JSON.stringify({ previousSnapshotId: job.executionSnapshotId ?? null, snapshotId, requestId: args.requestId }) });
    return snapshotId;
  },
});

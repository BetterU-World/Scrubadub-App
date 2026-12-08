import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { exceptionReason, exceptionState } from "./lib/taskExceptionModel";
import {
  itemContext,
  authorizeWrite,
  ensureEditable,
  completeItem,
} from "./lib/taskCollaboration";
import { requireVerifiedStaffSession } from "./lib/sessionAuth";
import {
  requireAdmittedJobExecutor,
  isRoleCompatibleWithJobExecution,
} from "./lib/jobExecutionAuth";
import { isUserAssignedToJob, canSubmitFinalJob } from "./lib/teams";
import {
  requireExistingWork,
  existingWorkDecision,
  restrictedOperations,
} from "./lib/subscriptionOperations";
import { requireSharedJobAccepted } from "./lib/sharedJobAuthorization";
import { consumeAttachmentUpload } from "./lib/attachmentUploads";
import { createNotification } from "./lib/helpers";
import { MAX_JOB_PAUSE_CYCLES, getJobTiming } from "./lib/jobTiming";
import { taskNeedsCompletion } from "./lib/checklistTaskPolicies";
const auth = { sessionToken: v.string() };
const op = { operationId: v.string() };
function requestFingerprint(args: { sessionToken: string }) {
  const { sessionToken: _token, ...payload } = args;
  return JSON.stringify(payload);
}
function correctionReason(reason: string) {
  const text = reason.trim();
  if (text.length < 5 || text.length > 1000) fail("details");
  return text;
}
function fail(key: string): never {
  throw Error("exceptions.errors." + key);
}
async function context(
  ctx: QueryCtx | MutationCtx,
  token: string,
  jobId: Id<"jobs">,
) {
  const actor = await requireVerifiedStaffSession(ctx, token),
    job = await ctx.db.get(jobId);
  if (!job || job.companyId !== actor.companyId) fail("access");
  const assigned = await isUserAssignedToJob(ctx, job, actor._id);
  if (
    !["owner", "manager", "cleaner", "maintenance"].includes(actor.role) ||
    !(
      actor.role === "owner" ||
      assigned ||
      (actor.role === "manager" &&
        (actor.canSeeAllJobs || job.assignedManagerId === actor._id))
    )
  )
    fail("access");
  await requireSharedJobAccepted(ctx, job);
  const form = await ctx.db
    .query("forms")
    .withIndex("by_jobId", (q) => q.eq("jobId", jobId))
    .first();
  if (!form || form.companyId !== actor.companyId) fail("access");
  return {
    actor,
    job,
    form,
    assigned,
    reviewer:
      actor.role === "owner" ||
      (actor.role === "manager" && actor.canApproveForms === true),
  };
}
async function state(
  ctx: QueryCtx | MutationCtx,
  c: Awaited<ReturnType<typeof context>>,
) {
  const items = await ctx.db
    .query("formItems")
    .withIndex("by_formId", (q) => q.eq("formId", c.form._id))
    .take(2001);
  const reports = await ctx.db
    .query("taskExceptions")
    .withIndex("by_jobId", (q) => q.eq("jobId", c.job._id))
    .take(501);
  if (items.length > 2000 || reports.length > 500) fail("limit");
  const raw = JSON.stringify([
    c.job.status,
    c.form.status,
    c.job.exceptionReviewRevision ?? 0,
    c.job.assignmentRevision ?? 0,
    c.job.inventoryChecklist,
    c.job.currentPauseStartedAt,
    c.job.pauseHistory,
    items.map((i) => [
      i._id,
      i.completed,
      i.completionRevision ?? 0,
      i.photoStorageId,
      i.additionalPhotoStorageId,
    ]),
    reports.map((r) => [r._id, r.revision]),
  ]);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(raw),
  );
  return {
    items,
    reports,
    token: Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join(""),
  };
}
function snapshot(r: Doc<"taskExceptions">) {
  return {
    reason: r.reason,
    note: r.note,
    state: r.state,
    active: r.active,
    revision: r.revision,
    evidence: r.evidence,
  };
}
async function retry(
  ctx: MutationCtx,
  c: Awaited<ReturnType<typeof context>>,
  operationId: string,
  fingerprint: string,
) {
  if (!/^[A-Za-z0-9:_-]{8,120}$/.test(operationId)) fail("request");
  const prior = await ctx.db
    .query("taskExceptionEvents")
    .withIndex("by_actor_operationId", (q) =>
      q.eq("actorId", c.actor._id).eq("operationId", operationId),
    )
    .unique();
  if (
    prior &&
    (prior.companyId !== c.job.companyId ||
      prior.jobId !== c.job._id ||
      prior.fingerprint !== fingerprint)
  )
    fail("request");
  return prior;
}
async function event(
  ctx: MutationCtx,
  c: Awaited<ReturnType<typeof context>>,
  args: {
    operationId: string;
    fingerprint: string;
    action: string;
    reason: string;
    exceptionId?: Id<"taskExceptions">;
    before?: ReturnType<typeof snapshot>;
    after?: ReturnType<typeof snapshot>;
    interval?: {
      startedAt: number;
      endedAt: number;
      activeMs: number;
      pausedMs: number;
      previousCompletedAt?: number;
    };
  },
) {
  await ctx.db.insert("taskExceptionEvents", {
    companyId: c.job.companyId,
    jobId: c.job._id,
    actorId: c.actor._id,
    actorName: c.actor.name,
    at: Date.now(),
    ...args,
  });
  await ctx.db.patch(c.job._id, {
    exceptionReviewRevision: (c.job.exceptionReviewRevision ?? 0) + 1,
  });
}
const reportView = v.object({
  id: v.id("taskExceptions"),
  itemId: v.id("formItems"),
  reporterId: v.id("users"),
  reporterName: v.string(),
  createdAt: v.number(),
  reason: exceptionReason,
  note: v.string(),
  state: exceptionState,
  active: v.boolean(),
  revision: v.number(),
  evidenceCount: v.number(),
});
export const get = query({
  args: { ...auth, jobId: v.id("jobs") },
  returns: v.object({
    status: v.string(),
    token: v.string(),
    reviewer: v.boolean(),
    canReopen: v.boolean(),
    canHandoff: v.boolean(),
    canReport: v.boolean(),
    remediationPaused: v.boolean(),
    disposition: v.optional(v.string()),
    endedAt: v.optional(v.number()),
    endedBy: v.optional(v.string()),
    tasks: v.array(
      v.object({
        id: v.id("formItems"),
        name: v.string(),
        completed: v.boolean(),
        completionRequired: v.boolean(),
        photoRequired: v.boolean(),
        completionRevision: v.number(),
      }),
    ),
    reports: v.array(reportView),
  }),
  handler: async (ctx, args) => {
    const c = await context(ctx, args.sessionToken, args.jobId),
      s = await state(ctx, c);
    const endedBy = c.job.visitEndedById
      ? await ctx.db.get(c.job.visitEndedById)
      : null;
    const continuation = await existingWorkDecision(ctx, c.job);
    const restricted = await restrictedOperations(ctx, c.job.companyId);
    const executable =
      c.assigned &&
      continuation.allowed &&
      isRoleCompatibleWithJobExecution(c.actor.role, c.job.type) &&
      c.job.timerStoppedAt === undefined &&
      (!restricted ||
        c.job.subscriptionExecutionAdmission?.workerIds.includes(
          c.actor._id,
        ) === true);
    return {
      status: c.job.status,
      token: s.token,
      reviewer: c.reviewer,
      canReopen:
        c.reviewer &&
        (c.actor.role === "owner" || c.actor.canRequestRework === true),
      canReport:
        executable &&
        c.job.status === "in_progress" &&
        c.form.status === "in_progress",
      canHandoff:
        executable &&
        (await canSubmitFinalJob(ctx, c.job, c.actor)) &&
        c.job.status === "in_progress" &&
        c.form.status === "in_progress",
      disposition: c.job.exceptionDisposition,
      remediationPaused:
        c.job.visitEndedAt !== undefined &&
        c.job.currentPauseStartedAt !== undefined,
      endedAt: c.job.visitEndedAt,
      endedBy: c.job.visitEndedByName ?? endedBy?.name,
      tasks: s.items.map((i) => ({
        id: i._id,
        name: i.itemName,
        completed: i.completed,
        completionRequired: i.completionRequired !== false,
        photoRequired: i.photoRequired === true,
        completionRevision: i.completionRevision ?? 0,
      })),
      reports: s.reports.map((r) => ({
        id: r._id,
        itemId: r.itemId,
        reporterId: r.reporterId,
        reporterName: r.reporterName,
        createdAt: r.createdAt,
        reason: r.reason,
        note: r.note,
        state: r.state,
        active: r.active,
        revision: r.revision,
        evidenceCount: r.evidence.length,
      })),
    };
  },
});
export const evidence = query({
  args: { ...auth, exceptionId: v.id("taskExceptions") },
  returns: v.array(
    v.object({
      url: v.union(v.string(), v.null()),
      uploaderId: v.id("users"),
      at: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.exceptionId);
    if (!r) fail("access");
    await context(ctx, args.sessionToken, r.jobId);
    return Promise.all(
      r.evidence.map(async (e) => ({
        url: await ctx.storage.getUrl(e.storageId),
        uploaderId: e.uploaderId,
        at: e.at,
      })),
    );
  },
});
export const history = query({
  args: {
    ...auth,
    jobId: v.id("jobs"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(
      v.object({
        id: v.id("taskExceptionEvents"),
        actorName: v.string(),
        at: v.number(),
        action: v.string(),
        reason: v.string(),
        before: v.optional(v.string()),
        after: v.optional(v.string()),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    await context(ctx, args.sessionToken, args.jobId);
    const result = await ctx.db
      .query("taskExceptionEvents")
      .withIndex("by_jobId", (q) => q.eq("jobId", args.jobId))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(args.paginationOpts.numItems, 25),
      });
    return {
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      page: result.page.map((e) => ({
        id: e._id,
        actorName: e.actorName,
        at: e.at,
        action: e.action,
        reason: e.reason,
        before: e.before ? JSON.stringify(e.before) : undefined,
        after: e.after ? JSON.stringify(e.after) : undefined,
      })),
    };
  },
});
export const report = mutation({
  args: {
    ...auth,
    ...op,
    itemId: v.id("formItems"),
    reason: exceptionReason,
    note: v.string(),
    photoStorageId: v.optional(v.id("_storage")),
    uploadIntentId: v.optional(v.id("attachmentUploadIntents")),
  },
  returns: v.id("taskExceptions"),
  handler: async (ctx, args) => {
    const ic = await itemContext(ctx, args.sessionToken, args.itemId),
      c = await context(ctx, args.sessionToken, ic.job._id);
    if (!c.assigned || ic.form._id !== c.form._id) fail("access");
    await requireExistingWork(ctx, c.job, c.actor._id);
    const fingerprint = requestFingerprint(args),
      prior = await retry(ctx, c, args.operationId, fingerprint);
    if (prior?.exceptionId) return prior.exceptionId;
    await authorizeWrite(ctx, ic, args.sessionToken);
    ensureEditable(ic);
    if (
      c.job.status !== "in_progress" ||
      c.form.status !== "in_progress" ||
      ic.item.completed
    )
      fail("closed");
    const note = args.note.trim();
    if (note.length > 1000 || (args.reason === "other" && note.length < 5))
      fail("details");
    const s = await state(ctx, c);
    if (
      s.reports.length >= 500 ||
      s.reports.filter((r) => r.itemId === args.itemId).length >= 20
    )
      fail("limit");
    if (
      s.reports.some(
        (r) =>
          r.itemId === args.itemId && r.active && r.reporterId === c.actor._id,
      )
    )
      fail("existing");
    const evidence = [];
    if (args.photoStorageId) {
      await consumeAttachmentUpload(
        ctx,
        args.sessionToken,
        { kind: "taskExceptionPhoto", itemId: args.itemId },
        args.photoStorageId,
        args.uploadIntentId,
      );
      evidence.push({
        storageId: args.photoStorageId,
        uploaderId: c.actor._id,
        at: Date.now(),
      });
    } else if (args.uploadIntentId) fail("details");
    const id = await ctx.db.insert("taskExceptions", {
      companyId: c.job.companyId,
      jobId: c.job._id,
      formId: c.form._id,
      itemId: args.itemId,
      reporterId: c.actor._id,
      reporterName: c.actor.name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      reason: args.reason,
      note,
      state: "open",
      active: true,
      revision: 1,
      evidence,
    });
    await event(ctx, c, {
      operationId: args.operationId,
      fingerprint,
      action: "reported",
      reason: note,
      exceptionId: id,
      after: snapshot((await ctx.db.get(id))!),
    });
    return id;
  },
});
export const change = mutation({
  args: {
    ...auth,
    ...op,
    exceptionId: v.id("taskExceptions"),
    expectedRevision: v.number(),
    action: v.union(
      v.literal("amend"),
      v.literal("withdraw"),
      v.literal("acknowledge"),
      v.literal("followup"),
      v.literal("resolve"),
      v.literal("complete"),
    ),
    details: v.string(),
    note: v.optional(v.string()),
    reason: v.optional(exceptionReason),
    photoStorageId: v.optional(v.id("_storage")),
    uploadIntentId: v.optional(v.id("attachmentUploadIntents")),
    expectedCompletionRevision: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.exceptionId);
    if (!r) fail("access");
    const ic = await itemContext(ctx, args.sessionToken, r.itemId),
      c = await context(ctx, args.sessionToken, r.jobId);
    if (
      ic.form._id !== r.formId ||
      r.formId !== c.form._id ||
      ic.job._id !== r.jobId ||
      r.companyId !== c.job.companyId
    )
      fail("access");
    const worker =
      ["amend", "withdraw", "complete"].includes(args.action) &&
      c.assigned &&
      c.job.status === "in_progress";
    if (worker) {
      if (c.job.status !== "in_progress") fail("closed");
      await authorizeWrite(ctx, ic, args.sessionToken);
    } else {
      if (!c.reviewer) fail("reviewer");
      await requireExistingWork(ctx, c.job);
    }
    const fingerprint = requestFingerprint(args);
    if (await retry(ctx, c, args.operationId, fingerprint)) return null;
    if (
      !["in_progress", "exception_review"].includes(c.job.status) ||
      c.form.status !== "in_progress" ||
      (c.job.timerStoppedAt !== undefined &&
        c.job.status !== "exception_review")
    )
      fail("closed");
    if (
      !Number.isInteger(args.expectedRevision) ||
      r.revision !== args.expectedRevision
    )
      fail("conflict");
    const details = correctionReason(args.details);
    if (
      ["amend", "withdraw"].includes(args.action) &&
      r.reporterId !== c.actor._id &&
      !c.reviewer
    )
      fail("ownership");
    if (!r.active) fail("closed");
    if (args.note !== undefined && args.note.length > 1000) fail("details");
    const next = { ...snapshot(r), revision: r.revision + 1 };
    if (args.action === "amend") {
      next.note = (args.note ?? r.note).trim();
      next.reason = args.reason ?? r.reason;
      if (
        next.note.length > 1000 ||
        (next.reason === "other" && next.note.length < 5)
      )
        fail("details");
    } else if (args.action === "acknowledge") next.state = "acknowledged";
    else if (args.action === "followup") next.state = "followup";
    else {
      next.state = args.action === "withdraw" ? "withdrawn" : "resolved";
      next.active = false;
    }
    if (args.photoStorageId) {
      if (args.action !== "amend" || !worker || next.evidence.length >= 5)
        fail("limit");
      await consumeAttachmentUpload(
        ctx,
        args.sessionToken,
        { kind: "taskExceptionPhoto", itemId: r.itemId },
        args.photoStorageId,
        args.uploadIntentId,
      );
      next.evidence = [
        ...next.evidence,
        {
          storageId: args.photoStorageId,
          uploaderId: c.actor._id,
          at: Date.now(),
        },
      ];
    } else if (args.uploadIntentId) fail("details");
    if (args.action === "complete") {
      if (!worker) fail("access");
      if (
        c.job.visitEndedAt !== undefined &&
        c.job.currentPauseStartedAt !== undefined
      )
        fail("resume");
      // This is an explicit new work contribution, not an edit of the reporter's account.
      if (
        ic.item.photoRequired &&
        !(
          ic.item.photoStorageId &&
          (await ctx.db.system.get("_storage", ic.item.photoStorageId))
        ) &&
        !(
          ic.item.additionalPhotoStorageId &&
          (await ctx.db.system.get(
            "_storage",
            ic.item.additionalPhotoStorageId,
          ))
        )
      )
        fail("photo");
      if (
        await ctx.db
          .query("taskExceptions")
          .withIndex("by_itemId_active", (q) =>
            q.eq("itemId", r.itemId).eq("active", true),
          )
          .take(21)
          .then((rows) => rows.some((other) => other._id !== r._id))
      )
        fail("otherReports");
    }
    await ctx.db.patch(r._id, { ...next, updatedAt: Date.now() });
    if (args.action === "complete")
      await completeItem(ctx, ic, {
        completed: true,
        expectedRevision: args.expectedCompletionRevision,
        operationId: args.operationId + ":completion",
      });
    await event(ctx, c, {
      operationId: args.operationId,
      fingerprint,
      action: args.action,
      reason: details,
      exceptionId: r._id,
      before: snapshot(r),
      after: next,
    });
    return null;
  },
});
export const handoff = mutation({
  args: {
    ...auth,
    ...op,
    jobId: v.id("jobs"),
    expectedState: v.string(),
    reason: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const c = await context(ctx, args.sessionToken, args.jobId);
    if (!c.assigned || !(await canSubmitFinalJob(ctx, c.job, c.actor)))
      fail("authority");
    await requireExistingWork(ctx, c.job, c.actor._id);
    const fingerprint = requestFingerprint(args);
    if (await retry(ctx, c, args.operationId, fingerprint)) return null;
    await requireAdmittedJobExecutor(ctx, args.sessionToken, args.jobId);
    if (
      c.job.status !== "in_progress" ||
      c.form.status !== "in_progress" ||
      c.job.timerStoppedAt !== undefined ||
      c.job.startedAt === undefined
    )
      fail("closed");
    const s = await state(ctx, c);
    if (s.token !== args.expectedState) fail("conflict");
    const affected = new Set(
      s.reports.filter((r) => r.active).map((r) => r.itemId),
    );
    let supported = false;
    for (const item of s.items.filter((i) => affected.has(i._id))) {
      if (taskNeedsCompletion(item)) {
        supported = true;
        break;
      }
      if (
        item.photoRequired &&
        !(
          item.photoStorageId &&
          (await ctx.db.system.get("_storage", item.photoStorageId))
        ) &&
        !(
          item.additionalPhotoStorageId &&
          (await ctx.db.system.get("_storage", item.additionalPhotoStorageId))
        )
      ) {
        supported = true;
        break;
      }
    }
    if (!supported) fail("support");
    const reason = correctionReason(args.reason),
      now = Date.now();
    const pauses = [...(c.job.pauseHistory ?? [])];
    if (c.job.currentPauseStartedAt !== undefined) {
      const i = pauses.findIndex((p) => p.resumedAt === undefined);
      if (i < 0) fail("timer");
      pauses[i] = {
        ...pauses[i],
        resumedAt: now,
        durationMs: Math.max(0, now - pauses[i].pausedAt),
        resumedByUserId: c.actor._id,
      };
    }
    if (pauses.length >= MAX_JOB_PAUSE_CYCLES) fail("limit");
    await ctx.db.patch(c.job._id, {
      status: "exception_review",
      completedAt: undefined,
      timerStoppedAt: now,
      visitEndedAt: now,
      visitEndedById: c.actor._id,
      visitEndedByName: c.actor.name,
      exceptionDisposition: "pending",
      pauseHistory: pauses,
      currentPauseStartedAt: undefined,
    });
    await event(ctx, c, {
      operationId: args.operationId,
      fingerprint,
      action: "handoff",
      reason,
      interval: {
        startedAt: c.job.startedAt,
        endedAt: now,
        activeMs: getJobTiming({
          ...c.job,
          visitEndedAt: now,
          completedAt: undefined,
          timerStoppedAt: now,
          pauseHistory: pauses,
        }).activeMs,
        pausedMs: getJobTiming({
          ...c.job,
          visitEndedAt: now,
          completedAt: undefined,
          timerStoppedAt: now,
          pauseHistory: pauses,
        }).totalPausedMs,
        previousCompletedAt: c.job.completedAt,
      },
    });
    const owners = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", c.job.companyId))
      .take(1001);
    if (owners.length > 1000) fail("limit");
    for (const owner of owners.filter(
      (u) => u.role === "owner" && u.status === "active",
    ))
      await createNotification(ctx, {
        companyId: c.job.companyId,
        userId: owner._id,
        type: "red_flag",
        title: "Visit ended — incomplete work needs review",
        message: reason,
        relatedJobId: c.job._id,
      });
    return null;
  },
});
export const review = mutation({
  args: {
    ...auth,
    ...op,
    jobId: v.id("jobs"),
    expectedState: v.string(),
    action: v.union(
      v.literal("acknowledge"),
      v.literal("followup"),
      v.literal("reopen"),
    ),
    reason: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const c = await context(ctx, args.sessionToken, args.jobId);
    if (!c.reviewer) fail("reviewer");
    await requireExistingWork(ctx, c.job);
    const fingerprint = requestFingerprint(args);
    if (await retry(ctx, c, args.operationId, fingerprint)) return null;
    if (c.job.status !== "exception_review" || c.form.status !== "in_progress")
      fail("closed");
    const s = await state(ctx, c);
    if (s.token !== args.expectedState) fail("conflict");
    const reason = correctionReason(args.reason);
    if (args.action === "reopen") {
      if (c.actor.role !== "owner" && c.actor.canRequestRework !== true)
        fail("reviewer");
      if (
        c.job.timerStoppedAt === undefined ||
        c.job.visitEndedAt !== c.job.timerStoppedAt ||
        c.job.startedAt === undefined
      )
        fail("timer");
      const pauses = c.job.pauseHistory ?? [];
      if (pauses.length >= MAX_JOB_PAUSE_CYCLES) fail("limit");
      await ctx.db.patch(c.job._id, {
        status: "in_progress",
        timerStoppedAt: undefined,
        exceptionDisposition: "followup",
        currentPauseStartedAt: c.job.timerStoppedAt,
        pauseHistory: [
          ...pauses,
          {
            pausedAt: c.job.timerStoppedAt,
            reason: "other",
            note: "Exception-review gap; awaiting assigned worker resume",
            pausedByUserId: c.job.visitEndedById ?? c.actor._id,
          },
        ],
      });
    } else
      await ctx.db.patch(c.job._id, {
        exceptionDisposition:
          args.action === "acknowledge" ? "acknowledged" : "followup",
      });
    await event(ctx, c, {
      operationId: args.operationId,
      fingerprint,
      action: args.action === "reopen" ? "reopened" : "review_" + args.action,
      reason,
    });
    return null;
  },
});

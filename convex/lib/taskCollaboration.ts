import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAdmittedJobExecutor } from "./jobExecutionAuth";
import { requireVerifiedStaffSession } from "./sessionAuth";
import { isUserAssignedToJob } from "./teams";
import { hasManagerPermission } from "./auth";
import { requireSharedJobAccepted } from "./sharedJobAuthorization";
import { requireExistingWork } from "./subscriptionOperations";
import { consumeAttachmentUpload } from "./attachmentUploads";
import type { Infer } from "convex/values";
import { contributionState, eventKind } from "./collaborationModel";
type Ctx = QueryCtx | MutationCtx;
type State = Infer<typeof contributionState>;
export function collaborationError(code: string): never {
  throw new ConvexError("collaboration.errors." + code);
}
export async function itemContext(
  ctx: Ctx,
  sessionToken: string,
  itemId: Id<"formItems">,
): Promise<ItemContext> {
  const actor = await requireVerifiedStaffSession(ctx, sessionToken),
    item = await ctx.db.get(itemId),
    form = item ? await ctx.db.get(item.formId) : null,
    job = form ? await ctx.db.get(form.jobId) : null;
  if (
    !item ||
    !form ||
    !job ||
    !actor.companyId ||
    form.companyId !== actor.companyId ||
    job.companyId !== actor.companyId
  )
    throw Error("Access denied");
  const assigned = await isUserAssignedToJob(ctx, job, actor._id);
  const visible =
    actor.role === "owner" ||
    (actor.role === "manager" &&
      (actor.canSeeAllJobs === true || job.assignedManagerId === actor._id)) ||
    assigned;
  if (
    !visible ||
    !["owner", "manager", "cleaner", "maintenance"].includes(actor.role)
  )
    throw Error("Access denied");
  await requireSharedJobAccepted(ctx, job);
  const reviewer =
    actor.role === "owner" ||
    (actor.role === "manager" &&
      hasManagerPermission(actor, "canApproveForms"));
  return { actor, item, form, job, reviewer, assigned };
}
export type ItemContext = {
  actor: Doc<"users">;
  item: Doc<"formItems">;
  form: Doc<"forms">;
  job: Doc<"jobs">;
  reviewer: boolean;
  assigned: boolean;
};
export async function authorizeWrite(
  ctx: MutationCtx,
  c: ItemContext,
  sessionToken: string,
  reviewer = false,
) {
  if (reviewer) {
    if (!c.reviewer) collaborationError("reviewer");
    await requireExistingWork(ctx, c.job);
  } else await requireAdmittedJobExecutor(ctx, sessionToken, c.job._id);
}
export function ensureEditable(c: ItemContext) {
  if (
    c.job.timerStoppedAt !== undefined ||
    c.form.status === "submitted" ||
    c.form.status === "approved" ||
    !["scheduled", "confirmed", "in_progress", "rework_requested"].includes(
      c.job.status,
    )
  )
    collaborationError("closed");
}
export function checkRevision(
  actual: number | undefined,
  expected: number | undefined,
) {
  if (expected !== undefined && (!Number.isInteger(expected) || expected < 0))
    collaborationError("conflict");
  if ((actual ?? 0) !== (expected ?? 0)) collaborationError("conflict");
}
export function correctionReason(reason: string) {
  const value = reason.trim();
  if (value.length < 5 || value.length > 1000) collaborationError("reason");
  return value;
}
export async function repeated(
  ctx: MutationCtx,
  c: ItemContext,
  operationId: string,
  fingerprint: string,
) {
  if (!operationId || operationId.length > 120) collaborationError("request");
  const prior = await ctx.db
    .query("taskContributionEvents")
    .withIndex("by_actor_operationId", (q) =>
      q.eq("actorId", c.actor._id).eq("operationId", operationId),
    )
    .unique();
  if (
    prior &&
    (prior.companyId !== c.job.companyId ||
      prior.itemId !== c.item._id ||
      prior.fingerprint !== fingerprint)
  )
    collaborationError("request");
  return !!prior;
}
export async function event(
  ctx: MutationCtx,
  c: ItemContext,
  args: {
    operationId: string;
    fingerprint: string;
    kind: Infer<typeof eventKind>;
    before: State;
    after: State;
    reason?: string;
    contributionId?: Id<"taskContributions">;
  },
  touch = true,
) {
  await ctx.db.insert("taskContributionEvents", {
    companyId: c.job.companyId,
    jobId: c.job._id,
    formId: c.form._id,
    itemId: c.item._id,
    actorId: c.actor._id,
    actorName: c.actor.name,
    at: Date.now(),
    reworkCount: c.job.reworkCount,
    ...args,
  });
  if (touch)
    await ctx.db.patch(c.item._id, {
      lastContribution: { name: c.actor.name, at: Date.now() },
    });
}
export async function completeItem(
  ctx: MutationCtx,
  c: ItemContext,
  args: {
    completed: boolean;
    expectedRevision?: number;
    operationId?: string;
    reason?: string;
    section?: boolean;
  },
) {
  const operationId = args.operationId ?? crypto.randomUUID(),
    fingerprint = JSON.stringify({
      completed: args.completed,
      expected: args.expectedRevision,
      reason: args.reason,
    });
  if (args.operationId && (await repeated(ctx, c, operationId, fingerprint)))
    return;
  ensureEditable(c);
  // Equivalent completions never transfer credit, even from an old client or retry.
  if (c.item.completed === args.completed) return;
  if(args.completed && c.job.visitEndedAt !== undefined && c.job.currentPauseStartedAt !== undefined) throw Error("exceptions.errors.resume");
  if(args.completed && await ctx.db.query("taskExceptions").withIndex("by_itemId_active",q=>q.eq("itemId",c.item._id).eq("active",true)).first()) throw Error("exceptions.errors.resolveFirst");
  checkRevision(c.item.completionRevision, args.expectedRevision);
  if (
    c.item.completed &&
    c.item.completionConfirmation?.confirmedById !== c.actor._id &&
    !args.reason
  )
    collaborationError("ownership");
  const confirmation = args.completed
    ? {
        method: args.section ? ("section" as const) : ("individual" as const),
        confirmedById: c.actor._id,
        confirmedByName: c.actor.name,
        confirmedAt: Date.now(),
      }
    : undefined;
  await event(ctx, c, {
    operationId,
    fingerprint,
    kind: "completion",
    before: {
      completed: c.item.completed,
      confirmation: c.item.completionConfirmation,
    },
    after: { completed: args.completed, confirmation },
    reason: args.reason,
  });
  await ctx.db.patch(c.item._id, {
    completed: args.completed,
    completionConfirmation: confirmation,
    completionRevision: (c.item.completionRevision ?? 0) + 1,
  });
}
export async function contribute(
  ctx: MutationCtx,
  c: ItemContext,
  sessionToken: string,
  args: {
    kind: "note" | "photo";
    contributionId?: Id<"taskContributions">;
    expectedRevision?: number;
    operationId: string;
    note?: string;
    photoStorageId?: Id<"_storage">;
    uploadIntentId?: Id<"attachmentUploadIntents">;
    reason?: string;
  },
) {
  const fingerprint = JSON.stringify(args);
  if (await repeated(ctx, c, args.operationId, fingerprint)) return;
  ensureEditable(c);
  if (
    args.kind === "note" &&
    (c.item.notesAllowed === false ||
      !args.note?.trim() ||
      args.note.trim().length > 2000)
  )
    collaborationError("note");
  if (args.kind === "photo" && !args.photoStorageId)
    collaborationError("photo");
  const prior = args.contributionId
    ? await ctx.db.get(args.contributionId)
    : null;
  if (
    args.contributionId &&
    (!prior ||
      prior.companyId !== c.job.companyId ||
      prior.itemId !== c.item._id ||
      prior.formId !== c.form._id ||
      prior.jobId !== c.job._id ||
      prior.kind !== args.kind)
  )
    throw Error("Access denied");
  if (prior) {
    if (prior.authorId !== c.actor._id && !args.reason)
      collaborationError("ownership");
    checkRevision(prior.revision, args.expectedRevision);
  } else if ((c.item.contributionCount ?? 0) >= 100)
    collaborationError("limit");
  if (args.kind === "photo")
    await consumeAttachmentUpload(
      ctx,
      sessionToken,
      {
        kind: args.reason ? "formItemCorrectionPhoto" : "formItemPhoto",
        itemId: c.item._id,
      },
      args.photoStorageId!,
      args.uploadIntentId,
    );
  const next =
    args.kind === "note"
      ? { note: args.note!.trim() }
      : { photoStorageId: args.photoStorageId! };
  const id = prior
    ? prior._id
    : await ctx.db.insert("taskContributions", {
        companyId: c.job.companyId,
        jobId: c.job._id,
        formId: c.form._id,
        itemId: c.item._id,
        kind: args.kind,
        authorId: c.actor._id,
        authorName: c.actor.name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        updatedById: c.actor._id,
        updatedByName: c.actor.name,
        revision: 0,
        ...next,
      });
  if (prior)
    await ctx.db.patch(prior._id, {
      ...next,
      updatedAt: Date.now(),
      updatedById: c.actor._id,
      updatedByName: c.actor.name,
      revision: prior.revision + 1,
    });
  const patch: Partial<Doc<"formItems">> = {};
  if (args.kind === "photo")
    patch.additionalPhotoStorageId = args.photoStorageId;
  if (!prior) patch.contributionCount = (c.item.contributionCount ?? 0) + 1;
  if (
    args.kind === "note" &&
    (!c.item.note || c.item.primaryNoteContributionId === id)
  ) {
    patch.note = next.note;
    patch.primaryNoteContributionId = id;
  }
  if (
    args.kind === "photo" &&
    (!c.item.photoStorageId || c.item.primaryPhotoContributionId === id)
  ) {
    patch.photoStorageId = next.photoStorageId;
    patch.primaryPhotoContributionId = id;
  }
  await ctx.db.patch(c.item._id, patch);
  await event(ctx, c, {
    operationId: args.operationId,
    fingerprint,
    kind: args.kind,
    before: prior
      ? { note: prior.note, photoStorageId: prior.photoStorageId }
      : {},
    after: next,
    reason: args.reason,
    contributionId: id,
  });
  c.item = (await ctx.db.get(c.item._id))!;
}

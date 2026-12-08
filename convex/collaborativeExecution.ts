import { requireAdmittedJobExecutor } from "./lib/jobExecutionAuth";
import { requireExistingWork } from "./lib/subscriptionOperations";
import { v } from "convex/values";
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { mutation, query } from "./_generated/server";
import {
  contributionState,
  contributionKind,
  eventKind,
} from "./lib/collaborationModel";
import {
  itemContext,
  authorizeWrite,
  ensureEditable,
  repeated,
  event,
  contribute,
  completeItem,
  checkRevision,
  correctionReason,
  collaborationError,
} from "./lib/taskCollaboration";
import { consumeAttachmentUpload } from "./lib/attachmentUploads";
const auth = { sessionToken: v.string(), itemId: v.id("formItems") };
const change = {
  kind: contributionKind,
  contributionId: v.optional(v.id("taskContributions")),
  expectedRevision: v.optional(v.number()),
  operationId: v.string(),
  note: v.optional(v.string()),
  photoStorageId: v.optional(v.id("_storage")),
  uploadIntentId: v.optional(v.id("attachmentUploadIntents")),
};
export const add = mutation({
  args: { ...auth, ...change },
  returns: v.null(),
  handler: async (ctx, args) => {
    const c = await itemContext(ctx, args.sessionToken, args.itemId);
    await authorizeWrite(ctx, c, args.sessionToken);
    const { sessionToken, itemId, ...value } = args;
    await contribute(ctx, c, sessionToken, value);
    return null;
  },
});
export const correct = mutation({
  args: {
    ...auth,
    kind: v.union(
      v.literal("completion"),
      contributionKind,
      v.literal("legacyNote"),
      v.literal("legacyPhoto"),
    ),
    contributionId: v.optional(v.id("taskContributions")),
    completed: v.optional(v.boolean()),
    note: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
    uploadIntentId: v.optional(v.id("attachmentUploadIntents")),
    expectedRevision: v.number(),
    operationId: v.string(),
    reason: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const c = await itemContext(ctx, args.sessionToken, args.itemId);
    await authorizeWrite(ctx, c, args.sessionToken, true);
    const reason = correctionReason(args.reason);
    const { sessionToken, itemId, ...change } = args;
    if (args.kind === "completion") {
      if (args.completed === undefined) collaborationError("request");
      await completeItem(ctx, c, {
        completed: args.completed,
        expectedRevision: args.expectedRevision,
        operationId: args.operationId,
        reason,
      });
      return null;
    }
    if (args.kind === "note" || args.kind === "photo") {
      if (!args.contributionId) collaborationError("request");
      await contribute(ctx, c, args.sessionToken, {
        ...change,
        kind: args.kind,
        reason,
      });
      return null;
    }
    const fingerprint = JSON.stringify(change);
    if (await repeated(ctx, c, args.operationId, fingerprint)) return null;
    ensureEditable(c);
    if (args.kind === "legacyNote") {
      if (c.item.primaryNoteContributionId || c.item.note === undefined)
        collaborationError("conflict");
      checkRevision(c.item.noteRevision, args.expectedRevision);
      if (
        !args.note?.trim() ||
        args.note.trim().length > 2000 ||
        c.item.notesAllowed === false
      )
        collaborationError("note");
      await event(ctx, c, {
        operationId: args.operationId,
        fingerprint,
        kind: args.kind,
        reason,
        before: { note: c.item.note },
        after: { note: args.note.trim() },
      });
      await ctx.db.patch(c.item._id, {
        note: args.note.trim(),
        noteRevision: (c.item.noteRevision ?? 0) + 1,
      });
    } else {
      if (c.item.primaryPhotoContributionId || !c.item.photoStorageId)
        collaborationError("conflict");
      checkRevision(c.item.photoRevision, args.expectedRevision);
      if (!args.photoStorageId) collaborationError("photo");
      await consumeAttachmentUpload(
        ctx,
        args.sessionToken,
        { kind: "formItemCorrectionPhoto", itemId: c.item._id },
        args.photoStorageId,
        args.uploadIntentId,
      );
      await event(ctx, c, {
        operationId: args.operationId,
        fingerprint,
        kind: args.kind,
        reason,
        before: { photoStorageId: c.item.photoStorageId },
        after: { photoStorageId: args.photoStorageId },
      });
      await ctx.db.patch(c.item._id, {
        photoStorageId: args.photoStorageId,
        photoRevision: (c.item.photoRevision ?? 0) + 1,
      });
    }
    return null;
  },
});
const publicContribution = v.object({
  id: v.id("taskContributions"),
  kind: contributionKind,
  authorName: v.string(),
  editedByName: v.optional(v.string()),
  own: v.boolean(),
  revision: v.number(),
  note: v.optional(v.string()),
  photoUrl: v.union(v.string(), v.null()),
  updatedAt: v.number(),
});
export const list = query({
  args: auth,
  returns: v.object({
    canWrite: v.boolean(),
    canCorrect: v.boolean(),
    entries: v.array(publicContribution),
  }),
  handler: async (ctx, args) => {
    const c = await itemContext(ctx, args.sessionToken, args.itemId);
    const rows = await ctx.db
      .query("taskContributions")
      .withIndex("by_itemId", (q) => q.eq("itemId", c.item._id))
      .take(101);
    if (rows.length > 100) collaborationError("limit");
    let writable = true;
    try {
      ensureEditable(c);
      await authorizeReadWrite();
    } catch {
      writable = false;
    }
    async function authorizeReadWrite() {
      await requireAdmittedJobExecutor(ctx, args.sessionToken, c.job._id);
    }
    let correctable = c.reviewer;
    try {
      ensureEditable(c);
      await requireExistingWork(ctx, c.job);
    } catch {
      correctable = false;
    }
    const entries = await Promise.all(
      rows.map(async (row) => {
        if (
          row.companyId !== c.job.companyId ||
          row.formId !== c.form._id ||
          row.jobId !== c.job._id
        )
          throw Error("Access denied");
        return {
          id: row._id,
          kind: row.kind,
          authorName: row.authorName,
          editedByName:
            row.updatedById && row.updatedById !== row.authorId
              ? row.updatedByName
              : undefined,
          own: row.authorId === c.actor._id,
          revision: row.revision,
          note: row.note,
          photoUrl: row.photoStorageId
            ? await ctx.storage.getUrl(row.photoStorageId)
            : null,
          updatedAt: row.updatedAt,
        };
      }),
    );
    return { canWrite: writable, canCorrect: correctable, entries };
  },
});
const publicEvent = v.object({
  id: v.id("taskContributionEvents"),
  actorName: v.string(),
  at: v.number(),
  kind: eventKind,
  reason: v.optional(v.string()),
  before: contributionState,
  after: contributionState,
  beforePhotoUrl: v.union(v.string(), v.null()),
  afterPhotoUrl: v.union(v.string(), v.null()),
});
export const history = query({
  args: { ...auth, paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(publicEvent),
  handler: async (ctx, args) => {
    const c = await itemContext(ctx, args.sessionToken, args.itemId);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      collaborationError("limit");
    const result = await ctx.db
      .query("taskContributionEvents")
      .withIndex("by_itemId", (q) => q.eq("itemId", c.item._id))
      .order("desc")
      .paginate(args.paginationOpts);
    const page = await Promise.all(
      result.page.map(async (row) => {
        if (
          row.companyId !== c.job.companyId ||
          row.formId !== c.form._id ||
          row.jobId !== c.job._id
        )
          throw Error("Access denied");
        return {
          id: row._id,
          actorName: row.actorName,
          at: row.at,
          kind: row.kind,
          reason: row.reason,
          before: row.before,
          after: row.after,
          beforePhotoUrl: row.before.photoStorageId
            ? await ctx.storage.getUrl(row.before.photoStorageId)
            : null,
          afterPhotoUrl: row.after.photoStorageId
            ? await ctx.storage.getUrl(row.after.photoStorageId)
            : null,
        };
      }),
    );
    return { ...result, page };
  },
});

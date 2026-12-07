import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "../_generated/server";
import { checklistDefinitionDocument, checklistEdit, checklistRevisionDocument } from "../lib/checklistDefinitionModel";
import { currentChecklistRevision, ownedChecklist, ownedChecklistRevision, requireChecklistManager } from "../lib/checklistDefinitions";
import { CHECKLIST_STARTERS } from "../lib/checklistStarters";

const authArgs = { sessionToken: v.string(), userId: v.optional(v.id("users")) };

export const list = query({
  args: { ...authArgs, state: v.optional(v.union(v.literal("active"), v.literal("archived"))), paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(checklistDefinitionDocument), isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    if (!Number.isInteger(args.paginationOpts.numItems) || args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 100) throw new Error("Checklist page size must be 1–100");
    const result = await ctx.db.query("checklistDefinitions").withIndex("by_companyId_state", q =>
      args.state ? q.eq("companyId", user.companyId).eq("state", args.state) : q.eq("companyId", user.companyId),
    ).paginate(args.paginationOpts);
    return { page: result.page, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

export const get = query({
  args: { ...authArgs, definitionId: v.id("checklistDefinitions") },
  returns: v.object({ definition: checklistDefinitionDocument, revision: checklistRevisionDocument }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const definition = await ownedChecklist(ctx, user.companyId, args.definitionId);
    return { definition, revision: await currentChecklistRevision(ctx, definition) };
  },
});

export const getRevision = query({
  args: { ...authArgs, definitionId: v.id("checklistDefinitions"), revisionId: v.id("checklistRevisions") },
  returns: checklistRevisionDocument,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const definition = await ownedChecklist(ctx, user.companyId, args.definitionId);
    return ownedChecklistRevision(ctx, definition, args.revisionId);
  },
});

export const listRevisions = query({
  args: { ...authArgs, definitionId: v.id("checklistDefinitions"), paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(v.object({ revisionId: v.id("checklistRevisions"), number: v.number(), name: v.string(), createdAt: v.number(), createdByUserId: v.id("users") })),
    isDone: v.boolean(), continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await ownedChecklist(ctx, user.companyId, args.definitionId);
    // Revision documents include content; bound pages more tightly than identity lists.
    if (!Number.isInteger(args.paginationOpts.numItems) || args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 10) throw new Error("Revision page size must be 1–10");
    const result = await ctx.db.query("checklistRevisions")
      .withIndex("by_definitionId_number", q => q.eq("definitionId", args.definitionId)).order("desc").paginate(args.paginationOpts);
    if (result.page.some(revision => revision.companyId !== user.companyId)) throw new Error("Checklist revision access denied");
    return { isDone: result.isDone, continueCursor: result.continueCursor,
      page: result.page.map(revision => ({ revisionId: revision._id, number: revision.number,
      name: revision.name, createdAt: revision.createdAt, createdByUserId: revision.createdByUserId })) };
  },
});

export const listStarters = query({
  args: authArgs,
  returns: v.array(v.object({ key: v.string(), version: v.number(), content: checklistEdit })),
  handler: async (ctx, args) => {
    await requireChecklistManager(ctx, args.sessionToken, args.userId);
    return CHECKLIST_STARTERS;
  },
});

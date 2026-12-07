import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "../_generated/server";
import { checklistDefinitionDocument, checklistEdit, checklistRevisionDocument, checklistPurpose } from "../lib/checklistDefinitionModel";
import { currentChecklistRevision, ownedChecklist, ownedChecklistRevision, requireChecklistManager } from "../lib/checklistDefinitions";
import { CHECKLIST_STARTERS } from "../lib/checklistStarters";
import { defaultCompatibility, resolveChecklistDefault } from "../lib/checklistDefaultResolution";
import { checklistJobType, checklistPropertyType } from "../lib/checklistDefinitionModel";

const authArgs = { sessionToken: v.string(), userId: v.optional(v.id("users")) };

/** Independent picker: bounded server reads, only eligible summaries leave the server.
 * Search uses the name index; cursors can traverse all matches without fetching
 * unrelated company-library pages or relying on a fixed top-N candidate cap.
 */
export const defaultCandidates = query({
  args: { ...authArgs, jobType: checklistJobType, propertyType: checklistPropertyType,
    search: v.string(), paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(v.object({ _id: v.id("checklistDefinitions"), name: v.string() })),
    isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    if (!Number.isInteger(args.paginationOpts.numItems) || args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 50) throw new Error("Candidate page size must be 1–50");
    const search = args.search.trim();
    if (search.length > 200) throw new Error("Checklist search exceeds 200 characters");
    const result = search
      ? await ctx.db.query("checklistDefinitions").withSearchIndex("search_name", q =>
        q.search("name", search).eq("companyId", user.companyId).eq("scopePropertyId", undefined).eq("purpose", "execution").eq("state", "active")).paginate(args.paginationOpts)
      : await ctx.db.query("checklistDefinitions").withIndex("by_companyId_scopePropertyId_purpose_state", q =>
        q.eq("companyId", user.companyId).eq("scopePropertyId", undefined).eq("purpose", "execution").eq("state", "active")).order("desc").paginate(args.paginationOpts);
    return { isDone: result.isDone, continueCursor: result.continueCursor,
      page: result.page.filter(definition => definition.currentRevisionId && defaultCompatibility(definition, args.jobType, args.propertyType) === "valid")
        .map(definition => ({ _id: definition._id, name: definition.name })) };
  },
});

export const listDefaults = query({
  args: authArgs,
  returns: v.array(v.object({ jobType: checklistJobType, propertyType: checklistPropertyType,
    definitionId: v.id("checklistDefinitions"), name: v.union(v.string(), v.null()),
    status: v.union(v.literal("valid"), v.literal("archived"), v.literal("incompatible"), v.literal("unavailable")) })),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const bindings = await ctx.db.query("checklistDefaults").withIndex("by_companyId_jobType_propertyType", q => q.eq("companyId", user.companyId)).take(25);
    if (bindings.length > 24) throw new Error("Invalid checklist defaults; configuration review required");
    return Promise.all(bindings.map(async binding => {
      const resolved = await resolveChecklistDefault(ctx, binding);
      return { jobType: binding.jobType, propertyType: binding.propertyType, definitionId: binding.definitionId,
        name: resolved.definition?.name ?? null, status: resolved.status };
    }));
  },
});

export const starterCopies = query({
  args: authArgs, returns: v.array(v.object({ starterKey: v.string(), definition: checklistDefinitionDocument })),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const copies = await Promise.all(CHECKLIST_STARTERS.map(async starter => {
      const definition = await ctx.db.query("checklistDefinitions").withIndex("by_companyId_starter_key", q => q.eq("companyId", user.companyId).eq("starter.key", starter.key)).unique();
      return definition ? { starterKey: starter.key, definition } : null;
    }));
    return copies.filter((copy): copy is NonNullable<typeof copy> => copy !== null);
  },
});

export const list = query({
  args: { ...authArgs, purpose: v.optional(checklistPurpose), state: v.optional(v.union(v.literal("active"), v.literal("archived"))), paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(checklistDefinitionDocument), isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    if (!Number.isInteger(args.paginationOpts.numItems) || args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 100) throw new Error("Checklist page size must be 1–100");
    const records = args.purpose
      ? ctx.db.query("checklistDefinitions").withIndex("by_companyId_scopePropertyId_purpose_state", q => {
        const scoped = q.eq("companyId", user.companyId).eq("scopePropertyId", undefined).eq("purpose", args.purpose!);
        return args.state ? scoped.eq("state", args.state) : scoped;
      })
      : ctx.db.query("checklistDefinitions").withIndex("by_companyId_scopePropertyId_state", q =>
        args.state ? q.eq("companyId", user.companyId).eq("scopePropertyId", undefined).eq("state", args.state) : q.eq("companyId", user.companyId).eq("scopePropertyId", undefined));
    const result = await records.order("desc").paginate(args.paginationOpts);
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

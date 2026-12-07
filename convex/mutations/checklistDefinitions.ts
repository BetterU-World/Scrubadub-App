import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { checklistEdit, checklistWriteResult, checklistJobType, checklistPropertyType } from "../lib/checklistDefinitionModel";
import { defaultCompatibility } from "../lib/checklistDefaultResolution";
import { copyChecklistContent, validateChecklistEdit } from "../lib/checklistDefinitionValidation";
import { currentChecklistRevision, insertChecklist, ownedChecklist, ownedChecklistRevision, requireChecklistManager } from "../lib/checklistDefinitions";
import { CHECKLIST_STARTERS } from "../lib/checklistStarters";
import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { logAudit } from "../lib/helpers";

const authArgs = { sessionToken: v.string(), userId: v.optional(v.id("users")) };

export const setDefault = mutation({
  args: { ...authArgs, jobType: checklistJobType, propertyType: checklistPropertyType, definitionId: v.union(v.id("checklistDefinitions"), v.null()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    if (args.definitionId) {
      const definition = await ownedChecklist(ctx, user.companyId, args.definitionId);
      if (definition.scopePropertyId) throw new Error("Property standards cannot be company defaults");
      if (defaultCompatibility(definition, args.jobType, args.propertyType) !== "valid") throw new Error("Choose an active, applicable execution checklist");
      await currentChecklistRevision(ctx, definition);
    }
    const existing = await ctx.db.query("checklistDefaults").withIndex("by_companyId_jobType_propertyType", q =>
      q.eq("companyId", user.companyId).eq("jobType", args.jobType).eq("propertyType", args.propertyType)).unique();
    if (args.definitionId) {
      const fields = { companyId: user.companyId, jobType: args.jobType, propertyType: args.propertyType,
        definitionId: args.definitionId, updatedByUserId: user._id, updatedAt: Date.now() };
      if (existing) await ctx.db.patch(existing._id, fields);
      else await ctx.db.insert("checklistDefaults", fields);
    } else if (existing) await ctx.db.delete(existing._id);
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "select_checklist_default",
      entityType: "checklist_default", entityId: `${args.jobType}:${args.propertyType}`,
      details: JSON.stringify({ definitionId: args.definitionId }) });
    return null;
  },
});

export const create = mutation({
  args: { ...authArgs, content: checklistEdit }, returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    return insertChecklist(ctx, user, validateChecklistEdit(args.content));
  },
});

export const publishRevision = mutation({
  args: { ...authArgs, definitionId: v.id("checklistDefinitions"), expectedRevisionId: v.id("checklistRevisions"), content: checklistEdit },
  returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const definition = await ownedChecklist(ctx, user.companyId, args.definitionId);
    if (definition.state !== "active") throw new Error("Restore the checklist before editing it");
    if (definition.currentRevisionId !== args.expectedRevisionId) throw new Error("Checklist revision changed; refresh before publishing");
    const parent = await currentChecklistRevision(ctx, definition);
    const content = validateChecklistEdit(args.content, parent);
    if (definition.scopePropertyId) {
      const property = await ctx.db.get(definition.scopePropertyId);
      if (!property || property.companyId !== user.companyId || !property.active || content.purpose !== "execution" ||
        !content.applicability.propertyTypes.includes(property.type)) throw new Error("Invalid property checklist applicability");
    }
    const now = Date.now();
    const revisionId = await ctx.db.insert("checklistRevisions", {
      companyId: user.companyId, definitionId: definition._id, number: parent.number + 1,
      parentRevisionId: parent._id, ...content, createdByUserId: user._id, createdAt: now,
    });
    const { sections: _sections, ...summary } = content;
    await ctx.db.patch(definition._id, { ...summary, currentRevisionId: revisionId, updatedByUserId: user._id, updatedAt: now });
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "publish_checklist_revision",
      entityType: "checklist_definition", entityId: definition._id,
      details: JSON.stringify({ revisionId, parentRevisionId: parent._id }) });
    return { definitionId: definition._id, revisionId };
  },
});

export const duplicate = mutation({
  args: { ...authArgs, sourceDefinitionId: v.id("checklistDefinitions"), sourceRevisionId: v.id("checklistRevisions"), name: v.string() },
  returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const source = await ownedChecklist(ctx, user.companyId, args.sourceDefinitionId);
    const revision = await ownedChecklistRevision(ctx, source, args.sourceRevisionId);
    return insertChecklist(ctx, user, copyChecklistContent(revision, args.name), {
      source: { definitionId: source._id, revisionId: revision._id },
    });
  },
});

export const archive = mutation({
  args: { ...authArgs, definitionId: v.id("checklistDefinitions") }, returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const definition = await ownedChecklist(ctx, user.companyId, args.definitionId);
    if (definition.state === "archived") return null;
    await ctx.db.patch(definition._id, { state: "archived", archivedAt: Date.now(), archivedByUserId: user._id,
      updatedAt: Date.now(), updatedByUserId: user._id });
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "archive_checklist_definition",
      entityType: "checklist_definition", entityId: definition._id });
    return null;
  },
});

export const restore = mutation({
  args: { ...authArgs, definitionId: v.id("checklistDefinitions") }, returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const definition = await ownedChecklist(ctx, user.companyId, args.definitionId);
    if (definition.state === "active") return null;
    await ctx.db.patch(definition._id, { state: "active", archivedAt: undefined, archivedByUserId: undefined,
      updatedAt: Date.now(), updatedByUserId: user._id });
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "restore_checklist_definition",
      entityType: "checklist_definition", entityId: definition._id });
    return null;
  },
});

export const activateStarter = mutation({
  args: { ...authArgs, starterKey: v.string() }, returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const starter = CHECKLIST_STARTERS.find(item => item.key === args.starterKey);
    if (!starter) throw new Error("Unknown checklist starter");
    // Indexed read and insertion share a transaction: OCC protects concurrent activations.
    const existing = await ctx.db.query("checklistDefinitions")
      .withIndex("by_companyId_starter_key", q => q.eq("companyId", user.companyId).eq("starter.key", starter.key)).unique();
    if (existing) {
      const revision = await currentChecklistRevision(ctx, existing);
      // Archived copies stay archived; activation never silently restores or overwrites.
      return { definitionId: existing._id, revisionId: revision._id };
    }
    return insertChecklist(ctx, user, validateChecklistEdit(starter.content), { starter: { key: starter.key, version: starter.version } });
  },
});

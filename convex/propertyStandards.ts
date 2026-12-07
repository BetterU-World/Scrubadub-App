import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { checklistContentValidator, checklistJobType, checklistWriteResult } from "./lib/checklistDefinitionModel";
import { copyChecklistContent } from "./lib/checklistDefinitionValidation";
import { insertChecklist, requireChecklistManager } from "./lib/checklistDefinitions";
import { ownedProperty, resolveExecutionRequirements, sectionsDigest } from "./lib/executionRequirements";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { logAudit } from "./lib/helpers";

const argsBase = { sessionToken: v.string(), userId: v.optional(v.id("users")), propertyId: v.id("properties"), jobType: checklistJobType };

export const effective = query({
  args: argsBase,
  returns: v.object({ source: v.union(v.literal("property"), v.literal("company"), v.literal("system")),
    definitionId: v.union(v.id("checklistDefinitions"), v.null()), revisionId: v.union(v.id("checklistRevisions"), v.null()),
    overrideDefinitionId: v.union(v.id("checklistDefinitions"), v.null()), content: checklistContentValidator }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const property = await ownedProperty(ctx, user.companyId, args.propertyId);
    const resolved = await resolveExecutionRequirements(ctx, { companyId: user.companyId, propertyId: property._id, type: args.jobType });
    const binding = await ctx.db.query("propertyChecklistBindings").withIndex("by_companyId_propertyId_jobType", q =>
      q.eq("companyId", user.companyId).eq("propertyId", property._id).eq("jobType", args.jobType)).unique();
    return { source: resolved.source, definitionId: resolved.revision?.definitionId ?? null, revisionId: resolved.revision?._id ?? null,
      overrideDefinitionId: binding?.definitionId ?? null,
      content: { name: resolved.revision?.name ?? "SCRUB service standard", purpose: "execution" as const,
        applicability: { jobTypes: [args.jobType], propertyTypes: [property.type] }, sections: resolved.sections } };
  },
});

export const customize = mutation({
  args: argsBase, returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const property = await ownedProperty(ctx, user.companyId, args.propertyId);
    if (!property.active) throw new Error("Restore the property before customizing standards");
    const resolved = await resolveExecutionRequirements(ctx, { companyId: user.companyId, propertyId: property._id, type: args.jobType });
    // Retry-safe: valid current overrides are opened, never copied over themselves.
    if (resolved.source === "property" && resolved.revision) return { definitionId: resolved.revision.definitionId, revisionId: resolved.revision._id };
    const created = await insertChecklist(ctx, user, copyChecklistContent({
      name: "Property service standard", purpose: "execution", applicability: { jobTypes: [args.jobType], propertyTypes: [property.type] }, sections: resolved.sections,
    }), { scopePropertyId: property._id,
      ...(resolved.revision ? { source: { definitionId: resolved.revision.definitionId, revisionId: resolved.revision._id } }
        : { systemSourceDigest: await sectionsDigest(resolved.sections) }) });
    const existing = await ctx.db.query("propertyChecklistBindings").withIndex("by_companyId_propertyId_jobType", q =>
      q.eq("companyId", user.companyId).eq("propertyId", property._id).eq("jobType", args.jobType)).unique();
    const fields = { companyId: user.companyId, propertyId: property._id, jobType: args.jobType,
      definitionId: created.definitionId, updatedAt: Date.now(), updatedByUserId: user._id };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("propertyChecklistBindings", fields);
    return created;
  },
});

export const reset = mutation({
  args: { ...argsBase, expectedDefinitionId: v.id("checklistDefinitions") }, returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    await ownedProperty(ctx, user.companyId, args.propertyId);
    const binding = await ctx.db.query("propertyChecklistBindings").withIndex("by_companyId_propertyId_jobType", q =>
      q.eq("companyId", user.companyId).eq("propertyId", args.propertyId).eq("jobType", args.jobType)).unique();
    if (!binding) return null;
    if (binding.definitionId !== args.expectedDefinitionId) throw new Error("Property standard changed; reload before resetting");
    await ctx.db.delete(binding._id);
    await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "reset_property_checklist", entityType: "property", entityId: args.propertyId,
      details: JSON.stringify({ jobType: args.jobType, definitionId: binding.definitionId }) });
    return null;
  },
});

import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "./_generated/server";
import { checklistContentValidator, checklistJobType, checklistWriteResult, checklistEdit } from "./lib/checklistDefinitionModel";
import { copyChecklistContent, validateChecklistEdit } from "./lib/checklistDefinitionValidation";
import { insertChecklist, requireChecklistManager, publishChecklistRevision } from "./lib/checklistDefinitions";
import type { Id, Doc } from "./_generated/dataModel";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import { resolvePropertyConditionRequirement } from "./lib/propertyConditionRequirements";
import { ownedProperty, resolveExecutionRequirements, sectionsDigest } from "./lib/executionRequirements";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { logAudit } from "./lib/helpers";

const argsBase = { sessionToken: v.string(), userId: v.optional(v.id("users")), propertyId: v.id("properties"), jobType: checklistJobType };

/** Configuration-only selector; does not grant general property/client access. */
export const listProperties = query({
  args: { sessionToken: v.string(), userId: v.optional(v.id("users")), paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(v.object({ _id: v.id("properties"), name: v.string(), active: v.boolean() })), isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    if (!Number.isInteger(args.paginationOpts.numItems) || args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 50) throw new Error("Property page size must be 1–50");
    // The pinned SDK validator/runtime support these pagination budgets even
    // though its public PaginationOptions interface lists only cursor/numItems.
    const paginationOpts = { ...args.paginationOpts, maximumBytesRead: 512 * 1024, maximumRowsRead: 50 };
    const result = await ctx.db.query("properties").withIndex("by_companyId", q => q.eq("companyId", user.companyId)).paginate(paginationOpts);
    return { page: result.page.map(property => ({ _id: property._id, name: property.name, active: property.active })), isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

async function standardsState(ctx: QueryCtx | MutationCtx, companyId: Id<"companies">, propertyId: Id<"properties">, jobType: Doc<"jobs">["type"]) {
  const property = await ownedProperty(ctx, companyId, propertyId);
  const context = { companyId, propertyId, type: jobType };
  const resolved = await resolveExecutionRequirements(ctx, context);
  const inherited = await resolveExecutionRequirements(ctx, context, { ignoreProperty: true });
  const binding = await ctx.db.query("propertyChecklistBindings").withIndex("by_companyId_propertyId_jobType", q =>
    q.eq("companyId", companyId).eq("propertyId", propertyId).eq("jobType", jobType)).unique();
  const version = JSON.stringify([property.active, property.type, binding?.definitionId ?? null, resolved.source,
    resolved.revision?._id ?? await sectionsDigest(resolved.sections), inherited.revision?._id ?? await sectionsDigest(inherited.sections)]);
  return { property, resolved, inherited, binding, version };
}

export const services = query({
  args: { sessionToken: v.string(), userId: v.optional(v.id("users")), propertyId: v.id("properties") },
  returns: v.array(checklistJobType),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const property = await ownedProperty(ctx, user.companyId, args.propertyId);
    const types = ["standard", "deep_clean", "turnover", "move_in_out", "maintenance", "post_construction"] as const;
    const bindings = await ctx.db.query("propertyChecklistBindings").withIndex("by_companyId_propertyId_jobType", q => q.eq("companyId", user.companyId).eq("propertyId", args.propertyId)).take(7);
    if (bindings.length > 6) throw new Error("Property standards need configuration review");
    const used = await Promise.all(types.map(type => ctx.db.query("jobs").withIndex("by_companyId_propertyId_type", q => q.eq("companyId", user.companyId).eq("propertyId", args.propertyId).eq("type", type)).first()));
    return types.filter((type, index) => type === "standard" || type === "deep_clean" || (type === "turnover" && property.type === "vacation_rental") || used[index] || bindings.some(binding => binding.jobType === type));
  },
});

export const effective = query({
  args: argsBase,
  returns: v.object({ source: v.union(v.literal("property"), v.literal("company"), v.literal("system")),
    definitionId: v.union(v.id("checklistDefinitions"), v.null()), revisionId: v.union(v.id("checklistRevisions"), v.null()),
    overrideDefinitionId: v.union(v.id("checklistDefinitions"), v.null()), content: checklistContentValidator,
    version: v.string(), propertyActive: v.boolean(), invalidOverride: v.boolean(), inheritedSource: v.union(v.literal("company"), v.literal("system")), inheritedName: v.string(), requiresPropertyConditionCheck: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    const { property, resolved, inherited, binding, version } = await standardsState(ctx, user.companyId, args.propertyId, args.jobType);
    return { source: resolved.source, definitionId: resolved.revision?.definitionId ?? null, revisionId: resolved.revision?._id ?? null,
      overrideDefinitionId: binding?.definitionId ?? null,
      version, propertyActive: property.active, invalidOverride: Boolean(binding && resolved.source !== "property"), inheritedSource: inherited.source as "company" | "system",
      inheritedName: inherited.revision?.name ?? "SCRUB", requiresPropertyConditionCheck: await resolvePropertyConditionRequirement(ctx, { companyId: user.companyId, propertyId: property._id }),
      content: { name: resolved.revision?.name ?? "SCRUB service standard", purpose: "execution" as const,
        applicability: { jobTypes: [args.jobType], propertyTypes: [property.type] }, sections: resolved.sections } };
  },
});

/** Opening a builder is read-only. Only this deliberate save activates a copy. */
export const save = mutation({
  args: { ...argsBase, expectedVersion: v.string(), content: checklistEdit }, returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    const state = await standardsState(ctx, user.companyId, args.propertyId, args.jobType);
    if (state.version !== args.expectedVersion) throw new Error("Checklist revision changed; inspect the latest version before saving");
    if (!state.property.active) throw new Error("Restore the property before customizing standards");
    if (args.content.purpose !== "execution" || args.content.applicability.jobTypes.length !== 1 || args.content.applicability.jobTypes[0] !== args.jobType ||
      args.content.applicability.propertyTypes.length !== 1 || args.content.applicability.propertyTypes[0] !== state.property.type) throw new Error("Invalid property checklist applicability");
    if (state.resolved.source === "property" && state.resolved.revision) return publishChecklistRevision(ctx, user, state.resolved.revision.definitionId, state.resolved.revision._id, args.content);
    const parent = { name: args.content.name, purpose: "execution" as const, applicability: args.content.applicability, sections: state.resolved.sections };
    const content = copyChecklistContent(validateChecklistEdit(args.content, parent));
    const created = await insertChecklist(ctx, user, content, { scopePropertyId: state.property._id,
      ...(state.resolved.revision ? { source: { definitionId: state.resolved.revision.definitionId, revisionId: state.resolved.revision._id } } : { systemSourceDigest: await sectionsDigest(state.resolved.sections) }) });
    const fields = { companyId: user.companyId, propertyId: state.property._id, jobType: args.jobType, definitionId: created.definitionId, updatedAt: Date.now(), updatedByUserId: user._id };
    if (state.binding) await ctx.db.patch(state.binding._id, fields); else await ctx.db.insert("propertyChecklistBindings", fields);
    return created;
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
  args: { ...argsBase, expectedDefinitionId: v.id("checklistDefinitions"), expectedVersion: v.optional(v.string()) }, returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    await ownedProperty(ctx, user.companyId, args.propertyId);
    if (args.expectedVersion && (await standardsState(ctx, user.companyId, args.propertyId, args.jobType)).version !== args.expectedVersion) throw new Error("Checklist revision changed; reload before resetting");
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

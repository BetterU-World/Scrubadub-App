import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import {
  checklistEdit,
  checklistDefinitionDocument,
  checklistRevisionDocument,
  checklistWriteResult,
} from "./lib/checklistDefinitionModel";
import {
  requireChecklistManager,
  ownedChecklist,
  currentChecklistRevision,
  insertChecklist,
  publishChecklistRevision,
} from "./lib/checklistDefinitions";
import { validateChecklistEdit } from "./lib/checklistDefinitionValidation";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { logAudit } from "./lib/helpers";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
const auth = {
  sessionToken: v.string(),
  userId: v.optional(v.id("users")),
  addOnId: v.id("companyAddOns"),
};
async function owned(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  id: Id<"companyAddOns">,
) {
  const item = await ctx.db.get(id);
  if (!item || item.companyId !== companyId)
    throw Error("Add-on not found or access denied");
  return item;
}
export const get = query({
  args: auth,
  returns: v.object({
    definition: v.union(checklistDefinitionDocument, v.null()),
    revision: v.union(checklistRevisionDocument, v.null()),
    editable: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(
        ctx,
        args.sessionToken,
        args.userId,
      ),
      item = await owned(ctx, user.companyId, args.addOnId);
    const definition = item.checklistDefinitionId
      ? await ownedChecklist(ctx, user.companyId, item.checklistDefinitionId)
      : null;
    return {
      definition,
      revision: definition
        ? await currentChecklistRevision(ctx, definition)
        : null,
      editable: item.archivedAt === undefined && item.isActive,
    };
  },
});
const expected = {
  expectedDefinitionId: v.union(v.id("checklistDefinitions"), v.null()),
  expectedRevisionId: v.union(v.id("checklistRevisions"), v.null()),
};
async function checked(
  ctx: MutationCtx,
  args: {
    sessionToken: string;
    userId?: Id<"users">;
    addOnId: Id<"companyAddOns">;
    expectedDefinitionId: Id<"checklistDefinitions"> | null;
    expectedRevisionId: Id<"checklistRevisions"> | null;
  },
) {
  const user = await requireChecklistManager(
    ctx,
    args.sessionToken,
    args.userId,
  );
  await requireSubscriptionOperation(
    ctx,
    user.companyId,
    "operational_configuration",
  );
  const item = await owned(ctx, user.companyId, args.addOnId);
  if (item.archivedAt !== undefined || !item.isActive)
    throw Error(
      "Restore and activate the add-on before configuring its checklist",
    );
  if ((item.checklistDefinitionId ?? null) !== args.expectedDefinitionId)
    throw Error("Checklist revision changed; reload before saving");
  const definition = item.checklistDefinitionId
    ? await ownedChecklist(ctx, user.companyId, item.checklistDefinitionId)
    : null;
  if ((definition?.currentRevisionId ?? null) !== args.expectedRevisionId)
    throw Error("Checklist revision changed; reload before saving");
  return { user, item, definition };
}
export const save = mutation({
  args: { ...auth, ...expected, content: checklistEdit },
  returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const { user, definition } = await checked(ctx, args);
    if (
      args.content.purpose !== "add_on" ||
      args.content.sections.some((s) => s.propertyConditionCheck)
    )
      throw Error(
        "Choose an add-on checklist without property-condition sections",
      );
    if (
      definition &&
      (definition.purpose !== "add_on" || definition.scopePropertyId)
    )
      throw Error("Invalid add-on checklist binding");
    const result = definition
      ? await publishChecklistRevision(
          ctx,
          user,
          definition._id,
          args.expectedRevisionId!,
          args.content,
        )
      : await insertChecklist(ctx, user, validateChecklistEdit(args.content));
    await ctx.db.patch(args.addOnId, {
      checklistDefinitionId: result.definitionId,
    });
    await logAudit(ctx, {
      companyId: user.companyId,
      userId: user._id,
      action: "save_add_on_checklist",
      entityType: "company_add_on",
      entityId: args.addOnId,
      details: JSON.stringify(result),
    });
    return result;
  },
});
export const bind = mutation({
  args: {
    ...auth,
    ...expected,
    definitionId: v.union(v.id("checklistDefinitions"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user } = await checked(ctx, args);
    if (args.definitionId) {
      const definition = await ownedChecklist(
          ctx,
          user.companyId,
          args.definitionId,
        ),
        revision = await currentChecklistRevision(ctx, definition);
      if (
        definition.state !== "active" ||
        definition.purpose !== "add_on" ||
        definition.scopePropertyId ||
        revision.purpose !== "add_on" ||
        revision.sections.some((s) => s.propertyConditionCheck)
      )
        throw Error("Choose an active add-on checklist");
    }
    await ctx.db.patch(args.addOnId, {
      checklistDefinitionId: args.definitionId ?? undefined,
    });
    await logAudit(ctx, {
      companyId: user.companyId,
      userId: user._id,
      action: "bind_add_on_checklist",
      entityType: "company_add_on",
      entityId: args.addOnId,
      details: JSON.stringify({ definitionId: args.definitionId }),
    });
    return null;
  },
});

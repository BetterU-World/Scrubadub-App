import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { validateChecklistEdit } from "./checklistDefinitionValidation";
import type { ChecklistEdit } from "./checklistDefinitionModel";
import type { ChecklistContent } from "./checklistDefinitionModel";
import { requireOwnerOrManagerCapability } from "./sessionAuth";
import { logAudit } from "./helpers";
import { publishReferencePhotos } from "./referencePhotos";

export const requireChecklistManager = (ctx: QueryCtx | MutationCtx, sessionToken: string, userId?: Id<"users">) =>
  requireOwnerOrManagerCapability(ctx, sessionToken, userId, "canManageBusinessConfiguration");

export async function ownedChecklist(ctx: QueryCtx | MutationCtx, companyId: Id<"companies">, definitionId: Id<"checklistDefinitions">) {
  const definition = await ctx.db.get(definitionId);
  if (!definition || definition.companyId !== companyId) throw new Error("Checklist not found or access denied");
  return definition;
}

export async function ownedChecklistRevision(ctx: QueryCtx | MutationCtx, definition: Doc<"checklistDefinitions">, revisionId: Id<"checklistRevisions">) {
  const revision = await ctx.db.get(revisionId);
  if (!revision || revision.companyId !== definition.companyId || revision.definitionId !== definition._id) {
    throw new Error("Checklist revision not found or access denied");
  }
  return revision;
}

export async function currentChecklistRevision(ctx: QueryCtx | MutationCtx, definition: Doc<"checklistDefinitions">) {
  if (!definition.currentRevisionId) throw new Error("Checklist has no published revision");
  return ownedChecklistRevision(ctx, definition, definition.currentRevisionId);
}

/** Only this module inserts initial revisions; there is no revision update/delete API. */
export async function insertChecklist(ctx: MutationCtx, user: { _id: Id<"users">; companyId: Id<"companies"> },
  content: ChecklistContent, provenance: Pick<Doc<"checklistDefinitions">, "starter" | "source" | "scopePropertyId" | "systemSourceDigest"> = {}) {
  await publishReferencePhotos(ctx, user, content);
  const now = Date.now();
  const { sections: _sections, ...summary } = content;
  const definitionId = await ctx.db.insert("checklistDefinitions", {
    companyId: user.companyId, ...summary, state: "active", currentRevisionId: null, ...provenance,
    createdByUserId: user._id, createdAt: now, updatedByUserId: user._id, updatedAt: now,
  });
  const revisionId = await ctx.db.insert("checklistRevisions", {
    companyId: user.companyId, definitionId, number: 1, ...content, createdByUserId: user._id, createdAt: now,
  });
  await ctx.db.patch(definitionId, { currentRevisionId: revisionId });
  await logAudit(ctx, { companyId: user.companyId, userId: user._id, action: "create_checklist_definition",
    entityType: "checklist_definition", entityId: definitionId, details: JSON.stringify({ revisionId, ...provenance }) });
  return { definitionId, revisionId };
}

export async function publishChecklistRevision(ctx: MutationCtx, user: { _id: Id<"users">; companyId: Id<"companies"> }, definitionId: Id<"checklistDefinitions">, expectedRevisionId: Id<"checklistRevisions">, input: ChecklistEdit) {
    const definition = await ownedChecklist(ctx, user.companyId, definitionId);
    if (definition.state !== "active") throw new Error("Restore the checklist before editing it");
    if (definition.currentRevisionId !== expectedRevisionId) throw new Error("Checklist revision changed; refresh before publishing");
    const parent = await currentChecklistRevision(ctx, definition);
    const content = validateChecklistEdit(input, parent);
    await publishReferencePhotos(ctx, user, content);
    if (definition.scopePropertyId) {
      const property = await ctx.db.get(definition.scopePropertyId);
      if (!property || property.companyId !== user.companyId || !property.active || !["execution", "inspection"].includes(content.purpose) ||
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
}

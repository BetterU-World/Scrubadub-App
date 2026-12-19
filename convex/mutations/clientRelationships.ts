import { internal } from "../_generated/api";
import { normalizeRecipient } from "../lib/guestInvoice";
import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { logAudit } from "../lib/helpers";
import { requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { createRelationshipForActor, ensureClientRelationshipForLead, patchFromArgs, relationshipFields } from "../lib/clientRelationships";

async function requireOwnedRelationship(ctx: any, sessionToken: string, userId: any, relationshipId: any) {
  const owner = await requireOwnerOrManagerCapability(ctx, sessionToken, userId, "canManageClients");
  const relationship = await ctx.db.get(relationshipId);
  if (!relationship) throw new Error("Client relationship not found");
  if (relationship.companyId !== owner.companyId) throw new Error("Access denied");
  return { owner, relationship };
}

async function getOwnedRelationshipOrUndefined(
  ctx: any,
  sessionToken: string,
  userId: any,
  relationshipId: any
) {
  if (!relationshipId) return undefined;
  const { relationship } = await requireOwnedRelationship(ctx, sessionToken, userId, relationshipId);
  return relationship._id;
}

export const create = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    originatingPropertyId: v.optional(v.id("properties")),
    ...relationshipFields,
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageClients");
    await requireSubscriptionOperation(ctx, owner.companyId, "new_operational_work");
    return createRelationshipForActor(ctx, owner, args);
  },
});


export const update = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    relationshipId: v.id("clientRelationships"),
    ...relationshipFields,
  },
  handler: async (ctx, args) => {
    const { owner } = await requireOwnedRelationship(ctx, args.sessionToken, args.userId, args.relationshipId);
    await requireSubscriptionOperation(ctx, owner.companyId!, "operational_configuration");
    const prior = await ctx.db.get(args.relationshipId);
    if (!prior) throw Error("Access denied");
    const patch = patchFromArgs(args);
    const changed = normalizeRecipient(prior.email) !== normalizeRecipient(patch.email) || prior.status !== patch.status;
    const revision = (prior.invoiceRecipientRevision ?? 0) + 1;
    if (changed) await ctx.scheduler.runAfter(0, internal.invoicePaymentInternal.invalidateRecipient, {
      companyId: prior.companyId, relationshipId: prior._id, revision, cursor: null,
    });
    await ctx.db.patch(args.relationshipId, {
      ...patch, ...(changed ? { invoiceRecipientRevision: revision } : {}),
      updatedAt: Date.now(),
    });

    await logAudit(ctx, {
      companyId: owner.companyId!,
      userId: owner._id,
      action: "update_client_relationship",
      entityType: "clientRelationship",
      entityId: args.relationshipId,
    });
  },
});

export const createFromClientRequest = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    clientRequestId: v.id("clientRequests"),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
    await requireSubscriptionOperation(ctx, owner.companyId, "new_operational_work");
    const request = await ctx.db.get(args.clientRequestId);
    if (!request) throw new Error("Lead not found");
    if (request.companyId !== owner.companyId) throw new Error("Access denied");

    const relationshipId = await ensureClientRelationshipForLead(ctx, request);

    await logAudit(ctx, {
      companyId: owner.companyId!,
      userId: owner._id,
      action: "create_client_relationship_from_lead",
      entityType: "clientRelationship",
      entityId: relationshipId,
      details: String(request._id),
    });

    return relationshipId;
  },
});

export const linkClientRequest = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    clientRequestId: v.id("clientRequests"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
    await requireSubscriptionOperation(ctx, owner.companyId, "new_operational_work");
    const request = await ctx.db.get(args.clientRequestId);
    if (!request) throw new Error("Lead not found");
    if (request.companyId !== owner.companyId) throw new Error("Access denied");

    await ctx.db.patch(args.clientRequestId, {
      clientRelationshipId: await getOwnedRelationshipOrUndefined(
        ctx,
        args.sessionToken,
        args.userId,
        args.clientRelationshipId
      ),
    });
  },
});

export const linkCommercialAccount = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    commercialAccountId: v.id("commercialAccounts"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
    await requireSubscriptionOperation(ctx, owner.companyId, "new_operational_work");
    const account = await ctx.db.get(args.commercialAccountId);
    if (!account) throw new Error("Commercial account not found");
    if (account.companyId !== owner.companyId) throw new Error("Access denied");

    await ctx.db.patch(args.commercialAccountId, {
      clientRelationshipId: await getOwnedRelationshipOrUndefined(
        ctx,
        args.sessionToken,
        args.userId,
        args.clientRelationshipId
      ),
      updatedAt: Date.now(),
    });
  },
});

export const linkProperty = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    propertyId: v.id("properties"),
    clientRelationshipId: v.optional(v.id("clientRelationships")),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageClients");
    await requireSubscriptionOperation(ctx, owner.companyId, "new_operational_work");
    const property = await ctx.db.get(args.propertyId);
    if (!property) throw new Error("Property not found");
    if (property.companyId !== owner.companyId) throw new Error("Access denied");

    await ctx.db.patch(args.propertyId, {
      clientRelationshipId: await getOwnedRelationshipOrUndefined(
        ctx,
        args.sessionToken,
        args.userId,
        args.clientRelationshipId
      ),
    });
  },
});

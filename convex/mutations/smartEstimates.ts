import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { ConvexError, v, type Infer } from "convex/values";
import { internalMutation, mutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { propertyTypeFromRequestLeadType } from "../lib/commercialEligibility";
import { calculateEstimate, estimateBaseValidator, estimateOverrideValidator, estimateProposalBase, validateEstimateDraft, validateEstimateHandoff } from "../lib/smartEstimatePricing";
import { requireSmartEstimatePreview } from "../lib/smartEstimateAccess";
import { hasOwnerOrManagerPermission } from "../lib/auth";
import { getOwnedProposal, requireDraft } from "./proposals";
import { draftResult, estimateProspect } from "../lib/estimateDraftModel";

const authArgs = { userId: v.id("users"), sessionToken: v.string() };
const draftInputs = { input: estimateBaseValidator, override: v.optional(estimateOverrideValidator), profileRevisionId: v.optional(v.id("smartPricingProfileRevisions")) };
const openArgs = { ...authArgs, clientRequestId: v.id("clientRequests"), walkthroughId: v.optional(v.id("walkthroughs")), ...draftInputs };
const saveArgs = { ...authArgs, estimateId: v.id("smartEstimates"), expectedDraftRevision: v.number(), walkthroughId: v.optional(v.id("walkthroughs")), ...draftInputs };
const replaceArgs = { ...authArgs, estimateId: v.id("smartEstimates"), expectedDraftRevision: v.number(), replacementId: v.id("walkthroughs") };
const approveArgs = {
  ...authArgs, estimateId: v.id("smartEstimates"), expectedDraftRevision: v.number(),
  proposal: v.optional(v.object({ proposalId: v.id("proposals"), expectedProposalRevision: v.number() })),
};
const applyArgs = { ...authArgs, estimateId: v.id("smartEstimates"), revisionId: v.id("smartEstimateRevisions"), proposalId: v.id("proposals"), expectedProposalRevision: v.number() };

async function requireSales(ctx: MutationCtx, args: Infer<typeof authValidator>) {
  const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
  if (!actor.companyId) throw new Error("Company access required");
  await requireSubscriptionOperation(ctx, actor.companyId, "operational_configuration");
  return actor.companyId;
}

const authValidator = v.object(authArgs);

const quickRequestFields = {
    customer: v.union(
      v.object({ kind: v.literal("prospect"), name: v.string(), email: v.string() }),
      v.object({ kind: v.literal("existing"), relationshipId: v.id("clientRelationships"),
        propertyId: v.optional(v.id("properties")) }),
    ),
    leadType: v.union(v.literal("residential"), v.literal("str_airbnb"), v.literal("commercial")),
    address: v.optional(v.string()),
};
const quickRequestValidator = v.object(quickRequestFields);

async function insertEstimateRequest(ctx: MutationCtx, actor: Doc<"users"> & { companyId: Id<"companies"> }, args: Infer<typeof quickRequestValidator>, receipt?: string) {
    let requesterName: string;
    let requesterEmail: string;
    let relationshipId: Id<"clientRelationships"> | undefined;
    let property: Doc<"properties"> | null = null;
    if (args.customer.kind === "existing") {
      // Reusing a customer for a sales request is already allowed to sales staff.
      // Selecting a canonical location retains the separate client-management boundary.
      const relationship = await ctx.db.get(args.customer.relationshipId);
      if (!relationship || relationship.companyId !== actor.companyId || relationship.status !== "active") {
        throw new ConvexError("quickEstimate.customerUnavailable");
      }
      relationshipId = relationship._id;
      requesterName = relationship.primaryContactName?.trim() || relationship.displayName.trim();
      requesterEmail = relationship.email?.trim().toLowerCase() || "";
      if (args.customer.propertyId) {
        if (!hasOwnerOrManagerPermission(actor, "canManageClients")) throw new ConvexError("quickEstimate.locationPermission");
        property = await ctx.db.get(args.customer.propertyId);
        if (!property || property.companyId !== actor.companyId || !property.active || property.clientRelationshipId !== relationshipId) {
          throw new ConvexError("quickEstimate.locationUnavailable");
        }
        if (property.type !== propertyTypeFromRequestLeadType(args.leadType)) throw new ConvexError("quickEstimate.locationTypeMismatch");
      }
    } else {
      requesterName = args.customer.name.trim();
      requesterEmail = args.customer.email.trim().toLowerCase();
    }
    if (!requesterName || requesterName.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail) || requesterEmail.length > 200) {
      throw new ConvexError("quickEstimate.contactRequired");
    }
    const address = property?.address || args.address?.trim();
    if (address && address.length > 500) throw new ConvexError("quickEstimate.addressTooLong");
    const now = Date.now();
    const requestId = await ctx.db.insert("clientRequests", {
      companyId: actor.companyId, createdByUserId: actor._id, idempotencyKey: receipt,
      createdAt: now, status: "new", source: "manual", leadStage: "new", lastStageChangedAt: now,
      requesterName, requesterEmail, clientRelationshipId: relationshipId, propertyId: property?._id,
      propertySnapshot: { address: address || undefined, name: property?.name }, leadType: args.leadType,
    });
    return requestId;
}

// A transient calculation becomes request-bound only after explicit customer intake.
// The existing request index supplies a durable OCC-protected receipt without a new schema.
export const saveQuick = mutation({
  args: {
    ...authArgs, ...draftInputs, idempotencyKey: v.string(),
    ...quickRequestFields,
  },
  returns: v.object({ requestId: v.id("clientRequests"), estimateId: v.id("smartEstimates"), recovered: v.boolean() }),
  handler: async (ctx, args): Promise<{ requestId: Id<"clientRequests">; estimateId: Id<"smartEstimates">; recovered: boolean }> => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    await requireSubscriptionOperation(ctx, actor.companyId, "new_operational_work");
    await requireSubscriptionOperation(ctx, actor.companyId, "operational_configuration");
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(args.idempotencyKey)) throw new ConvexError("quickEstimate.invalidSaveKey");
    const receipt = `quick-estimate:${actor.companyId}:${actor._id}:${args.idempotencyKey}`;
    const previous = await ctx.db.query("clientRequests")
      .withIndex("by_originClientUserId_idempotencyKey", q => q.eq("originClientUserId", undefined).eq("idempotencyKey", receipt))
      .unique();
    if (previous) {
      if (previous.companyId !== actor.companyId || previous.createdByUserId !== actor._id) throw new Error("Access denied");
      const estimate = await ctx.db.query("smartEstimates")
        .withIndex("by_companyId_clientRequestId", q => q.eq("companyId", actor.companyId).eq("clientRequestId", previous._id)).unique();
      if (!estimate) throw new ConvexError("quickEstimate.resumeRequired");
      // A retry returns the committed result; it never overwrites later edits.
      return { requestId: previous._id, estimateId: estimate._id, recovered: true };
    }
    validateEstimateDraft(args.input, args.override);
    calculateEstimate(args.input, [], args.override);
    const requestId = await insertEstimateRequest(ctx, actor, args, receipt);
    // Nested mutations share this transaction: any profile/context/persistence failure
    // rolls back both the request and its idempotency receipt.
    const estimateId = await ctx.runMutation(internal.mutations.smartEstimates.openDraft, {
      ...authArgsFrom(args), clientRequestId: requestId, input: args.input,
      override: args.override, profileRevisionId: args.profileRevisionId,
    });
    return { requestId, estimateId, recovered: false };
  },
});

function authArgsFrom(args: Infer<typeof authValidator>) {
  return { userId: args.userId, sessionToken: args.sessionToken };
}

export async function estimateContext(ctx: MutationCtx | QueryCtx, companyId: Id<"companies">, requestId?: Id<"clientRequests">, walkthroughId?: Id<"walkthroughs">) {
  const request = requestId ? await ctx.db.get(requestId) : null;
  if (requestId && (!request || request.companyId !== companyId)) throw new Error("Access denied");
  const walkthrough = walkthroughId ? await ctx.db.get(walkthroughId) : null;
  if (walkthroughId && (!walkthrough || walkthrough.companyId !== companyId || walkthrough.clientRequestId !== requestId)) {
    throw new Error("Walkthrough must match the estimate request");
  }
  if (walkthrough?.propertyId && request?.propertyId && walkthrough.propertyId !== request.propertyId) {
    throw new Error("Walkthrough property must match the request");
  }
  if (walkthrough?.clientRelationshipId && request?.clientRelationshipId &&
      walkthrough.clientRelationshipId !== request.clientRelationshipId) {
    throw new Error("Walkthrough client must match the request");
  }
  const propertyId = request?.propertyId ?? walkthrough?.propertyId;
  const relationshipId = request?.clientRelationshipId ?? walkthrough?.clientRelationshipId;
  if (relationshipId && (await ctx.db.get(relationshipId))?.companyId !== companyId) {
    throw new Error("Estimate client is outside the company");
  }
  const property = propertyId ? await ctx.db.get(propertyId) : null;
  if (propertyId) {
    if (!property || property.companyId !== companyId ||
        (relationshipId && property.clientRelationshipId && property.clientRelationshipId !== relationshipId)) {
      throw new Error("Estimate property must match the company and client");
    }
  }
  return { propertyId, relationshipId, property, walkthrough, request, propertyType: property?.type ?? propertyTypeFromRequestLeadType(request?.leadType) };
}

export async function eligibleEstimateReplacement(
  ctx: MutationCtx | QueryCtx,
  estimate: Doc<"smartEstimates">,
  linked: Awaited<ReturnType<typeof estimateContext>>,
  replacementId: Id<"walkthroughs">,
) {
  if (linked.walkthrough?.status !== "archived" || linked.walkthrough._id === replacementId) return null;
  const candidate = await estimateContext(ctx, estimate.companyId, estimate.clientRequestId, replacementId);
  if (!candidate.walkthrough || candidate.walkthrough.status === "archived" ||
      candidate.walkthrough.appointmentStatus === "cancelled" ||
      (estimate.propertyId !== undefined && estimate.propertyId !== candidate.propertyId) ||
      (linked.propertyId !== undefined && linked.propertyId !== candidate.propertyId) ||
      (linked.relationshipId !== undefined && linked.relationshipId !== candidate.relationshipId)) return null;
  return { ...candidate, walkthrough: candidate.walkthrough };
}

async function ownedEstimate(ctx: MutationCtx, args: Infer<typeof authValidator> & { estimateId: Id<"smartEstimates"> }) {
  const companyId = await requireSales(ctx, args);
  const estimate = await ctx.db.get(args.estimateId);
  if (!estimate || estimate.companyId !== companyId) throw new Error("Access denied");
  if (!estimate.clientRequestId || estimate.archivedAt !== undefined) throw new Error("Open an active request-associated estimate");
  const context = await estimateContext(ctx, companyId, estimate.clientRequestId, estimate.walkthroughId);
  return { estimate, ...context };
}

async function validateDraftProfile(ctx: MutationCtx, companyId: Id<"companies">, id?: Id<"smartPricingProfileRevisions">, previous?: Id<"smartPricingProfileRevisions">) {
  if (!id || id === previous) return;
  const revision = await ctx.db.get(id);
  const profile = revision && await ctx.db.get(revision.profileId);
  if (!revision || revision.companyId !== companyId || !profile || profile.companyId !== companyId || profile.archivedAt !== undefined) {
    throw new Error("Pricing profile is unavailable");
  }
}

export const openDraft = internalMutation({
  args: openArgs,
  returns: v.id("smartEstimates"),
  handler: async (ctx, args) => {
    const companyId = await requireSales(ctx, args);
    const { propertyId } = await estimateContext(ctx, companyId, args.clientRequestId, args.walkthroughId);
    const existing = await ctx.db.query("smartEstimates")
      .withIndex("by_companyId_clientRequestId", q => q.eq("companyId", companyId).eq("clientRequestId", args.clientRequestId))
      .unique();
    if (existing) {
      await estimateContext(ctx, companyId, existing.clientRequestId, existing.walkthroughId);
      if (args.walkthroughId && existing.walkthroughId && args.walkthroughId !== existing.walkthroughId) {
        throw new Error("Existing estimate has a different walkthrough");
      }
      return existing._id;
    }
    validateEstimateDraft(args.input, args.override);
    await validateDraftProfile(ctx, companyId, args.profileRevisionId);
    return await ctx.db.insert("smartEstimates", {
      companyId, clientRequestId: args.clientRequestId, walkthroughId: args.walkthroughId,
      propertyId, draftRevision: 1, input: args.input, override: args.override, profileRevisionId: args.profileRevisionId,
    });
  },
});

export const saveDraft = internalMutation({
  args: saveArgs,
  returns: v.number(),
  handler: async (ctx, args) => {
    const { estimate, propertyId } = await ownedEstimate(ctx, args);
    if (estimate.draftRevision !== args.expectedDraftRevision) throw new Error("Estimate draft changed");
    if (args.walkthroughId && estimate.walkthroughId && args.walkthroughId !== estimate.walkthroughId) {
      throw new Error("Existing estimate has a different walkthrough");
    }
    const walkthrough = args.walkthroughId
      ? await estimateContext(ctx, estimate.companyId, estimate.clientRequestId, args.walkthroughId)
      : null;
    validateEstimateDraft(args.input, args.override);
    await validateDraftProfile(ctx, estimate.companyId, args.profileRevisionId, estimate.profileRevisionId);
    const draftRevision = estimate.draftRevision + 1;
    await ctx.db.patch(estimate._id, {
      draftRevision, input: args.input, override: args.override, profileRevisionId: args.profileRevisionId,
      walkthroughId: estimate.walkthroughId ?? args.walkthroughId,
      propertyId: walkthrough?.propertyId ?? propertyId,
    });
    return draftRevision;
  },
});

export const replaceWalkthrough = internalMutation({
  args: replaceArgs, returns: v.number(),
  handler: async (ctx, args) => {
    const context = await ownedEstimate(ctx, args);
    const { estimate } = context;
    if (estimate.draftRevision !== args.expectedDraftRevision) throw new Error("Estimate draft changed");
    const replacement = await eligibleEstimateReplacement(ctx, estimate, context, args.replacementId);
    if (!replacement) throw new Error("Walkthrough is not an eligible replacement for this estimate");
    const draftRevision = estimate.draftRevision + 1;
    await ctx.db.patch(estimate._id, { walkthroughId: replacement.walkthrough._id, propertyId: replacement.propertyId, draftRevision });
    return draftRevision;
  },
});

async function targetProposal(
  ctx: MutationCtx,
  args: Infer<typeof authValidator> & { proposalId: Id<"proposals"> },
  estimate: Awaited<ReturnType<typeof ownedEstimate>>,
) {
  const { proposal } = await getOwnedProposal(ctx, args.sessionToken, args.userId, args.proposalId);
  requireDraft(proposal);
  if (proposal.clientRequestId !== estimate.estimate.clientRequestId ||
      (estimate.relationshipId && proposal.clientRelationshipId !== estimate.relationshipId) ||
      (estimate.estimate.walkthroughId && proposal.sourceWalkthroughId &&
        estimate.estimate.walkthroughId !== proposal.sourceWalkthroughId)) {
    throw new Error("Proposal must match the estimate context");
  }
  if (proposal.sourceWalkthroughId) {
    const context = await estimateContext(ctx, proposal.companyId, proposal.clientRequestId, proposal.sourceWalkthroughId);
    if (estimate.propertyId && context.propertyId !== estimate.propertyId) {
      throw new Error("Proposal walkthrough property must match the estimate");
    }
  }
  return proposal;
}

export function fingerprintAddOns(lines: readonly object[]) {
  return JSON.stringify(lines.map(line => Object.fromEntries(Object.entries(line).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))));
}

export const approve = internalMutation({
  args: approveArgs,
  returns: v.id("smartEstimateRevisions"),
  handler: async (ctx, args) => {
    const context = await ownedEstimate(ctx, args);
    const { estimate } = context;
    if (estimate.draftRevision !== args.expectedDraftRevision) throw new Error("Estimate draft changed");
    if (context.walkthrough?.status === "archived") throw new Error("Replace the archived estimate walkthrough before approving");
    if (estimate.propertyId !== context.propertyId) throw new Error("Estimate property changed. Save the draft again");
    const proposal = args.proposal && await targetProposal(ctx, { ...args, proposalId: args.proposal.proposalId }, context);
    if (proposal && proposal.updatedAt !== args.proposal?.expectedProposalRevision) throw new Error("Proposal draft changed");
    const lines = proposal?.addOnLineItems ?? [];
    const calculated = calculateEstimate(estimate.input, lines, estimate.override);
    return await ctx.db.insert("smartEstimateRevisions", {
      companyId: estimate.companyId, estimateId: estimate._id, draftRevision: estimate.draftRevision,
      walkthroughId: estimate.walkthroughId, propertyId: context.propertyId, clientRelationshipId: context.relationshipId,
      input: estimate.input, override: calculated.override, proposalId: proposal?._id, profileRevisionId: estimate.profileRevisionId,
      addOnSnapshot: lines, engineVersion: calculated.engineVersion,
      recommendedBaseCents: calculated.recommendedBaseCents, approvedBaseCents: calculated.approvedBaseCents,
      addOnOneTimeTotalCents: calculated.approved.addOnOneTimeTotalCents,
      addOnMonthlyTotalCents: calculated.approved.addOnMonthlyTotalCents,
      approvedByUserId: args.userId, approvedAt: Date.now(),
    });
  },
});

export const applyToProposal = internalMutation({
  args: applyArgs,
  returns: v.number(),
  handler: async (ctx, args) => {
    const context = await ownedEstimate(ctx, args);
    if (context.walkthrough?.status === "archived") throw new Error("Replace the archived estimate walkthrough before applying");
    const proposal = await targetProposal(ctx, args, context);
    const revision = await ctx.db.get(args.revisionId);
    if (!revision || revision.companyId !== proposal.companyId || revision.estimateId !== context.estimate._id ||
        (revision.proposalId && revision.proposalId !== proposal._id)) {
      throw new Error("Approved revision must match the estimate and proposal");
    }
    if (revision.propertyId !== context.propertyId || revision.walkthroughId !== context.estimate.walkthroughId ||
        (revision.clientRelationshipId && revision.clientRelationshipId !== context.relationshipId)) {
      throw new Error("Estimate context changed. Approve the estimate again");
    }
    const lines = proposal.addOnLineItems ?? [];
    if (fingerprintAddOns(lines) !== fingerprintAddOns(revision.addOnSnapshot)) {
      throw new Error("Proposal add-ons changed. Approve the estimate again");
    }
    const calculated = calculateEstimate(revision.input, lines, revision.override);
    if (calculated.engineVersion !== revision.engineVersion ||
        calculated.approvedBaseCents !== revision.approvedBaseCents ||
        calculated.recommendedBaseCents !== revision.recommendedBaseCents ||
        calculated.approved.addOnOneTimeTotalCents !== revision.addOnOneTimeTotalCents ||
        calculated.approved.addOnMonthlyTotalCents !== revision.addOnMonthlyTotalCents) {
      throw new Error("Approved estimate no longer matches its calculation");
    }
    validateEstimateHandoff(context.propertyType, calculated, lines);
    const base = estimateProposalBase(revision.input.cadence, revision.approvedBaseCents);
    const alreadyApplied = proposal.appliedEstimateRevisionId === revision._id &&
      proposal.oneTimePriceCents === base.oneTimePriceCents && proposal.monthlyPriceCents === base.monthlyPriceCents;
    if (!alreadyApplied && proposal.updatedAt !== args.expectedProposalRevision) throw new Error("Proposal draft changed");
    if (revision.draftRevision !== context.estimate.draftRevision) {
      throw new Error("Estimate approval is stale. Approve the current draft");
    }
    if (alreadyApplied) return proposal.updatedAt;
    const updatedAt = Math.max(Date.now(), proposal.updatedAt + 1);
    await ctx.db.patch(proposal._id, { ...base, appliedEstimateRevisionId: revision._id, updatedAt });
    return updatedAt;
  },
});

// Browser calls must pass the preview gate. Internal tests retain the original Sales-authorized path.
export const previewOpen = mutation({
  args: openArgs, returns: v.id("smartEstimates"),
  handler: async (ctx, args): Promise<Id<"smartEstimates">> => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    const existing = await ctx.db.query("smartEstimates")
      .withIndex("by_companyId_clientRequestId", q => q.eq("companyId", actor.companyId).eq("clientRequestId", args.clientRequestId)).unique();
    if (existing) throw new Error("Estimate draft changed. Reopen it before saving");
    return ctx.runMutation(internal.mutations.smartEstimates.openDraft, args);
  },
});
export const previewSave = mutation({
  args: saveArgs, returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    await requireSmartEstimatePreview(ctx, args, "sales");
    return ctx.runMutation(internal.mutations.smartEstimates.saveDraft, args);
  },
});
export const previewReplaceWalkthrough = mutation({
  args: replaceArgs, returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    await requireSmartEstimatePreview(ctx, args, "sales");
    return ctx.runMutation(internal.mutations.smartEstimates.replaceWalkthrough, args);
  },
});
export const previewApprove = mutation({
  args: approveArgs, returns: v.id("smartEstimateRevisions"),
  handler: async (ctx, args): Promise<Id<"smartEstimateRevisions">> => {
    await requireSmartEstimatePreview(ctx, args, "sales");
    return ctx.runMutation(internal.mutations.smartEstimates.approve, args);
  },
});
export const previewApply = mutation({
  args: applyArgs, returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    await requireSmartEstimatePreview(ctx, args, "sales");
    return ctx.runMutation(internal.mutations.smartEstimates.applyToProposal, args);
  },
});

const privateValues = { ...draftInputs, prospect: v.optional(estimateProspect) };
const privateAuth = { ...authArgs, estimateId: v.id("smartEstimates"), expectedDraftRevision: v.number(), operationKey: v.string() };
function operationReceipt(actorId: Id<"users">, key: string, action: string) {
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(key)) throw new ConvexError("quickEstimate.invalidSaveKey");
  return `${action}:${actorId}:${key}`;
}
function cleanProspect(prospect: Infer<typeof estimateProspect> | undefined) {
  if (!prospect) return undefined;
  for (const [key, value] of Object.entries(prospect)) {
    if (value && value.length > (key === "address" ? 500 : 200)) throw new Error("Estimate contact information is too long");
  }
  return { name: prospect.name?.trim() || undefined, email: prospect.email?.trim() || undefined,
    address: prospect.address?.trim() || undefined, leadType: prospect.leadType };
}
async function privateActor(ctx: MutationCtx, args: Infer<typeof authValidator>) {
  const actor = await requireSmartEstimatePreview(ctx, args, "sales");
  await requireSubscriptionOperation(ctx, actor.companyId, "operational_configuration");
  return actor;
}
async function privateOwned(ctx: MutationCtx, args: Infer<ReturnType<typeof privateArgsValidator>>) {
  const actor = await privateActor(ctx, args);
  const estimate = await ctx.db.get(args.estimateId);
  if (!estimate || estimate.companyId !== actor.companyId) throw new Error("Access denied");
  return { actor, estimate };
}
function privateArgsValidator() { return v.object(privateAuth); }
function result(estimate: Doc<"smartEstimates">, status: "saved" | "recovered" | "conflict") {
  return { id: estimate._id, draftRevision: estimate.draftRevision, clientRequestId: estimate.clientRequestId, status };
}

export const createPrivate = mutation({
  args: { ...authArgs, ...privateValues, operationKey: v.string() }, returns: draftResult,
  handler: async (ctx, args) => {
    const actor = await privateActor(ctx, args);
    await requireSubscriptionOperation(ctx, actor.companyId, "new_operational_work");
    const receipt = operationReceipt(actor._id, args.operationKey, "create");
    const previous = await ctx.db.query("smartEstimates").withIndex("by_companyId_creationReceipt", q =>
      q.eq("companyId", actor.companyId).eq("creationReceipt", receipt)).unique();
    if (previous) return result(previous, "recovered"); // Includes archived receipts; never recreates abandoned work.
    validateEstimateDraft(args.input, args.override); // Partial inputs are valid drafts, not approved calculations.
    await validateDraftProfile(ctx, actor.companyId, args.profileRevisionId);
    const id = await ctx.db.insert("smartEstimates", {
      companyId: actor.companyId, input: args.input, override: args.override, profileRevisionId: args.profileRevisionId,
      prospect: cleanProspect(args.prospect), draftRevision: 1, createdByUserId: actor._id,
      updatedByUserId: actor._id, updatedAt: Date.now(), creationReceipt: receipt,
    });
    return { id, draftRevision: 1, status: "saved" as const };
  },
});

export const savePrivate = mutation({
  args: { ...privateAuth, ...privateValues }, returns: draftResult,
  handler: async (ctx, args) => {
    const { actor, estimate } = await privateOwned(ctx, args);
    const receipt = operationReceipt(actor._id, args.operationKey, "save");
    if (estimate.lastOperationReceipt === receipt) return result(estimate, "recovered");
    if (estimate.draftRevision !== args.expectedDraftRevision) return result(estimate, "conflict");
    if (estimate.archivedAt !== undefined || estimate.clientRequestId) throw new Error("Open an active private estimate to edit");
    validateEstimateDraft(args.input, args.override);
    await validateDraftProfile(ctx, actor.companyId, args.profileRevisionId, estimate.profileRevisionId);
    const draftRevision = estimate.draftRevision + 1;
    await ctx.db.patch(estimate._id, { input: args.input, override: args.override, profileRevisionId: args.profileRevisionId,
      prospect: cleanProspect(args.prospect), draftRevision, lastOperationReceipt: receipt,
      updatedAt: Date.now(), updatedByUserId: actor._id });
    return { id: estimate._id, draftRevision, status: "saved" as const };
  },
});

async function setPrivateArchive(ctx: MutationCtx, args: Infer<ReturnType<typeof privateArgsValidator>>, archived: boolean) {
  const { actor, estimate } = await privateOwned(ctx, args);
  const receipt = operationReceipt(actor._id, args.operationKey, archived ? "archive" : "restore");
  if (estimate.lastOperationReceipt === receipt) return result(estimate, "recovered");
  if (estimate.draftRevision !== args.expectedDraftRevision) return result(estimate, "conflict");
  const draftRevision = estimate.draftRevision + 1;
  await ctx.db.patch(estimate._id, { archivedAt: archived ? Date.now() : undefined, draftRevision,
    lastOperationReceipt: receipt, updatedAt: Date.now(), updatedByUserId: actor._id });
  return { id: estimate._id, draftRevision, clientRequestId: estimate.clientRequestId, status: "saved" as const };
}
export const archivePrivate = mutation({ args: privateAuth, returns: draftResult, handler: (ctx, args) => setPrivateArchive(ctx, args, true) });
export const restorePrivate = mutation({ args: privateAuth, returns: draftResult, handler: (ctx, args) => setPrivateArchive(ctx, args, false) });

export const associatePrivate = mutation({
  args: { ...privateAuth, target: v.union(
    v.object({ kind: v.literal("existing"), requestId: v.id("clientRequests") }),
    v.object({ kind: v.literal("new"), ...quickRequestFields }),
  ) }, returns: draftResult,
  handler: async (ctx, args) => {
    const { actor, estimate } = await privateOwned(ctx, args);
    const receipt = operationReceipt(actor._id, args.operationKey, "associate");
    if (estimate.associationReceipt === receipt) return result(estimate, "recovered");
    if (estimate.draftRevision !== args.expectedDraftRevision) return result(estimate, "conflict");
    if (estimate.archivedAt !== undefined || estimate.clientRequestId) throw new Error("Estimate is archived or already linked");
    await requireSubscriptionOperation(ctx, actor.companyId, "new_operational_work");
    const requestId = args.target.kind === "existing" ? args.target.requestId : await insertEstimateRequest(ctx, actor, args.target);
    const request = await ctx.db.get(requestId);
    if (!request || request.companyId !== actor.companyId || request.status === "archived") throw new Error("Request unavailable");
    const occupied = await ctx.db.query("smartEstimates").withIndex("by_companyId_clientRequestId", q =>
      q.eq("companyId", actor.companyId).eq("clientRequestId", requestId)).unique();
    if (occupied) return { ...result(estimate, "conflict"), status: "occupied" as const, occupiedEstimateId: occupied._id, clientRequestId: requestId };
    const walkthrough = estimate.walkthroughId ? await ctx.db.get(estimate.walkthroughId) : null;
    if (walkthrough && (walkthrough.companyId !== actor.companyId || walkthrough.status === "archived" ||
      walkthrough.appointmentStatus === "cancelled" || (walkthrough.clientRequestId && walkthrough.clientRequestId !== requestId))) throw new Error("Walkthrough does not match request");
    // Validate as if linked, without creating a visit/client or rewriting operational facts.
    const context = await estimateContext(ctx, actor.companyId, requestId);
    if (walkthrough?.propertyId && context.propertyId && walkthrough.propertyId !== context.propertyId ||
      estimate.propertyId && context.propertyId && estimate.propertyId !== context.propertyId ||
      walkthrough?.clientRelationshipId && context.relationshipId && walkthrough.clientRelationshipId !== context.relationshipId) throw new Error("Estimate context does not match request");
    if (estimate.propertyId) {
      const property = await ctx.db.get(estimate.propertyId);
      if (!property || property.companyId !== actor.companyId || !property.active ||
        context.relationshipId && property.clientRelationshipId && property.clientRelationshipId !== context.relationshipId) throw new Error("Property does not match request");
    }
    if (walkthrough) await ctx.db.patch(walkthrough._id, { clientRequestId: requestId });
    const linked = await estimateContext(ctx, actor.companyId, requestId, estimate.walkthroughId);
    if (estimate.propertyId && linked.propertyId !== estimate.propertyId) throw new Error("Property must remain linked through the request or walkthrough");
    if (linked.property && !linked.property.active) throw new Error("Property unavailable");
    const draftRevision = estimate.draftRevision + 1;
    await ctx.db.patch(estimate._id, { clientRequestId: requestId, propertyId: linked.propertyId ?? estimate.propertyId,
      draftRevision, associationReceipt: receipt, updatedAt: Date.now(), updatedByUserId: actor._id });
    return { id: estimate._id, draftRevision, clientRequestId: requestId, status: "saved" as const };
  },
});

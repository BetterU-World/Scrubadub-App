import { validateRequestFactUse, retainedFactUse } from "../lib/guidedIntake";
import { commitPrivatePhotos } from "../lib/walkthroughMediaAccess";
import { planEstimateTransfer, stablePricingFingerprint, transferResolution, transferView } from "../lib/estimateProposalTransfer";
import { estimateAddOnSelection, validateEstimateSelections } from "../lib/estimateAddOns";
import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { query } from "../_generated/server";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { workReferencesValidator, workSelector, workEstimate, observation, workResult, workView, observationFrom, cleanObservations, meaningfulObservation } from "../lib/estimatingWorkspaceModel";
import { resolveEstimatePropertyFacts } from "../lib/estimatePropertyFacts";
import { walkthroughEstimate } from "../lib/workspaceGuards";
import { ConvexError, v, type Infer } from "convex/values";
import { internalMutation, mutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { propertyTypeFromRequestLeadType } from "../lib/commercialEligibility";
import { calculateEstimate, assertEstimateQuoteReady, calculateEstimateBase, estimateBaseValidator, estimateOverrideValidator, estimateProposalBase, validateEstimateDraft, validateEstimateHandoff } from "../lib/smartEstimatePricing";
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
  snapshotVersion: v.optional(v.literal(2)),
  proposal: v.optional(v.object({ proposalId: v.id("proposals"), expectedProposalRevision: v.number() })),
};
const applyArgs = { ...authArgs, expectedPreview: v.optional(v.string()), resolutions: v.optional(v.array(transferResolution)), estimateId: v.id("smartEstimates"), revisionId: v.id("smartEstimateRevisions"), proposalId: v.id("proposals"), expectedProposalRevision: v.number() };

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
  const occupied = await walkthroughEstimate(ctx, candidate.walkthrough);
  if (occupied && occupied._id !== estimate._id) return null;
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
    if (args.walkthroughId) {
      const walkthrough = await ctx.db.get(args.walkthroughId);
      if (walkthrough && await walkthroughEstimate(ctx, walkthrough)) throw Error("Walkthrough already has an estimate");
    }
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
    if (args.walkthroughId && !estimate.walkthroughId) {
      const walkthrough = await ctx.db.get(args.walkthroughId);
      const occupied = walkthrough && await walkthroughEstimate(ctx, walkthrough);
      if (occupied && occupied._id !== estimate._id) throw Error("Walkthrough already has an estimate");
    }
    const walkthrough = args.walkthroughId
      ? await estimateContext(ctx, estimate.companyId, estimate.clientRequestId, args.walkthroughId)
      : null;
    validateEstimateDraft(args.input, args.override);
    await validateDraftProfile(ctx, estimate.companyId, args.profileRevisionId, estimate.profileRevisionId);
    const draftRevision = estimate.draftRevision + 1;
    await ctx.db.patch(estimate._id, {
      customerFactUse: retainedFactUse(estimate.customerFactUse, estimate.input, args.input),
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
  requireDraft(proposal, true);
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
    if (args.snapshotVersion === 2 || estimate.addOnSelections !== undefined) {
      const selections = estimate.addOnSelections ?? [];
      const basis = estimate.serviceContext?.quoteBasis ?? estimate.input.cadence;
      const breakdown = assertEstimateQuoteReady(
        estimate.input,
        selections,
        basis,
        estimate.override,
      );
      const base = calculateEstimateBase(estimate.input, estimate.override);
      return ctx.db.insert("smartEstimateRevisions", {
        companyId: estimate.companyId,
        estimateId: estimate._id,
        draftRevision: estimate.draftRevision,
        walkthroughId: estimate.walkthroughId,
        propertyId: context.propertyId,
        clientRelationshipId: context.relationshipId,
        customerFactUse: estimate.customerFactUse,
        input: estimate.input,
        override: base.override,
        proposalId: proposal?._id,
        profileRevisionId: estimate.profileRevisionId,
        serviceContext: estimate.serviceContext,
        approvalVersion: 2,
        selectionSnapshot: selections,
        quoteBreakdown: breakdown,
        addOnSnapshot: selections.map((s) => s.line),
        engineVersion: estimate.input.strategy === "flat" ? 1 : 2,
        recommendedBaseCents: base.recommendedBaseCents,
        approvedBaseCents: base.approvedBaseCents,
        addOnOneTimeTotalCents: breakdown.extras.one_time.knownCents,
        addOnMonthlyTotalCents: breakdown.extras.monthly.knownCents,
        approvedByUserId: args.userId,
        approvedAt: Date.now(),
      });
    }
    const lines = proposal?.addOnLineItems ?? [];
    const calculated = calculateEstimate(estimate.input, lines, estimate.override);
    return await ctx.db.insert("smartEstimateRevisions", {
      companyId: estimate.companyId, estimateId: estimate._id, draftRevision: estimate.draftRevision,
      walkthroughId: estimate.walkthroughId, propertyId: context.propertyId, clientRelationshipId: context.relationshipId,
      customerFactUse: estimate.customerFactUse,
      input: estimate.input, override: calculated.override, proposalId: proposal?._id, profileRevisionId: estimate.profileRevisionId,
      serviceContext: estimate.serviceContext, addOnSnapshot: lines, engineVersion: calculated.engineVersion,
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
    if (revision.approvalVersion === 2) return applyOwnedSelections(ctx, args, context, proposal, revision);
    if (context.estimate.serviceContext?.quoteBasis === "per_service") throw Error("Recurring per-service proposal handoff requires explicit conversion");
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
    if (estimate.clientRelationshipId && estimate.clientRelationshipId !== context.relationshipId) throw Error("Use workspace association to preserve selected client");
    if (walkthrough?.propertyId && context.propertyId && walkthrough.propertyId !== context.propertyId ||
      estimate.propertyId && context.propertyId && estimate.propertyId !== context.propertyId ||
      walkthrough?.clientRelationshipId && context.relationshipId && walkthrough.clientRelationshipId !== context.relationshipId) throw new Error("Estimate context does not match request");
    if (estimate.propertyId) {
      const property = await ctx.db.get(estimate.propertyId);
      if (!property || property.companyId !== actor.companyId || !property.active ||
        context.relationshipId && property.clientRelationshipId && property.clientRelationshipId !== context.relationshipId) throw new Error("Property does not match request");
    }
    if (walkthrough) await ctx.db.patch(walkthrough._id, { clientRequestId: requestId, editRevision: (walkthrough.editRevision ?? 0) + 1 });
    const linked = await estimateContext(ctx, actor.companyId, requestId, estimate.walkthroughId);
    if (estimate.propertyId && linked.propertyId !== estimate.propertyId) throw new Error("Property must remain linked through the request or walkthrough");
    if (linked.property && !linked.property.active) throw new Error("Property unavailable");
    const draftRevision = estimate.draftRevision + 1;
    await ctx.db.patch(estimate._id, { clientRequestId: requestId, propertyId: linked.propertyId ?? estimate.propertyId,
      draftRevision, associationReceipt: receipt, updatedAt: Date.now(), updatedByUserId: actor._id });
    return { id: estimate._id, draftRevision, clientRequestId: requestId, status: "saved" as const };
  },
});

const selectorValidator = v.object(workSelector);
type Selector = Infer<typeof selectorValidator>;
async function workRows(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  selector: Selector,
) {
  let estimate = selector.estimateId
    ? await ctx.db.get(selector.estimateId)
    : null;
  let walkthrough = selector.walkthroughId
    ? await ctx.db.get(selector.walkthroughId)
    : null;
  if (
    (selector.estimateId && !estimate) ||
    (selector.walkthroughId && !walkthrough)
  )
    throw Error("Work unavailable");
  if (
    (estimate && estimate.companyId !== companyId) ||
    (walkthrough && walkthrough.companyId !== companyId)
  )
    throw Error("Access denied");
  const requestId =
    selector.requestId ??
    estimate?.clientRequestId ??
    walkthrough?.clientRequestId;
  const request = requestId ? await ctx.db.get(requestId) : null;
  if (requestId && (!request || request.companyId !== companyId))
    throw Error("Request unavailable");
  if (!estimate && walkthrough)
    estimate = await walkthroughEstimate(ctx, walkthrough);
  if (!estimate && request)
    estimate = await ctx.db
      .query("smartEstimates")
      .withIndex("by_companyId_clientRequestId", (q) =>
        q.eq("companyId", companyId).eq("clientRequestId", request._id),
      )
      .unique();
  if (estimate?.walkthroughId) {
    if (walkthrough && walkthrough._id !== estimate.walkthroughId)
      throw Error("Estimate has a different walkthrough");
    walkthrough = await ctx.db.get(estimate.walkthroughId);
    if (!walkthrough || walkthrough.companyId !== companyId)
      throw Error("Walkthrough unavailable");
  }
  if (
    (estimate?.clientRequestId && estimate.clientRequestId !== requestId) ||
    (walkthrough?.clientRequestId && walkthrough.clientRequestId !== requestId)
  )
    throw Error("Work has a different request");
  return { estimate, walkthrough, request };
}
function workOutcome(
  rows: Awaited<ReturnType<typeof workRows>>,
  status: "saved" | "recovered" | "conflict" | "occupied",
) {
  const walkthrough =
    status !== "saved" &&
    rows.estimate &&
    rows.estimate.walkthroughId !== rows.walkthrough?._id
      ? null
      : rows.walkthrough;
  return {
    estimateId: rows.estimate?._id,
    walkthroughId: walkthrough?._id,
    requestId: rows.request?._id,
    estimateRevision: rows.estimate?.draftRevision,
    walkthroughRevision: walkthrough
      ? (walkthrough.editRevision ?? 0)
      : undefined,
    status,
  };
}
async function workReferences(
  ctx: QueryCtx | MutationCtx,
  actor: {
    companyId: Id<"companies">;
    role: string;
    canManageClients?: boolean;
  },
  rows: Awaited<ReturnType<typeof workRows>>,
  selected?: Infer<typeof workReferencesValidator>,
  writing = false,
) {
  const propertyId = selected
    ? selected.propertyId
    : (rows.estimate?.propertyId ??
      rows.walkthrough?.propertyId ??
      rows.request?.propertyId);
  const relationshipId = selected
    ? selected.clientRelationshipId
    : (rows.estimate?.clientRelationshipId ??
      rows.walkthrough?.clientRelationshipId ??
      rows.request?.clientRelationshipId);
  const property = propertyId ? await ctx.db.get(propertyId) : null;
  const relationship = relationshipId ? await ctx.db.get(relationshipId) : null;
  if (
    relationshipId &&
    (!relationship ||
      relationship.companyId !== actor.companyId ||
      (writing && relationship.status !== "active"))
  )
    throw Error("Client unavailable");
  if (
    propertyId &&
    (!property ||
      property.companyId !== actor.companyId ||
      (writing && !property.active) ||
      (property.clientRelationshipId &&
        property.clientRelationshipId !== relationshipId))
  )
    throw Error("Property does not match client");
  if (
    writing &&
    selected?.propertyId &&
    selected.propertyId !== rows.estimate?.propertyId &&
    selected.propertyId !== rows.walkthrough?.propertyId &&
    selected.propertyId !== rows.request?.propertyId &&
    !(actor.role === "owner" || actor.canManageClients)
  )
    throw Error("Location permission required");
  for (const source of [
    selected && !rows.estimate?.clientRequestId && !rows.walkthrough
      ? null
      : rows.estimate,
    rows.walkthrough,
    rows.request,
  ]) {
    if (
      (source?.propertyId && propertyId !== source.propertyId) ||
      (source &&
        "clientRelationshipId" in source &&
        source.clientRelationshipId &&
        relationshipId !== source.clientRelationshipId)
    )
      throw Error("Selected context conflicts with saved work");
  }
  return { propertyId, clientRelationshipId: relationshipId, property };
}
export const getWork = query({
  args: { ...authArgs, ...workSelector },
  returns: workView,
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    const rows = await workRows(ctx, actor.companyId, args);
    const refs = await workReferences(ctx, actor, rows);
    const e = rows.estimate,
      w = rows.walkthrough;
    const { status: _status, ...identity } = workOutcome(rows, "saved");
    return {
      ...identity,
      attachmentRequired: !!e && !!w && e.walkthroughId !== w._id,
      reportedIntake: rows.request?.guidedIntake,
      reportedRequestId: rows.request?._id,
      requestedAddOns: rows.request?.requestedAddOnSnapshots?.map((item) => ({
        line: {
          lineItemId: "requested_" + item.sourceCompanyAddOnId,
          sourceType: "request_snapshot" as const,
          sourceClientRequestId: rows.request!._id,
          sourceCompanyAddOnId: item.sourceCompanyAddOnId,
          name: item.name,
          pricingMethod: item.pricingMethod,
          unitPriceCents: item.priceCents,
          unitLabel: item.pricingMethod === "per_unit" ? item.unitLabel : undefined,
          quantity:
            item.pricingMethod === "per_unit" ? (item.quantity ?? 1) : undefined,
          billingCadence: "one_time" as const,
        },
        chargeBasis: "one_time" as const,
      })),
      estimate: e
        ? {
            customerFactUse: e.customerFactUse,
            addOnSelections: e.addOnSelections,
            input: e.input,
            override: e.override,
            profileRevisionId: e.profileRevisionId,
            prospect: e.prospect,
            context: e.serviceContext ?? { quoteBasis: e.input.cadence },
            propertyId: refs.propertyId,
            clientRelationshipId: refs.clientRelationshipId,
          }
        : undefined,
      observations: w ? observationFrom(w) : undefined,
      archived: e?.archivedAt !== undefined || w?.status === "archived",
      propertyId: refs.propertyId,
      clientRelationshipId: refs.clientRelationshipId,
      facts: resolveEstimatePropertyFacts(refs.property, w),
      propertyBaseline: refs.property
        ? {
            address: refs.property.address,
            squareFootage: refs.property.squareFootage,
            baths: refs.property.baths,
          }
        : undefined,
    };
  },
});
const persistArgs = {
  ...authArgs,
  ...workSelector,
  operationKey: v.string(),
  expectedEstimateRevision: v.optional(v.number()),
  expectedWalkthroughRevision: v.optional(v.number()),
  estimate: v.optional(workEstimate),
  references: v.optional(workReferencesValidator),
  observations: v.optional(observation),
  attach: v.optional(v.boolean()),
};
const persistValidator = v.object(persistArgs);
async function persistWork(
  ctx: MutationCtx,
  args: Infer<typeof persistValidator>,
) {
  const actor = await privateActor(ctx, args);
  const receipt = operationReceipt(actor._id, args.operationKey, "workspace");
  let rows = await workRows(ctx, actor.companyId, args);
  // Creation receipts remain discoverable after later edits/archive; never recreate on retry.
  const createdEstimate = await ctx.db
    .query("smartEstimates")
    .withIndex("by_companyId_creationReceipt", (q) =>
      q.eq("companyId", actor.companyId).eq("creationReceipt", receipt),
    )
    .unique();
  const createdWalkthrough = await ctx.db
    .query("walkthroughs")
    .withIndex("by_companyId_creationReceipt", (q) =>
      q.eq("companyId", actor.companyId).eq("creationReceipt", receipt),
    )
    .unique();
  if (createdEstimate || createdWalkthrough)
    return workOutcome(
      await workRows(ctx, actor.companyId, {
        estimateId: createdEstimate?._id,
        walkthroughId: createdWalkthrough?._id,
      }),
      "recovered",
    );
  if (
    rows.estimate?.lastOperationReceipt === receipt ||
    rows.walkthrough?.lastOperationReceipt === receipt
  )
    return workOutcome(rows, "recovered");
  if (
    (rows.estimate &&
      args.expectedEstimateRevision !== rows.estimate.draftRevision) ||
    (rows.walkthrough &&
      args.expectedWalkthroughRevision !== (rows.walkthrough.editRevision ?? 0))
  )
    return workOutcome(rows, "conflict");
  if (
    rows.estimate?.archivedAt !== undefined ||
    rows.walkthrough?.status === "archived" ||
    rows.walkthrough?.appointmentStatus === "cancelled" ||
    rows.request?.status === "archived"
  )
    throw Error("Open active sales work");
  if (!args.estimate && !args.observations && !args.attach)
    throw Error("No work to save");
  // Supplying a request selector must never implicitly reparent private work.
  // A private walkthrough can join request-bound work through explicit attach;
  // a private estimate must use associateWork first so its identity is linked too.
  if (rows.request && ((rows.estimate && rows.estimate.clientRequestId !== rows.request._id) ||
    (rows.walkthrough && rows.walkthrough.clientRequestId !== rows.request._id && !args.attach)))
    throw Error("Associate saved work with the request explicitly before attachment");
  if (args.attach && (!rows.estimate || !rows.walkthrough))
    throw Error("Select saved estimate and walkthrough");
  if (
    rows.estimate &&
    rows.walkthrough &&
    rows.estimate.walkthroughId !== rows.walkthrough._id &&
    !args.attach
  )
    throw Error("Attach existing walkthrough explicitly");
  const refs = await workReferences(
    ctx,
    actor,
    rows,
    args.estimate ?? args.references,
    true,
  );
  if (args.estimate) {
    validateRequestFactUse(args.estimate.customerFactUse, rows.request, args.estimate.input);
    validateEstimateDraft(args.estimate.input, args.estimate.override);
    await validateDraftProfile(
      ctx,
      actor.companyId,
      args.estimate.profileRevisionId,
      rows.estimate?.profileRevisionId,
    );
    cleanProspect(args.estimate.prospect);
    if ((args.estimate.context.title?.length ?? 0) > 200)
      throw Error("Title is too long");
    if (
      (args.estimate.context.quoteBasis === "monthly") !==
      (args.estimate.input.cadence === "monthly")
    )
      throw Error("Quote basis must match calculation cadence");
  }
  const observations = args.observations
    ? cleanObservations(args.observations, rows.walkthrough)
    : undefined;
  if (observations) validateRequestFactUse(observations.customerFactUse, rows.request, { areaHundredths: observations.squareFootage === undefined ? undefined : Math.round(observations.squareFootage * 100), bedrooms: observations.bedrooms, bathHalves: observations.bathrooms === undefined ? undefined : Math.round(observations.bathrooms * 2) });
  if (observations && !rows.walkthrough && !meaningfulObservation(observations))
    throw Error("Capture meaningful walkthrough observations first");
  if ((!rows.estimate && args.estimate) || (!rows.walkthrough && observations))
    await requireSubscriptionOperation(
      ctx,
      actor.companyId,
      "new_operational_work",
    );
  if (args.attach && rows.walkthrough) {
    const occupied = await walkthroughEstimate(ctx, rows.walkthrough);
    if (occupied && occupied._id !== rows.estimate?._id)
      return {
        ...workOutcome(rows, "occupied"),
        occupiedEstimateId: occupied._id,
      };
  }
  const selections = args.estimate?.addOnSelections === undefined ? rows.estimate?.addOnSelections : await validateEstimateSelections(ctx, actor.companyId, args.estimate.addOnSelections, rows.estimate?.addOnSelections, rows.request);
  const now = Date.now();
  let walkthroughId = rows.walkthrough?._id;
  if (observations && !walkthroughId) {
    walkthroughId = await ctx.db.insert("walkthroughs", {
      companyId: actor.companyId,
      clientRequestId: rows.request?._id,
      propertyId: refs.propertyId,
      clientRelationshipId: refs.clientRelationshipId,
      status: "draft",
      appointmentStatus: "draft",
      startedAt: now,
      ...observations,
      walkthroughType:
        observations.walkthroughType ??
        args.estimate?.context.serviceType ??
        rows.estimate?.serviceContext?.serviceType ??
        "custom",
      photos: observations.photos?.map((p) => ({
        ...p,
        uploadedAt: p.uploadedAt ?? now,
      })),
      editRevision: 1,
      creationReceipt: receipt,
      lastOperationReceipt: receipt,
      createdAt: now,
      updatedAt: now,
    });
  } else if (walkthroughId && (observations || args.attach)) {
    await ctx.db.patch(walkthroughId, {
      ...(observations
        ? {
            ...observations,
            walkthroughType:
              observations.walkthroughType ?? rows.walkthrough!.walkthroughType,
            proposalReadyScopeText: observations.proposalReadyScopeText,
            photos: observations.photos?.map((p) => ({
              ...p,
              uploadedAt: p.uploadedAt ?? now,
            })),
          }
        : {}),
      ...(args.attach || args.references
        ? {
            clientRequestId: rows.request?._id,
            propertyId: refs.propertyId,
            clientRelationshipId: refs.clientRelationshipId,
          }
        : {}),
      editRevision: (rows.walkthrough!.editRevision ?? 0) + 1,
      lastOperationReceipt: receipt,
      updatedAt: now,
    });
  }
  if (walkthroughId && observations?.privatePhotos !== undefined) {
    await commitPrivatePhotos(ctx, actor, walkthroughId, observations.privatePhotos, rows.walkthrough?.privatePhotos);
  }
  let estimateId = rows.estimate?._id;
  const values = args.estimate;
  if (values && !estimateId) {
    estimateId = await ctx.db.insert("smartEstimates", {
      companyId: actor.companyId,
      clientRequestId: rows.request?._id,
      walkthroughId,
      propertyId: refs.propertyId,
      clientRelationshipId: refs.clientRelationshipId,
      addOnSelections: selections,
      customerFactUse: values.customerFactUse,
      input: values.input,
      override: values.override,
      profileRevisionId: values.profileRevisionId,
      prospect: cleanProspect(values.prospect),
      serviceContext: values.context,
      draftRevision: 1,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
      updatedAt: now,
      creationReceipt: receipt,
      lastOperationReceipt: receipt,
    });
  } else if (
    estimateId &&
    (values || walkthroughId !== rows.estimate!.walkthroughId || args.attach)
  ) {
    await ctx.db.patch(estimateId, {
      ...(values
        ? {
            addOnSelections: selections,
            customerFactUse: values.customerFactUse,
            input: values.input,
            override: values.override,
            profileRevisionId: values.profileRevisionId,
            prospect: cleanProspect(values.prospect),
            serviceContext: values.context,
          }
        : {}),
      walkthroughId,
      propertyId: refs.propertyId,
      clientRelationshipId: refs.clientRelationshipId,
      draftRevision: rows.estimate!.draftRevision + 1,
      lastOperationReceipt: receipt,
      updatedAt: now,
      updatedByUserId: actor._id,
    });
  } else if (estimateId && observations) {
    await ctx.db.patch(estimateId, {
      updatedAt: now,
      updatedByUserId: actor._id,
      lastOperationReceipt: receipt,
    });
  }
  rows = await workRows(ctx, actor.companyId, {
    estimateId,
    walkthroughId,
    requestId: rows.request?._id,
  });
  return workOutcome(rows, "saved");
}
export const saveWork = mutation({
  args: persistArgs,
  returns: workResult,
  handler: persistWork,
});

const workSummary = v.object({
  ...workSelector,
  title: v.string(),
  updatedAt: v.number(),
  archived: v.boolean(),
  context: v.optional(workEstimate.fields.context),
  input: v.optional(estimateBaseValidator),
  override: v.optional(estimateOverrideValidator),
  addOnSelections: v.optional(v.array(estimateAddOnSelection)),
  walkthroughStatus: v.optional(v.string()),
});
export const listWork = query({
  args: {
    ...authArgs,
    kind: v.union(v.literal("estimates"), v.literal("walkthroughs")),
    archived: v.boolean(),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(workSummary),
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    if (args.kind === "estimates") {
      const page = await ctx.db
        .query("smartEstimates")
        .withIndex("by_companyId_archivedAt_updatedAt", (q) =>
          args.archived
            ? q.eq("companyId", actor.companyId).gt("archivedAt", undefined)
            : q.eq("companyId", actor.companyId).eq("archivedAt", undefined),
        )
        .order("desc")
        .paginate(args.paginationOpts);
      return {
        ...page,
        page: await Promise.all(
          page.page.map(async (e) => {
            const request = e.clientRequestId
              ? await ctx.db.get(e.clientRequestId)
              : null;
            const walkthrough = e.walkthroughId
              ? await ctx.db.get(e.walkthroughId)
              : null;
            if (
              (request && request.companyId !== actor.companyId) ||
              (walkthrough && walkthrough.companyId !== actor.companyId)
            )
              throw Error("Access denied");
            return {
              estimateId: e._id,
              walkthroughId: e.walkthroughId,
              requestId: e.clientRequestId,
              title:
                e.serviceContext?.title ||
                e.prospect?.name ||
                request?.requesterName ||
                walkthrough?.title ||
                "",
              updatedAt: e.updatedAt ?? e._creationTime,
              archived: e.archivedAt !== undefined,
              context: e.serviceContext,
              input: e.input,
              override: e.override,
              addOnSelections: e.addOnSelections,
              walkthroughStatus: walkthrough?.status,
            };
          }),
        ),
      };
    }
    const page = await ctx.db
      .query("walkthroughs")
      .withIndex("by_companyId_updatedAt", (q) =>
        q.eq("companyId", actor.companyId),
      )
      .order("desc")
      .paginate(args.paginationOpts);
    const visible = [];
    for (const w of page.page)
      if (
        (w.status === "archived") === args.archived &&
        !(await walkthroughEstimate(ctx, w))
      )
        visible.push({
          estimateId: undefined,
          context: undefined,
          input: undefined,
          override: undefined,
          walkthroughStatus: w.status,
          walkthroughId: w._id,
          requestId: w.clientRequestId,
          title: w.title,
          updatedAt: w.updatedAt,
          archived: w.status === "archived",
        });
    return { ...page, page: visible };
  },
});
export const archiveWork = mutation({
  args: {
    ...authArgs,
    ...workSelector,
    expectedEstimateRevision: v.optional(v.number()),
    expectedWalkthroughRevision: v.optional(v.number()),
    operationKey: v.string(),
    archived: v.boolean(),
  },
  returns: workResult,
  handler: async (ctx, args) => {
    const actor = await privateActor(ctx, args),
      rows = await workRows(ctx, actor.companyId, args);
    if (!rows.estimate && !rows.walkthrough) throw Error("Work unavailable");
    if (
      rows.estimate &&
      rows.walkthrough &&
      rows.estimate.walkthroughId !== rows.walkthrough._id
    )
      throw Error("Attach existing walkthrough explicitly");
    const receipt = operationReceipt(
      actor._id,
      args.operationKey,
      args.archived ? "archiveWork" : "restoreWork",
    );
    if (
      rows.estimate?.lastOperationReceipt === receipt ||
      rows.walkthrough?.lastOperationReceipt === receipt
    )
      return workOutcome(rows, "recovered");
    if (
      (rows.estimate &&
        args.expectedEstimateRevision !== rows.estimate.draftRevision) ||
      (rows.walkthrough &&
        args.expectedWalkthroughRevision !==
          (rows.walkthrough.editRevision ?? 0))
    )
      return workOutcome(rows, "conflict");
    if (rows.estimate)
      await ctx.db.patch(rows.estimate._id, {
        archivedAt: args.archived ? Date.now() : undefined,
        draftRevision: rows.estimate.draftRevision + 1,
        lastOperationReceipt: receipt,
        updatedAt: Date.now(),
      });
    if (rows.walkthrough)
      await ctx.db.patch(rows.walkthrough._id, {
        status: args.archived
          ? "archived"
          : (rows.walkthrough.archivedFromStatus ?? "draft"),
        archivedFromStatus:
          args.archived && rows.walkthrough.status !== "archived"
            ? rows.walkthrough.status
            : rows.walkthrough.archivedFromStatus,
        editRevision: (rows.walkthrough.editRevision ?? 0) + 1,
        lastOperationReceipt: receipt,
        updatedAt: Date.now(),
      });
    return workOutcome(await workRows(ctx, actor.companyId, args), "saved");
  },
});
export const correctWorkProperty = mutation({
  args: {
    ...authArgs,
    ...workSelector,
    expected: v.object({
      address: v.string(),
      squareFootage: v.optional(v.number()),
      baths: v.optional(v.number()),
    }),
    values: v.object({
      address: v.string(),
      squareFootage: v.optional(v.number()),
      baths: v.optional(v.number()),
    }),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await privateActor(ctx, args);
    if (!hasOwnerOrManagerPermission(actor, "canManageClients"))
      throw Error("Property correction permission required");
    const rows = await workRows(ctx, actor.companyId, args),
      refs = await workReferences(ctx, actor, rows, undefined, true);
    if (!refs.property) throw Error("Property unavailable");
    for (const key of ["address", "squareFootage", "baths"] as const)
      if (refs.property[key] !== args.expected[key])
        throw Error("Property facts changed");
    if (
      !args.values.address.trim() ||
      args.values.address.length > 500 ||
      [args.values.squareFootage, args.values.baths].some(
        (n) => n !== undefined && (!Number.isFinite(n) || n < 0 || n > 1e9),
      )
    )
      throw Error("Invalid property facts");
    await ctx.db.patch(refs.property._id, {
      address: args.values.address,
      squareFootage: args.values.squareFootage,
      baths: args.values.baths,
    });
    return null;
  },
});
export const associateWork = mutation({
  args: {
    ...authArgs,
    ...workSelector,
    expectedEstimateRevision: v.optional(v.number()),
    expectedWalkthroughRevision: v.optional(v.number()),
    operationKey: v.string(),
    target: v.union(
      v.object({
        kind: v.literal("existing"),
        requestId: v.id("clientRequests"),
      }),
      v.object({ kind: v.literal("new"), ...quickRequestFields }),
    ),
  },
  returns: workResult,
  handler: async (ctx, args) => {
    const actor = await privateActor(ctx, args),
      rows = await workRows(ctx, actor.companyId, args);
    if (
      rows.estimate &&
      rows.walkthrough &&
      rows.estimate.walkthroughId !== rows.walkthrough._id
    )
      throw Error("Attach existing walkthrough explicitly");
    const receipt = operationReceipt(
      actor._id,
      args.operationKey,
      "associateWork",
    );
    if (
      rows.estimate?.associationReceipt === receipt ||
      rows.walkthrough?.associationReceipt === receipt
    )
      return workOutcome(rows, "recovered");
    if (
      (rows.estimate &&
        args.expectedEstimateRevision !== rows.estimate.draftRevision) ||
      (rows.walkthrough &&
        args.expectedWalkthroughRevision !==
          (rows.walkthrough.editRevision ?? 0))
    )
      return workOutcome(rows, "conflict");
    if (
      (!rows.estimate && !rows.walkthrough) ||
      rows.request ||
      rows.estimate?.archivedAt !== undefined ||
      rows.walkthrough?.status === "archived" ||
      rows.walkthrough?.appointmentStatus === "cancelled"
    )
      throw Error("Open active unassociated work");
    await requireSubscriptionOperation(
      ctx,
      actor.companyId,
      "new_operational_work",
    );
    const refs = await workReferences(ctx, actor, rows, undefined, true);
    if (
      args.target.kind === "new" &&
      refs.clientRelationshipId &&
      (args.target.customer.kind !== "existing" ||
        args.target.customer.relationshipId !== refs.clientRelationshipId)
    )
      throw Error("Reuse the selected client for this request");
    const requestId =
      args.target.kind === "existing"
        ? args.target.requestId
        : await insertEstimateRequest(ctx, actor, args.target);
    const request = await ctx.db.get(requestId);
    if (
      !request ||
      request.companyId !== actor.companyId ||
      request.status === "archived"
    )
      throw Error("Request unavailable");
    const occupied = await ctx.db
      .query("smartEstimates")
      .withIndex("by_companyId_clientRequestId", (q) =>
        q.eq("companyId", actor.companyId).eq("clientRequestId", requestId),
      )
      .unique();
    if (occupied && occupied._id !== rows.estimate?._id)
      return {
        ...workOutcome(rows, "occupied"),
        occupiedEstimateId: occupied._id,
      };
    // Explicit association may fill empty references, never overwrite target context.
    if (
      (request.propertyId &&
        refs.propertyId &&
        request.propertyId !== refs.propertyId) ||
      (request.clientRelationshipId &&
        refs.clientRelationshipId &&
        request.clientRelationshipId !== refs.clientRelationshipId)
    )
      throw Error("Request context conflicts with saved work");
    if (
      refs.propertyId &&
      !request.propertyId &&
      !hasOwnerOrManagerPermission(actor, "canManageClients")
    )
      throw Error("Location permission required");
    const propertyId = request.propertyId ?? refs.propertyId,
      clientRelationshipId =
        request.clientRelationshipId ?? refs.clientRelationshipId;
    const property = propertyId ? await ctx.db.get(propertyId) : null;
    if (
      property &&
      propertyTypeFromRequestLeadType(request.leadType) &&
      property.type !== propertyTypeFromRequestLeadType(request.leadType)
    )
      throw Error("Service location type conflicts with request");
    if (
      property &&
      (property.companyId !== actor.companyId ||
        !property.active ||
        (property.clientRelationshipId &&
          property.clientRelationshipId !== clientRelationshipId))
    )
      throw Error("Property does not match request");
    await ctx.db.patch(requestId, { propertyId, clientRelationshipId });
    if (rows.estimate)
      await ctx.db.patch(rows.estimate._id, {
        clientRequestId: requestId,
        propertyId,
        clientRelationshipId,
        draftRevision: rows.estimate.draftRevision + 1,
        associationReceipt: receipt,
        updatedAt: Date.now(),
        updatedByUserId: actor._id,
      });
    if (rows.walkthrough)
      await ctx.db.patch(rows.walkthrough._id, {
        clientRequestId: requestId,
        propertyId,
        clientRelationshipId,
        editRevision: (rows.walkthrough.editRevision ?? 0) + 1,
        associationReceipt: receipt,
        updatedAt: Date.now(),
      });
    return workOutcome(
      await workRows(ctx, actor.companyId, {
        estimateId: rows.estimate?._id,
        walkthroughId: rows.walkthrough?._id,
        requestId,
      }),
      "saved",
    );
  },
});

export function checkedOwnedTransfer(
  context: Awaited<ReturnType<typeof ownedEstimate>>,
  proposal: Doc<"proposals">,
  revision: Doc<"smartEstimateRevisions">,
  allowPrivateRecurring = false,
) {
  const e = context.estimate;
  if (
    revision.companyId !== e.companyId ||
    revision.estimateId !== e._id ||
    (revision.proposalId && revision.proposalId !== proposal._id)
  )
    throw Error("Approved revision must match the estimate and proposal");
  if (
    revision.draftRevision !== e.draftRevision ||
    revision.propertyId !== context.propertyId ||
    revision.walkthroughId !== e.walkthroughId ||
    (revision.clientRelationshipId &&
      revision.clientRelationshipId !== context.relationshipId)
  )
    throw Error("Estimate approval is stale. Approve the current draft");
  if (context.walkthrough?.status === "archived")
    throw Error("Replace the archived estimate walkthrough before applying");
  const basis = revision.serviceContext?.quoteBasis ?? revision.input.cadence;
  const selections = revision.selectionSnapshot;
  if (revision.approvalVersion !== 2 || !selections || !revision.quoteBreakdown)
    throw Error("Unsupported estimate approval");
  if (
    !allowPrivateRecurring && (basis === "per_service" ||
    selections.some((s) => s.chargeBasis === "per_service"))
  )
    throw Error(
      "Recurring per-service proposal handoff requires explicit conversion",
    );
  const quote = assertEstimateQuoteReady(
      revision.input,
      selections,
      basis,
      revision.override,
    ),
    base = calculateEstimateBase(revision.input, revision.override);
  if (
    stablePricingFingerprint(quote) !==
      stablePricingFingerprint(revision.quoteBreakdown) ||
    stablePricingFingerprint(selections.map((s) => s.line)) !==
      stablePricingFingerprint(revision.addOnSnapshot) ||
    base.approvedBaseCents !== revision.approvedBaseCents ||
    base.recommendedBaseCents !== revision.recommendedBaseCents ||
    revision.engineVersion !== (revision.input.strategy === "flat" ? 1 : 2)
  )
    throw Error("Approved estimate no longer matches its calculation");
  return {
    selections, quote,
    base: estimateProposalBase(
      revision.input.cadence,
      revision.approvedBaseCents,
    ),
  };
}
function makeOwnedPlan(
  context: Awaited<ReturnType<typeof ownedEstimate>>,
  proposal: Doc<"proposals">,
  revision: Doc<"smartEstimateRevisions">,
  resolutions: Infer<typeof transferResolution>[] = [],
) {
  const { selections, base } = checkedOwnedTransfer(
    context,
    proposal,
    revision,
  );
  const plan = planEstimateTransfer({
    estimateId: context.estimate._id,
    revisionId: revision._id,
    estimateRevision: context.estimate.draftRevision,
    proposalRevision: proposal.updatedAt,
    selections,
    lines: proposal.addOnLineItems ?? [],
    managed: proposal.estimateManagedLines ?? [],
    resolutions,
    beforeBase: {
      oneTimePriceCents: proposal.oneTimePriceCents,
      monthlyPriceCents: proposal.monthlyPriceCents,
    },
    afterBase: base,
  });
  if (!plan.view.conflicts)
    validateEstimateHandoff(
      context.propertyType,
      calculateEstimate(
        revision.input,
        plan.view.finalLines,
        revision.override,
      ),
      plan.view.finalLines,
    );
  return plan;
}
async function applyOwnedSelections(
  ctx: MutationCtx,
  args: Infer<typeof applyValidator>,
  context: Awaited<ReturnType<typeof ownedEstimate>>,
  proposal: Doc<"proposals">,
  revision: Doc<"smartEstimateRevisions">,
) {
  checkedOwnedTransfer(context, proposal, revision);
  const resultFingerprint = stablePricingFingerprint({
    base: {
      oneTimePriceCents: proposal.oneTimePriceCents,
      monthlyPriceCents: proposal.monthlyPriceCents,
    },
    lines: proposal.addOnLineItems ?? [],
    managed: proposal.estimateManagedLines ?? [],
  });
  if (
    proposal.appliedEstimateRevisionId === revision._id &&
    proposal.estimateTransfer?.revisionId === revision._id &&
    proposal.estimateTransfer.resultRevision === proposal.updatedAt &&
    proposal.estimateTransfer.resultFingerprint === resultFingerprint
  )
    return proposal.updatedAt;
  if (proposal.updatedAt !== args.expectedProposalRevision)
    throw Error("Proposal draft changed. Review changes again");
  const plan = makeOwnedPlan(context, proposal, revision, args.resolutions);
  if (plan.view.conflicts)
    throw Error("Resolve changed proposal extras before applying");
  if (
    !args.expectedPreview ||
    args.expectedPreview.length > 200000 ||
    args.expectedPreview !== plan.view.digest
  )
    throw Error("Review proposal changes before applying");
  const updatedAt = Math.max(Date.now(), proposal.updatedAt + 1);
  const fingerprint = stablePricingFingerprint({
    base: plan.view.afterBase,
    lines: plan.view.finalLines,
    managed: plan.mappings,
  });
  await ctx.db.patch(proposal._id, {
    ...plan.view.afterBase,
    addOnLineItems: plan.view.finalLines,
    estimateManagedLines: plan.mappings,
    appliedEstimateRevisionId: revision._id,
    estimateTransfer: {
      revisionId: revision._id,
      reviewedDigest: plan.view.digest,
      resultFingerprint: fingerprint,
      resultRevision: updatedAt,
    },
    updatedAt,
  });
  return updatedAt;
}
const applyValidator = v.object(applyArgs);
export const previewTransfer = mutation({
  args: applyArgs,
  returns: transferView,
  handler: async (ctx, args) => {
    await requireSmartEstimatePreview(ctx, args, "sales");
    const context = await ownedEstimate(ctx, args);
    const proposal = await targetProposal(ctx, args, context);
    if (proposal.updatedAt !== args.expectedProposalRevision)
      throw Error("Proposal draft changed. Review changes again");
    const revision = await ctx.db.get(args.revisionId);
    if (!revision) throw Error("Estimate approval unavailable");
    if (revision.approvalVersion === 2)
      return makeOwnedPlan(context, proposal, revision, args.resolutions).view;
    if (
      revision.companyId !== proposal.companyId ||
      revision.estimateId !== context.estimate._id ||
      (revision.proposalId && revision.proposalId !== proposal._id) ||
      revision.draftRevision !== context.estimate.draftRevision ||
      revision.propertyId !== context.propertyId ||
      revision.walkthroughId !== context.estimate.walkthroughId ||
      context.walkthrough?.status === "archived"
    )
      throw Error("Estimate approval is stale");
    const lines = proposal.addOnLineItems ?? [];
    if (fingerprintAddOns(lines) !== fingerprintAddOns(revision.addOnSnapshot))
      throw Error("Proposal add-ons changed. Approve the estimate again");
    const calculation = calculateEstimate(
      revision.input,
      lines,
      revision.override,
    );
    validateEstimateHandoff(context.propertyType, calculation, lines);
    return {
      digest: stablePricingFingerprint({
        revisionId: revision._id,
        proposalRevision: proposal.updatedAt,
        lines,
      }),
      estimateRevision: revision.draftRevision,
      proposalRevision: proposal.updatedAt,
      beforeBase: {
        oneTimePriceCents: proposal.oneTimePriceCents,
        monthlyPriceCents: proposal.monthlyPriceCents,
      },
      afterBase: estimateProposalBase(
        revision.input.cadence,
        revision.approvedBaseCents,
      ),
      changes: [],
      conflicts: 0,
      finalLines: lines,
    };
  },
});

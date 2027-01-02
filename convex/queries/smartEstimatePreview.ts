import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireSmartEstimatePreview, smartEstimatePermissions } from "../lib/smartEstimateAccess";
import { StaffAuthorizationDenied } from "../lib/sessionAuth";
import { estimateBaseValidator, estimateOverrideValidator } from "../lib/smartEstimatePricing";
import { proposalAddOnLineValidator } from "../lib/proposalAddOnLineItems";
import { eligibleEstimateReplacement, estimateContext, fingerprintAddOns } from "../mutations/smartEstimates";
import { resolveEstimatePropertyFacts } from "../lib/estimatePropertyFacts";
import { restrictedOperations } from "../lib/subscriptionOperations";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { draftDetail, draftSummary, summarizeDraft } from "../lib/estimateDraftModel";

const auth = { userId: v.id("users"), sessionToken: v.string() };
const noAccess = { sales: false, configuration: false };

export const quickAccess = query({
  args: auth, returns: v.boolean(),
  handler: async (ctx, args) => {
    try {
      const actor = await requireSmartEstimatePreview(ctx, args, "sales");
      return !await restrictedOperations(ctx, actor.companyId);
    } catch (error) {
      if (error instanceof StaffAuthorizationDenied) return false;
      throw error;
    }
  },
});

export const savedList = query({
  args: { ...auth, archived: v.boolean(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(draftSummary),
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    const rows = await ctx.db.query("smartEstimates").withIndex("by_companyId_archivedAt_updatedAt", q =>
      args.archived ? q.eq("companyId", actor.companyId).gt("archivedAt", undefined)
        : q.eq("companyId", actor.companyId).eq("archivedAt", undefined))
      .order("desc").paginate(args.paginationOpts);
    const summaries = await Promise.all(rows.page.map(async row => {
      const request = row.clientRequestId ? await ctx.db.get(row.clientRequestId) : null;
      if (request && request.companyId !== actor.companyId) throw new StaffAuthorizationDenied("Access denied");
      return { ...summarizeDraft(row), displayName: request?.requesterName ?? row.prospect?.name };
    }));
    return { ...rows, page: summaries };
  },
});
export const savedDraft = query({
  args: { ...auth, estimateId: v.id("smartEstimates") }, returns: v.union(v.null(), draftDetail),
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    const row = await ctx.db.get(args.estimateId);
    if (!row) return null;
    if (row.companyId !== actor.companyId) throw new StaffAuthorizationDenied("Access denied");
    // Resolve links without ever querying the undefined request index.
    const context = await estimateContext(ctx, actor.companyId, row.clientRequestId, row.walkthroughId);
    return { ...summarizeDraft(row), displayName: context.request?.requesterName ?? row.prospect?.name,
      input: row.input, override: row.override, profileRevisionId: row.profileRevisionId };
  },
});
export const associationRequests = query({
  args: { ...auth, paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(v.object({ id: v.id("clientRequests"), name: v.string(), archived: v.boolean() })),
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    const rows = await ctx.db.query("clientRequests").withIndex("by_companyId", q => q.eq("companyId", actor.companyId))
      .order("desc").paginate(args.paginationOpts);
    return { ...rows, page: rows.page.map(row => ({ id: row._id, name: row.requesterName, archived: row.status === "archived" })) };
  },
});

export const access = query({
  args: auth, returns: v.object({ sales: v.boolean(), configuration: v.boolean() }),
  handler: async (ctx, args) => {
    try {
      return smartEstimatePermissions(await requireSmartEstimatePreview(ctx, args, "either"));
    } catch (error) {
      if (error instanceof StaffAuthorizationDenied) return noAccess;
      throw error;
    }
  },
});

export const profiles = query({
  args: auth,
  returns: v.array(v.object({ profileId: v.id("smartPricingProfiles"), revisionId: v.id("smartPricingProfileRevisions"), name: v.string(), defaults: estimateBaseValidator })),
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "either");
    const records = await ctx.db.query("smartPricingProfiles").withIndex("by_companyId_archivedAt", q => q.eq("companyId", actor.companyId).eq("archivedAt", undefined)).take(100);
    const revisions = await Promise.all(records.map(record => record.currentRevisionId ? ctx.db.get(record.currentRevisionId) : null));
    return revisions.flatMap((revision, index) => revision?.companyId === actor.companyId && revision.profileId === records[index]._id
      ? [{ profileId: revision.profileId, revisionId: revision._id, name: revision.name, defaults: revision.defaults }]
      : []);
  },
});

const observation = { value: v.number(), source: v.union(v.literal("walkthrough"), v.literal("property"), v.literal("customer_reported")) };
const fact = v.optional(v.object({ ...observation, alternative: v.optional(v.object(observation)) }));

export const workspace = query({
  args: { ...auth, clientRequestId: v.id("clientRequests"), walkthroughId: v.optional(v.id("walkthroughs")) },
  returns: v.object({
    draft: v.union(v.null(), v.object({
      id: v.id("smartEstimates"), draftRevision: v.number(), input: estimateBaseValidator,
      override: v.optional(estimateOverrideValidator), profileRevisionId: v.optional(v.id("smartPricingProfileRevisions")),
      profileName: v.optional(v.string()), walkthroughId: v.optional(v.id("walkthroughs")),
    })),
    facts: v.object({ areaHundredths: fact, bedrooms: fact, bathHalves: fact }),
    address: v.optional(v.string()),
    addressSource: v.optional(v.union(v.literal("property"), v.literal("walkthrough"), v.literal("request"))),
    walkthroughLabor: v.optional(v.object({ visitHours: v.number(), cleaners: v.number() })),
    walkthroughId: v.optional(v.id("walkthroughs")),
    walkthroughArchived: v.boolean(),
    replacement: v.union(v.null(), v.object({ id: v.id("walkthroughs"), title: v.string() })),
    propertyChanged: v.boolean(),
    propertyType: v.union(v.null(), v.string()),
    approval: v.union(v.null(), v.object({ id: v.id("smartEstimateRevisions"), stale: v.boolean() })),
    proposal: v.union(v.null(), v.object({
      id: v.id("proposals"), updatedAt: v.number(), editable: v.boolean(), lines: v.array(proposalAddOnLineValidator),
      oneTimePriceCents: v.optional(v.number()), monthlyPriceCents: v.optional(v.number()),
    })),
  }),
  handler: async (ctx, args) => {
    const actor = await requireSmartEstimatePreview(ctx, args, "sales");
    const [draft, proposal] = await Promise.all([
      ctx.db.query("smartEstimates").withIndex("by_companyId_clientRequestId", q => q.eq("companyId", actor.companyId).eq("clientRequestId", args.clientRequestId)).unique(),
      ctx.db.query("proposals").withIndex("by_clientRequestId", q => q.eq("clientRequestId", args.clientRequestId)).first(),
    ]);
    if (proposal && proposal.companyId !== actor.companyId) throw new StaffAuthorizationDenied("Access denied");
    const walkthroughId = draft?.walkthroughId ?? args.walkthroughId ?? proposal?.sourceWalkthroughId;
    const linked = await estimateContext(ctx, actor.companyId, args.clientRequestId, walkthroughId);
    const candidateId = args.walkthroughId ?? proposal?.sourceWalkthroughId;
    const replacement = draft && candidateId ? await eligibleEstimateReplacement(ctx, draft, linked, candidateId) : null;
    const { property, walkthrough, request } = replacement ?? linked;
    const [approval, profile] = await Promise.all([
      draft ? ctx.db.query("smartEstimateRevisions").withIndex("by_estimateId", q => q.eq("estimateId", draft._id)).order("desc").first() : null,
      draft?.profileRevisionId ? ctx.db.get(draft.profileRevisionId) : null,
    ]);
    const lines = proposal?.addOnLineItems ?? [];
    const propertyAddress = property?.address?.trim();
    const walkthroughAddress = walkthrough?.address?.trim();
    const address = propertyAddress || walkthroughAddress || request?.propertySnapshot.address?.trim();
    const addressSource = propertyAddress ? "property" as const : walkthroughAddress ? "walkthrough" as const : address ? "request" as const : undefined;
    const visitHours = walkthrough?.estimatedHours;
    const cleaners = walkthrough?.recommendedCleanerCount;
    const walkthroughLabor = visitHours !== undefined && Number.isFinite(visitHours) && visitHours >= 0 &&
      cleaners !== undefined && Number.isInteger(cleaners) && cleaners > 0 &&
      visitHours * cleaners * 60 <= 1e9 ? { visitHours, cleaners } : undefined;
    return {
      draft: draft ? { id: draft._id, draftRevision: draft.draftRevision, input: draft.input, override: draft.override,
        profileRevisionId: draft.profileRevisionId, profileName: profile?.companyId === actor.companyId ? profile.name : undefined, walkthroughId: draft.walkthroughId } : null,
      facts: resolveEstimatePropertyFacts(property, walkthrough),
      address,
      addressSource,
      walkthroughLabor,
      walkthroughId,
      walkthroughArchived: linked.walkthrough?.status === "archived",
      replacement: replacement ? { id: replacement.walkthrough._id, title: replacement.walkthrough.title } : null,
      propertyChanged: draft !== null && draft.propertyId !== linked.propertyId,
      propertyType: linked.propertyType,
      approval: approval && approval.companyId === actor.companyId ? { id: approval._id, stale:
        linked.walkthrough?.status === "archived" || approval.draftRevision !== draft?.draftRevision || approval.propertyId !== linked.propertyId ||
        (approval.clientRelationshipId !== undefined && approval.clientRelationshipId !== linked.relationshipId) ||
        (approval.proposalId !== undefined && approval.proposalId !== proposal?._id) ||
        (approval.approvalVersion !== 2 && fingerprintAddOns(approval.addOnSnapshot) !== fingerprintAddOns(lines)) } : null,
      proposal: proposal ? { id: proposal._id, updatedAt: proposal.updatedAt,
        oneTimePriceCents: proposal.oneTimePriceCents, monthlyPriceCents: proposal.monthlyPriceCents,
        editable: proposal.status === "draft" && !proposal.pendingDeliveryAttemptId, lines } : null,
    };
  },
});

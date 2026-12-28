import { v, ConvexError, type Infer } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { requireActiveSubscription } from "./lib/subscriptionGating";
import { logAudit } from "./lib/helpers";
import { hasOwnerOrManagerPermission } from "./lib/auth";
import { workspaceValues, workspaceResult, workspaceAssociation } from "./lib/proposalWorkspaceModel";
import { validateProposalAddOnLines, calculateProposalTotals } from "./lib/proposalAddOnLineItems";
import { safeProposalPayload } from "./proposalDeliveryInternal";
import { proposalIssueContent, proposalIssueContentValidator } from "./lib/proposalIssueContent";
import { smartEstimatesAuthoringEnabled } from "./lib/smartEstimatesRelease";
import { createRelationshipForActor, relationshipFields } from "./lib/clientRelationships";

const auth = { userId: v.id("users"), sessionToken: v.string() };
const operation = { ...auth, operationKey: v.string(), proposalId: v.optional(v.id("proposals")), expectedRevision: v.optional(v.number()) };
const status = v.union(v.literal("draft"), v.literal("sent"), v.literal("accepted"), v.literal("declined"));
function fail(code: string): never { throw new ConvexError(`proposalWorkspace.errors.${code}`); }
async function actor(ctx: MutationCtx | QueryCtx, args: Infer<typeof authValidator>, write = false) {
  const user = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
  if (write) await requireSubscriptionOperation(ctx, user.companyId, "new_operational_work");
  return user;
}
const authValidator = v.object(auth);
function clean(value: string | undefined, max: number) {
  if (value !== undefined && value.length > max) fail("invalidContent");
  return value?.trim() || undefined;
}
function values(input: Infer<typeof workspaceValues>) {
  const result = { ...input, title: clean(input.title, 200) ?? "", clientName: clean(input.clientName, 200),
    businessName: clean(input.businessName, 200), preliminaryEmail: clean(input.preliminaryEmail, 200),
    preliminaryPhone: clean(input.preliminaryPhone, 50), propertyAddress: clean(input.propertyAddress, 500),
    serviceFrequencyNotes: clean(input.serviceFrequencyNotes, 1000), scopeOfWork: clean(input.scopeOfWork, 4000),
    notes: clean(input.notes, 4000), addOnLineItems: validateProposalAddOnLines(input.addOnLineItems) };
  // Validate numeric bounds without requiring price completeness or finalized starting-at lines.
  calculateProposalTotals(result);
  if (input.presentation) {
    const validThrough = clean(input.presentation.validThrough, 10);
    if (validThrough && (!/^\d{4}-\d{2}-\d{2}$/.test(validThrough) ||
      !Number.isFinite(Date.parse(`${validThrough}T00:00:00Z`)) || new Date(`${validThrough}T00:00:00Z`).toISOString().slice(0, 10) !== validThrough)) fail("invalidContent");
    result.presentation = { ...input.presentation, terms: clean(input.presentation.terms, 4000), exclusions: clean(input.presentation.exclusions, 2000), validThrough };
  }
  return result;
}
const operationValidator = v.object(operation);
async function begin(ctx: MutationCtx, args: Infer<typeof operationValidator>) {
  const user = await actor(ctx, args, true);
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(args.operationKey)) fail("invalidOperation");
  const receipt = await ctx.db.query("proposalWorkspaceOperations")
    .withIndex("by_companyId_actorId_operationKey", q => q.eq("companyId", user.companyId).eq("actorId", user._id).eq("operationKey", args.operationKey)).unique();
  if (receipt) {
    if (args.proposalId && args.proposalId !== receipt.proposalId) fail("invalidOperation");
    return { user, recovered: { proposalId: receipt.proposalId, revision: receipt.resultRevision, status: "recovered" as const } };
  }
  const proposal = args.proposalId ? await ctx.db.get(args.proposalId) : null;
  if (args.proposalId && (!proposal || proposal.companyId !== user.companyId)) fail("unavailable");
  if (proposal && (proposal.sourceKind !== "independent" || proposal.status !== "draft" || proposal.pendingDeliveryAttemptId || proposal.currentIssueId)) fail("readOnly");
  if (proposal && args.expectedRevision !== proposal.updatedAt) return { user, proposal,
    recovered: { proposalId: proposal._id, revision: proposal.updatedAt, status: "conflict" as const } };
  if (!proposal && args.expectedRevision !== undefined) fail("invalidOperation");
  return { user, proposal };
}
async function record(ctx: MutationCtx, user: Awaited<ReturnType<typeof actor>>, operationKey: string, proposalId: Doc<"proposals">["_id"], revision: number) {
  await ctx.db.insert("proposalWorkspaceOperations", { companyId: user.companyId, actorId: user._id, operationKey, proposalId, resultRevision: revision });
  return { proposalId, revision, status: "saved" as const };
}
const nextRevision = (proposal: Doc<"proposals">) => Math.max(Date.now(), proposal.updatedAt + 1);

export const save = mutation({
  args: { ...operation, values: workspaceValues }, returns: workspaceResult,
  handler: async (ctx, args) => {
    const state = await begin(ctx, args);
    if (state.recovered) return state.recovered;
    if (state.proposal?.archivedAt !== undefined) fail("readOnly");
    const content = values(args.values);
    if (state.proposal?.propertyId) {
      const property = await ctx.db.get(state.proposal.propertyId);
      if (!property || property.companyId !== state.user.companyId ||
        (content.serviceType === "commercial" && !["commercial", "office"].includes(property.type)) ||
        (content.serviceType === "residential" && property.type !== "residential") ||
        (content.serviceType === "str" && property.type !== "vacation_rental")) fail("associationConflict");
    }
    const branded = await smartEstimatesAuthoringEnabled(ctx, state.user.companyId, "brandedProposal");
    if (content.presentation && !branded && JSON.stringify(content.presentation) !== JSON.stringify(state.proposal?.presentation)) fail("brandingUnavailable");
    // This workspace never imports estimates in 03A. Reject forged provenance and catalog IDs.
    for (const line of content.addOnLineItems) {
      if (line.sourceType === "request_snapshot") fail("invalidContent");
      const previous = state.proposal?.addOnLineItems?.find(item => item.lineItemId === line.lineItemId);
      if (line.sourceType === "catalog" && (!previous || previous.sourceCompanyAddOnId !== line.sourceCompanyAddOnId)) {
        const catalog = line.sourceCompanyAddOnId ? await ctx.db.get("companyAddOns", line.sourceCompanyAddOnId) : null;
        if (!catalog || catalog.companyId !== state.user.companyId || !catalog.isActive || catalog.archivedAt !== undefined) fail("invalidContent");
      }
    }
    const now = state.proposal ? nextRevision(state.proposal) : Date.now();
    const id = state.proposal?._id ?? await ctx.db.insert("proposals", {
      ...content, companyId: state.user.companyId, createdByUserId: state.user._id,
      sourceKind: "independent", status: "draft", createdAt: now, updatedAt: now,
    });
    if (state.proposal) await ctx.db.patch(id, { ...content, updatedAt: now });
    return record(ctx, state.user, args.operationKey, id, now);
  },
});

export const archive = mutation({
  args: { ...operation, archived: v.boolean() }, returns: workspaceResult,
  handler: async (ctx, args) => {
    const state = await begin(ctx, args); if (state.recovered) return state.recovered;
    if (!state.proposal) fail("unavailable");
    const revision = nextRevision(state.proposal);
    await ctx.db.patch(state.proposal._id, { archivedAt: args.archived ? revision : undefined,
      restoredAt: args.archived ? state.proposal.restoredAt : revision, updatedAt: revision });
    return record(ctx, state.user, args.operationKey, state.proposal._id, revision);
  },
});

const newProperty = v.object({ name: v.string(), address: v.string(), type: v.union(v.literal("residential"), v.literal("commercial"), v.literal("vacation_rental"), v.literal("office")) });
export const associate = mutation({
  args: { ...operation, association: workspaceAssociation, acknowledgeDifferences: v.boolean(),
    newCustomer: v.optional(v.object(relationshipFields)), newProperty: v.optional(newProperty) },
  returns: workspaceResult,
  handler: async (ctx, args) => {
    const state = await begin(ctx, args); if (state.recovered) return state.recovered;
    const proposal = state.proposal;
    if (!proposal || proposal.archivedAt !== undefined) fail("readOnly");
    if ((args.newCustomer || args.newProperty) && !hasOwnerOrManagerPermission(state.user, "canManageClients")) fail("clientPermission");
    if ((args.newCustomer && args.association.clientRelationshipId) || (args.newProperty && args.association.propertyId)) fail("associationConflict");
    const request = args.association.clientRequestId ? await ctx.db.get(args.association.clientRequestId) : null;
    if (args.association.clientRequestId && (!request || request.companyId !== state.user.companyId || request.status === "archived")) fail("associationConflict");
    if (request) {
      const occupied = await ctx.db.query("proposals").withIndex("by_clientRequestId", q => q.eq("clientRequestId", request._id)).take(2);
      const other = occupied.find(item => item._id !== proposal._id);
      if (other) return { proposalId: proposal._id, revision: proposal.updatedAt, status: "occupied" as const, occupiedProposalId: other._id };
    }
    let relationshipId = args.association.clientRelationshipId ?? request?.clientRelationshipId;
    let propertyId = args.association.propertyId ?? request?.propertyId;
    if ((request?.clientRelationshipId && relationshipId !== request.clientRelationshipId) || (request?.propertyId && propertyId !== request.propertyId)) fail("associationConflict");
    let relationship = relationshipId ? await ctx.db.get(relationshipId) : null;
    if (relationshipId && (!relationship || relationship.companyId !== state.user.companyId || relationship.status !== "active")) fail("associationConflict");
    const property = propertyId ? await ctx.db.get(propertyId) : null;
    if (propertyId && (!property || property.companyId !== state.user.companyId || !property.active)) fail("associationConflict");
    if (property?.clientRelationshipId) {
      if (relationshipId && relationshipId !== property.clientRelationshipId) fail("associationConflict");
      relationshipId = property.clientRelationshipId; relationship = await ctx.db.get(relationshipId);
      if (!relationship || relationship.companyId !== state.user.companyId || relationship.status !== "active") fail("associationConflict");
    }
    if (args.newCustomer && (args.newCustomer.status !== "active" || relationshipId || request?.clientRelationshipId)) fail("associationConflict");
    if (args.newProperty && request?.propertyId) fail("associationConflict");
    const propertyType = property?.type ?? args.newProperty?.type;
    if (propertyType && ((proposal.serviceType === "commercial" && !["commercial", "office"].includes(propertyType)) ||
      (proposal.serviceType === "residential" && propertyType !== "residential") || (proposal.serviceType === "str" && propertyType !== "vacation_rental"))) fail("associationConflict");
    const differs = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() !== b.trim().toLowerCase();
    if (!args.acknowledgeDifferences && (
      (proposal.clientRelationshipId && relationshipId !== proposal.clientRelationshipId) ||
      (proposal.propertyId && propertyId !== proposal.propertyId) ||
      (proposal.clientRequestId && request?._id !== proposal.clientRequestId) ||
      differs(proposal.clientName, relationship?.displayName ?? args.newCustomer?.displayName) ||
      differs(proposal.preliminaryEmail, relationship?.email ?? args.newCustomer?.email) ||
      differs(proposal.preliminaryPhone, relationship?.phone ?? args.newCustomer?.phone) ||
      differs(proposal.propertyAddress, property?.address ?? args.newProperty?.address))) fail("reviewDifferences");
    // All validation precedes creation; mutations roll back atomically on any subsequent error.
    if (args.newCustomer) {
      if (!clean(args.newCustomer.displayName, 200)) fail("invalidContent");
      relationshipId = await createRelationshipForActor(ctx, state.user, args.newCustomer);
    }
    if (args.newProperty) {
      await requireActiveSubscription(ctx, state.user.companyId);
      if (!clean(args.newProperty.name, 200) || !clean(args.newProperty.address, 500)) fail("invalidContent");
      propertyId = await ctx.db.insert("properties", { ...args.newProperty, name: args.newProperty.name.trim(), address: args.newProperty.address.trim(), companyId: state.user.companyId,
        clientRelationshipId: relationshipId, amenities: [], active: true, managementStatus: "managed" });
      await logAudit(ctx, { companyId: state.user.companyId, userId: state.user._id, action: "create_property", entityType: "property", entityId: propertyId });
    }
    const revision = nextRevision(proposal);
    await ctx.db.patch(proposal._id, { clientRelationshipId: relationshipId, propertyId, clientRequestId: request?._id, updatedAt: revision });
    return record(ctx, state.user, args.operationKey, proposal._id, revision);
  },
});

export const access = query({ args: auth, returns: v.object({ canManageClients: v.boolean(), branded: v.boolean() }),
  handler: async (ctx, args) => { const user = await actor(ctx, args); return { canManageClients: hasOwnerOrManagerPermission(user, "canManageClients"), branded: await smartEstimatesAuthoringEnabled(ctx, user.companyId, "brandedProposal") }; },
});
export const preview = query({
  args: { ...auth, values: workspaceValues }, returns: proposalIssueContentValidator,
  handler: async (ctx, args) => {
    const user = await actor(ctx, args);
    return proposalIssueContent(await safeProposalPayload(ctx, { ...values(args.values), companyId: user.companyId, status: "draft" }));
  },
});
const detail = v.object({ proposalId: v.id("proposals"), revision: v.number(), status, archived: v.boolean(), independent: v.boolean(),
  values: workspaceValues, association: workspaceAssociation, preview: proposalIssueContentValidator,
  customerLabel: v.optional(v.string()), propertyLabel: v.optional(v.string()) });
export const get = query({
  args: { ...auth, proposalId: v.id("proposals") }, returns: v.union(detail, v.null()),
  handler: async (ctx, args) => {
    const user = await actor(ctx, args); const row = await ctx.db.get(args.proposalId);
    if (!row || row.companyId !== user.companyId) return null;
    const content = Object.fromEntries(Object.keys(workspaceValues.fields).map(key => [key, (row as any)[key]])) as Infer<typeof workspaceValues>;
    content.addOnLineItems ??= [];
    const issueId = ["accepted", "declined"].includes(row.status) ? row.responseIssueId ?? row.currentIssueId : row.currentIssueId;
    const issue = issueId ? await ctx.db.get(issueId) : null;
    if (issueId && (!issue || issue.companyId !== row.companyId || issue.proposalId !== row._id || issue.withdrawnAt || !issue.issuedAt)) return null;
    const customer = row.clientRelationshipId ? await ctx.db.get(row.clientRelationshipId) : null;
    const property = row.propertyId ? await ctx.db.get(row.propertyId) : null;
    return { proposalId: row._id, revision: row.updatedAt, status: row.status, archived: row.archivedAt !== undefined,
      independent: row.sourceKind === "independent", values: content,
      association: { clientRelationshipId: row.clientRelationshipId, propertyId: row.propertyId, clientRequestId: row.clientRequestId },
      customerLabel: customer?.companyId === row.companyId ? customer.displayName : undefined,
      propertyLabel: property?.companyId === row.companyId ? property.address : undefined,
      preview: issue?.content ?? proposalIssueContent(await safeProposalPayload(ctx, row)) };
  },
});
const summary = v.object({ proposalId: v.id("proposals"), title: v.string(), clientName: v.optional(v.string()), associated: v.boolean(),
  status, archived: v.boolean(), updatedAt: v.number(), monthly: v.optional(v.number()), oneTime: v.optional(v.number()), incomplete: v.boolean() });
export const list = query({
  args: { ...auth, status, archived: v.boolean(), search: v.string(), paginationOpts: paginationOptsValidator }, returns: paginationResultValidator(summary),
  handler: async (ctx, args) => {
    const user = await actor(ctx, args); if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 25 || args.search.length > 100) fail("invalidContent");
    // Archived drafts use a non-undefined range; active/historical rows need no backfill.
    const base = args.search.trim() ? ctx.db.query("proposals").withSearchIndex("search_title", q => {
      const search = q.search("title", args.search.trim()).eq("companyId", user.companyId).eq("status", args.status);
      return args.archived ? search : search.eq("archivedAt", undefined);
    }) : ctx.db.query("proposals").withIndex("by_companyId_status_archivedAt_updatedAt", q => {
      const scoped = q.eq("companyId", user.companyId).eq("status", args.status);
      return args.archived ? scoped.gt("archivedAt", undefined) : scoped.eq("archivedAt", undefined);
    }).order("desc");
    const page = await base.paginate(args.paginationOpts);
    return { ...page, page: await Promise.all(page.page.filter(row => !args.archived || row.archivedAt !== undefined).map(async row => {
      const customer = row.clientRelationshipId ? await ctx.db.get(row.clientRelationshipId) : null;
      const customerName = customer?.companyId === user.companyId ? customer.displayName : undefined;
      const totals = calculateProposalTotals(row);
      return { proposalId: row._id, title: row.title, clientName: row.clientName || customerName, associated: !!customerName,
        status: row.status, archived: row.archivedAt !== undefined, updatedAt: row.updatedAt,
        monthly: totals.hasMonthlyPricing ? totals.monthlyTotalCents : undefined,
        oneTime: totals.hasOneTimePricing ? totals.oneTimeTotalCents : undefined,
        incomplete: totals.hasUnfinalizedStartingAt || (!totals.hasMonthlyPricing && !totals.hasOneTimePricing) };
    })) };
  },
});

const option = v.object({ id: v.union(v.id("clientRelationships"), v.id("properties"), v.id("clientRequests")), label: v.string(), relationshipId: v.optional(v.id("clientRelationships")), propertyId: v.optional(v.id("properties")) });
export const options = query({
  args: { ...auth, kind: v.union(v.literal("customers"), v.literal("properties"), v.literal("requests")), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(option),
  handler: async (ctx, args) => {
    const user = await actor(ctx, args); if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 25) fail("invalidContent");
    if (args.kind === "customers") {
      const page = await ctx.db.query("clientRelationships").withIndex("by_companyId", q => q.eq("companyId", user.companyId)).paginate(args.paginationOpts);
      return { ...page, page: page.page.filter(row => row.status === "active").map(row => ({ id: row._id, label: [row.displayName, row.email, row.phone].filter(Boolean).join(" · ") })) };
    }
    if (args.kind === "properties") {
      const page = await ctx.db.query("properties").withIndex("by_companyId", q => q.eq("companyId", user.companyId)).paginate(args.paginationOpts);
      return { ...page, page: page.page.filter(row => row.active).map(row => ({ id: row._id, label: `${row.name} · ${row.address}`, relationshipId: row.clientRelationshipId })) };
    }
    const page = await ctx.db.query("clientRequests").withIndex("by_companyId", q => q.eq("companyId", user.companyId)).paginate(args.paginationOpts);
    return { ...page, page: page.page.filter(row => row.status !== "archived").map(row => ({ id: row._id, label: `${row.requesterName} · ${row.requestedService ?? row.propertySnapshot?.address ?? ""}`, relationshipId: row.clientRelationshipId, propertyId: row.propertyId })) };
  },
});

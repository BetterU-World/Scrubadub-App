import { recurringActivationPlan, activateRecurring } from "./lib/recurringActivationAdmission";
import { assertRecurringAdmission } from "./lib/recurringAdmission";
import { v, ConvexError, type Infer } from "convex/values";
import { query, mutation, type QueryCtx, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { activationIntent, activationJobType, activationPlan, activationResult } from "./lib/proposalActivationModel";
import { acceptedProposalIssue, acceptedIssueAddOns, activationError as fail } from "./lib/acceptedProposalIssue";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { hasOwnerOrManagerPermission as permission } from "./lib/auth";
import { restrictedOperations, requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { requireActiveSubscription, companySubscriptionAllowsWrites } from "./lib/subscriptionGating";
import { createCanonicalJobForActor } from "./lib/canonicalJobCreation";
import { acceptedOneTimeProposalPrice } from "./lib/jobPricing";
import { operationalAddOnSnapshots, formatAgreementAddOnLines } from "./lib/acceptedProposalAddOnSnapshots";
import { currentDateForTimezone } from "./lib/commercialAccountLifecycle";
import { stablePricingFingerprint } from "./lib/estimateProposalTransfer";
import { buildAccountPatch } from "./mutations/commercialAccounts";
import { getDefaultServiceAgreementTemplate } from "./mutations/serviceAgreements";
import { FALLBACK_SERVICE_AGREEMENT_TEMPLATE } from "./lib/documentMergeFields";
import { renderStructuredAgreementBody } from "./lib/serviceAgreementIssuedContent";
import { logAudit } from "./lib/helpers";
const auth = { userId: v.id("users"), sessionToken: v.string(), proposalId: v.id("proposals") };
type Ctx = QueryCtx | MutationCtx;
type Intent = Infer<typeof activationIntent>;
type Result = Infer<typeof activationResult>;
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
function propertyTypeMatches(serviceType: string | undefined, type: string) {
  return serviceType === "commercial" ? ["commercial", "office"].includes(type) :
    serviceType === "residential" ? type === "residential" : serviceType === "str" ? type === "vacation_rental" : true;
}

async function inspect(ctx: Ctx, args: Infer<typeof authV>) {
  const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
  const proposal = await ctx.db.get(args.proposalId);
  if (!proposal || proposal.companyId !== actor.companyId) fail("unavailable");
  const { issue, customer } = await acceptedProposalIssue(ctx, proposal);
  const content = issue.content.proposal, totals = content.totals;
  const company = await ctx.db.get(proposal.companyId);
  if (!company) fail("unavailable");
  const rows = await ctx.db.query("properties").withIndex("by_companyId_clientRelationshipId",
    q => q.eq("companyId", proposal.companyId).eq("clientRelationshipId", customer._id)).take(101);
  const commercial = proposal.serviceType === "commercial";
  const linkedProperty = proposal.propertyId ? await ctx.db.get(proposal.propertyId) : null;
  if (proposal.propertyId && (!linkedProperty || linkedProperty.companyId !== proposal.companyId || !linkedProperty.active ||
      linkedProperty.clientRelationshipId !== customer._id || normalize(linkedProperty.address) !== normalize(content.propertyAddress ?? "") ||
      !propertyTypeMatches(proposal.serviceType, linkedProperty.type))) fail("association");
  if (proposal.clientRequestId) {
    const request = await ctx.db.get(proposal.clientRequestId);
    const property = request?.propertyId ? await ctx.db.get(request.propertyId) : null;
    if (!request || (property && (property.companyId !== proposal.companyId || !property.active || property.clientRelationshipId !== customer._id ||
        normalize(property.address) !== normalize(content.propertyAddress ?? ""))) ||
        (commercial ? (property ? !["commercial", "office"].includes(property.type) : request.leadType !== "commercial") :
          request.leadType === "commercial" || !!property && ["commercial", "office"].includes(property.type))) fail("association");
  }
  const properties = rows.filter(p => p.active && propertyTypeMatches(proposal.serviceType, p.type) &&
    normalize(p.address) === normalize(content.propertyAddress ?? ""));
  if (issue.content.financialContract) {
    const subscription = !await restrictedOperations(ctx, company._id) && await companySubscriptionAllowsWrites(ctx, company);
    return { actor, proposal, issue, customer, value: await recurringActivationPlan(ctx, actor, proposal, issue, properties, subscription) };
  }
  const oneTime = totals.hasOneTimePricing && !totals.hasMonthlyPricing && (!content.serviceFrequency || content.serviceFrequency === "one_time");
  const monthly = commercial && totals.hasMonthlyPricing && !totals.hasOneTimePricing;
  const supported = (commercial || ["residential", "str", "move_in_out", "post_construction"].includes(proposal.serviceType ?? "")) &&
    !proposal.billingIntention && !issue.content.financialContract && !proposal.recurringQuote && !totals.hasUnfinalizedStartingAt && !!content.scopeOfWork?.trim() && !!content.propertyAddress?.trim() &&
    (oneTime || monthly) && (oneTime ? totals.oneTimeTotalCents : totals.monthlyTotalCents) > 0 &&
    (!oneTime || content.addOnLineItems.length <= 20 && totals.oneTimeTotalCents <= 100_000_000);
  const basis = supported ? (oneTime ? "one_time" as const : "fixed_monthly" as const) : "unsupported" as const;
  const allowedBySubscription = !await restrictedOperations(ctx, company._id) && await companySubscriptionAllowsWrites(ctx, company);
  const jobs = await ctx.db.query("jobs").withIndex("by_sourceProposalId", q => q.eq("sourceProposalId", proposal._id)).take(3);
  if (proposal.clientRequestId) {
    const linked = await ctx.db.query("jobs").withIndex("by_sourceClientRequestId", q => q.eq("sourceClientRequestId", proposal.clientRequestId)).take(3);
    for (const job of linked) if (!jobs.some(j => j._id === job._id)) jobs.push(job);
  }
  const accounts = await ctx.db.query("commercialAccounts").withIndex("by_sourceProposalId", q => q.eq("sourceProposalId", proposal._id)).take(2);
  const agreements = await ctx.db.query("serviceAgreements").withIndex("by_proposal", q => q.eq("proposalId", proposal._id)).take(2);
  const actions: Infer<typeof activationPlan>["actions"] = [];
  for (const intent of (commercial ? ["commercial", "agreement"] : ["one_time"]) as Intent[]) {
    const claim = await ctx.db.query("proposalActivations").withIndex("by_companyId_issueId_intent",
      q => q.eq("companyId", company._id).eq("issueId", issue._id).eq("intent", intent)).unique();
    const candidates = intent === "one_time" ? jobs : intent === "commercial" ? accounts : agreements;
    // Existing records require explicit lineage. Never adopt an unverified manual result.
    const candidate = candidates[0];
    const matching = candidates.length === 1 && candidate?.companyId === company._id && candidate.clientRelationshipId === customer._id &&
      candidate.acceptedServiceSnapshot?.proposalIssueId === issue._id;
    const result: Result | null = claim?.result ?? (matching ? (intent === "one_time" ? { jobId: jobs[0]._id, propertyId: jobs[0].propertyId } :
      intent === "commercial" ? { accountId: accounts[0]._id } : { agreementId: agreements[0]._id }) : null);
    const capable = intent === "one_time" ? permission(actor, "canCreateJobs") && permission(actor, "canManageSchedule") :
      intent === "commercial" ? permission(actor, "canManageBusinessConfiguration") : permission(actor, "canManageDocuments");
    const reason = !capable ? "permission" : result ? "" : candidates.length ? "existingReview" :
      !supported || (intent !== "one_time" && !monthly) ? "unsupported" : !allowedBySubscription ? "subscription" : "";
    actions.push({ intent, allowed: !reason, reason, result: capable ? result : null });
  }
  const value: Omit<Infer<typeof activationPlan>, "digest"> = { issueId: issue._id, revision: proposal.updatedAt, customerName: issue.content.clientName,
    address: content.propertyAddress ?? "", publicScope: content.scopeOfWork ?? "", basis,
    amountCents: basis === "one_time" ? totals.oneTimeTotalCents : basis === "fixed_monthly" ? totals.monthlyTotalCents : 0,
    frequency: content.serviceFrequency, timezone: company.timezone || "UTC",
    jobTypes: (commercial ? [] : proposal.serviceType === "move_in_out" ? ["move_in_out"] :
      proposal.serviceType === "post_construction" ? ["post_construction"] : proposal.serviceType === "str" ?
        ["turnover", "standard", "deep_clean"] : ["standard", "deep_clean"]) as Infer<typeof activationJobType>[],
    properties: properties.map(p => ({ id: p._id, name: p.name, address: p.address })),
    canCreateProperty: permission(actor, "canManageClients") && rows.length <= 100 && !properties.length,
    actions };
  const bytes = new TextEncoder().encode(stablePricingFingerprint({ value, issue: issue.content,
    customer: { id: customer._id, status: customer.status, updatedAt: customer.updatedAt }, propertyId: proposal.propertyId }));
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(b => b.toString(16).padStart(2, "0")).join("");
  return { actor, proposal, issue, customer, value: { ...value, digest } };
}
const authV = v.object(auth);
export const plan = query({ args: auth, returns: v.union(activationPlan, v.null()), handler: async (ctx, args) => {
  try { return (await inspect(ctx, args)).value; }
  catch (e) { if (e instanceof ConvexError && ["proposalActivation.errors.reviewRequired", "proposalActivation.errors.association"].includes(String(e.data))) return null; throw e; }
} });

export const commit = mutation({
  args: { ...auth, intent: activationIntent, expectedDigest: v.string(), confirmed: v.boolean(),
    scheduleId: v.optional(v.union(v.id("residentialSchedules"), v.id("commercialSchedules"))), commercialAccountId: v.optional(v.id("commercialAccounts")), createSchedule: v.optional(v.boolean()),
    propertyId: v.optional(v.id("properties")), createProperty: v.optional(v.boolean()),
    jobType: v.optional(activationJobType),
    scheduledDate: v.optional(v.string()), startTime: v.optional(v.string()), durationMinutes: v.optional(v.number()) },
  returns: activationResult,
  handler: async (ctx, args) => {
    const { actor, proposal, issue, customer, value } = await inspect(ctx, args);
    if (args.intent === "recurring") assertRecurringAdmission();
    const action = value.actions.find(a => a.intent === args.intent);
    if (!action || !action.allowed) fail(action?.reason || "unsupported");
    if (!args.confirmed) fail("confirmation");
    // Recheck capabilities above even on replay. A lost response never requires another create.
    if (action.result) return action.result;
    if (args.expectedDigest !== value.digest) fail("stale");
    await requireSubscriptionOperation(ctx, proposal.companyId, "new_operational_work");
    await requireActiveSubscription(ctx, proposal.companyId);
    if (args.intent === "recurring") return await activateRecurring(ctx, args, proposal, issue);
    const p = issue.content.proposal;
    const snapshot = { proposalIssueId: issue._id, customerName: issue.content.clientName, propertyAddress: value.address,
      publicScope: value.publicScope, pricingBasis: value.basis as "one_time" | "fixed_monthly" };
    let result: Result;
    if (args.intent === "one_time") {
      let propertyId = args.propertyId ?? proposal.propertyId;
      if (args.createProperty && (args.propertyId || proposal.propertyId || !value.canCreateProperty)) fail("association");
      if (args.createProperty) {
        propertyId = await ctx.db.insert("properties", { companyId: proposal.companyId, clientRelationshipId: customer._id,
          name: issue.content.clientName, address: value.address, type: proposal.serviceType === "str" ? "vacation_rental" : "residential", amenities: [], active: true });
      }
      const property = propertyId ? await ctx.db.get(propertyId) : null;
      if (!property || !value.properties.some(option => option.id === property._id) && !args.createProperty) fail("association");
      if (proposal.clientRequestId) {
        const request = await ctx.db.get(proposal.clientRequestId);
        if (!request || request.commercialAccountId || (request.propertyId && request.propertyId !== property!._id) || request.currentPriceOfferId) fail("association");
      }
      const date = args.scheduledDate ?? "", time = args.startTime ?? "", duration = args.durationMinutes ?? 0;
      const parsedDate = new Date(date + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== date ||
          date < currentDateForTimezone(value.timezone) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
          !Number.isInteger(duration) || duration < 30 || duration > 1440) fail("schedule");
      const price = await acceptedOneTimeProposalPrice(ctx, proposal, proposal.clientRequestId ? await ctx.db.get(proposal.clientRequestId) : null, customer._id);
      if (!price) fail("reviewRequired");
      const jobType = args.jobType ?? (proposal.serviceType === "move_in_out" ? "move_in_out" : proposal.serviceType === "post_construction" ? "post_construction" : proposal.serviceType === "str" ? "turnover" : "standard");
      if (!value.jobTypes.includes(jobType)) fail("association");
      const addOns = acceptedIssueAddOns(proposal, issue);
      const jobId = await createCanonicalJobForActor(ctx, actor, { companyId: proposal.companyId, propertyId: property!._id,
        cleanerIds: [], type: jobType,
        scheduledDate: date, startTime: time, durationMinutes: duration, sourceProposalId: proposal._id,
        acceptedProposalAddOnSnapshots: addOns, requiredAddOnSnapshots: operationalAddOnSnapshots(addOns) });
      await ctx.db.patch(jobId, { acceptedServiceSnapshot: snapshot, sourceClientRequestId: proposal.clientRequestId,
        customerChargeCents: price.snapshot.totalCents, customerPricingStatus: "accepted", customerPricingRevision: 1,
        customerPricingSource: "accepted_proposal", customerPricingSnapshot: price.snapshot,
        customerPriceConsent: price.consent, customerPriceProposalId: proposal._id, customerPriceProposalIssueId: issue._id });
      if (proposal.clientRequestId) await ctx.db.patch(proposal.clientRequestId, { status: "converted" });
      result = { jobId, propertyId: property!._id };
    } else if (args.intent === "commercial") {
      const fields = await buildAccountPatch(ctx, proposal.companyId, { clientRelationshipId: customer._id,
        clientName: issue.content.clientName, serviceAddress: value.address, contractAmountCents: p.totals.baseMonthlyPriceCents,
        serviceFrequency: p.serviceFrequency ?? undefined, status: "active" });
      const agreement = await ctx.db.query("serviceAgreements").withIndex("by_proposal", q => q.eq("proposalId", proposal._id)).take(2);
      if (agreement.length && (agreement.length !== 1 || agreement[0].acceptedServiceSnapshot?.proposalIssueId !== issue._id)) fail("existingReview");
      const accountId = await ctx.db.insert("commercialAccounts", { companyId: proposal.companyId, ...fields,
        sourceProposalId: proposal._id, clientRequestId: proposal.clientRequestId, acceptedServiceSnapshot: snapshot,
        serviceAgreementId: agreement[0]?._id, createdAt: Date.now(), updatedAt: Date.now() });
      if (agreement[0]) await ctx.db.patch(agreement[0]._id, { commercialAccountId: accountId, updatedAt: Date.now() });
      result = { accountId };
    } else {
      const account = await ctx.db.query("commercialAccounts").withIndex("by_sourceProposalId", q => q.eq("sourceProposalId", proposal._id)).take(2);
      if (account.length && (account.length !== 1 || account[0].acceptedServiceSnapshot?.proposalIssueId !== issue._id)) fail("existingReview");
      const template = await getDefaultServiceAgreementTemplate(ctx, proposal.companyId);
      const english = issue.content.presentation?.locale !== "es";
      const priceSummary = new Intl.NumberFormat(english ? "en-US" : "es-US", { style: "currency", currency: "USD" }).format(value.amountCents / 100) + (english ? " per month" : " al mes");
      const draft = { companyId: proposal.companyId, clientRelationshipId: customer._id, proposalId: proposal._id,
        clientRequestId: proposal.clientRequestId, commercialAccountId: account[0]?._id, acceptedServiceSnapshot: snapshot,
        title: p.title, status: "draft" as const, agreementType: "commercial_cleaning" as const,
        clientName: issue.content.clientName, propertyAddress: value.address, scopeOfWork: value.publicScope, servicesIncluded: value.publicScope,
        priceSummary, contractAmountCents: value.amountCents, billingSchedule: english ? "Monthly" : "Mensual",
        serviceFrequency: p.serviceFrequency ?? undefined, acceptedProposalAddOnSnapshots: acceptedIssueAddOns(proposal, issue),
        terms: issue.content.presentation?.terms, contentMode: "structured" as const,
        templateId: template?._id, templateBody: template?.body ?? FALLBACK_SERVICE_AGREEMENT_TEMPLATE,
        templateNameAtGeneration: template?.name, templateVersionAtGeneration: template?.version, createdAt: Date.now(), updatedAt: Date.now() };
      const agreementId = await ctx.db.insert("serviceAgreements", { ...draft, body: await renderStructuredAgreementBody(ctx, draft) ?? undefined });
      if (account[0]) await ctx.db.patch(account[0]._id, { serviceAgreementId: agreementId, updatedAt: Date.now() });
      result = { agreementId };
    }
    await ctx.db.insert("proposalActivations", { companyId: proposal.companyId, proposalId: proposal._id, issueId: issue._id,
      intent: args.intent, actorId: actor._id, createdAt: Date.now(), result });
    await logAudit(ctx, { companyId: proposal.companyId, userId: actor._id, action: "activate_accepted_proposal",
      entityType: "proposal", entityId: proposal._id, details: args.intent });
    return result;
  },
});

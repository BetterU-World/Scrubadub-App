import { prepareRecurringContract } from "./recurringFinancialContract";
import { recurringReleaseApproved } from "./recurringAdmission";
import { localToday } from "./residentialDates";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { calculateProposalTotals } from "./proposalAddOnLineItems";
import { stablePricingFingerprint } from "./estimateProposalTransfer";

export type DeliveryMethod = "email" | "link" | "portal";
export async function proposalReadiness(ctx: MutationCtx | QueryCtx, proposal: Doc<"proposals">, method: DeliveryMethod) {
  const customerRow = proposal.clientRelationshipId ? await ctx.db.get(proposal.clientRelationshipId) : null;
  const customer = customerRow?.companyId === proposal.companyId ? customerRow : null;
  const clientUser = customer?.clientUserId ? await ctx.db.get(customer.clientUserId) : null;
  const propertyRow = proposal.propertyId ? await ctx.db.get(proposal.propertyId) : null;
  const property = propertyRow?.companyId === proposal.companyId ? propertyRow : null;
  const requestRow = proposal.clientRequestId ? await ctx.db.get(proposal.clientRequestId) : null;
  const request = requestRow?.companyId === proposal.companyId ? requestRow : null;
  const totals = calculateProposalTotals(proposal);
  const missing: string[] = [];
  const independent = proposal.sourceKind === "independent";
  const prepared = prepareRecurringContract(proposal);
  const recurring = !!proposal.billingIntention;
  if (recurring && (!prepared.contract || !["residential", "commercial"].includes(proposal.serviceType ?? "") || !recurringReleaseApproved())) missing.push("recurring");
  if (prepared.contract && (await ctx.db.get(proposal.companyId))?.timezone !== prepared.contract.timezone) missing.push("recurring");
  if (independent && !proposal.currentIssueId && !recurring && proposal.serviceType !== "commercial" && proposal.serviceFrequency && proposal.serviceFrequency !== "one_time") missing.push("recurring");
  if (independent) {
    if (!customer || customer.companyId !== proposal.companyId || customer.status !== "active" || !customer.displayName.trim()) missing.push("customer");
    if (!proposal.title.trim()) missing.push("title");
    if (!proposal.scopeOfWork?.trim()) missing.push("scope");
    if (!(proposal.propertyAddress?.trim() || (property?.companyId === proposal.companyId && property.address.trim()))) missing.push("location");
    if (!proposal.serviceType) missing.push("serviceType");
    if (!prepared.contract && !totals.hasMonthlyPricing && !totals.hasOneTimePricing) missing.push("price");
    if (!recurring && (proposal.recurringQuote || (totals.hasMonthlyPricing && proposal.serviceType !== "commercial") ||
      (proposal.serviceType === "commercial" && (proposal.monthlyPriceCents === undefined || proposal.oneTimePriceCents !== undefined)))) missing.push("recurring");
    if ((proposal.propertyId && !property) || (property && (property.companyId !== proposal.companyId || !property.active ||
      (property.clientRelationshipId && property.clientRelationshipId !== proposal.clientRelationshipId)))) missing.push("association");
    if (proposal.clientRequestId && (!request || request.status === "archived" || (request.clientRelationshipId && request.clientRelationshipId !== proposal.clientRelationshipId) || (request.propertyId && request.propertyId !== proposal.propertyId))) missing.push("association");
    if (proposal.presentation?.validThrough) { const company = await ctx.db.get(proposal.companyId); if (proposal.presentation.validThrough < localToday(company?.timezone ?? "UTC")) missing.push("validity"); }
  }
  if (!independent && !proposal.clientName?.trim() && !customer?.displayName.trim()) missing.push("customer");
  if (totals.hasUnfinalizedStartingAt) missing.push("finalize");
  if (proposal.archivedAt !== undefined) missing.push("archived");
  const email = proposal.preliminaryEmail?.trim() || customer?.email;
  if (method === "email" && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    // Historical email uses its established request-recipient fallback.
    if (independent) missing.push("email");
  }
  if (method === "portal" && (!customer || customer.companyId !== proposal.companyId || customer.status !== "active" || !clientUser || clientUser.status !== "active")) missing.push("portal");
  const digest = stablePricingFingerprint({ revision: proposal.updatedAt, customer: customer && {
    id: customer._id, company: customer.companyId, name: customer.displayName, email: customer.email,
    status: customer.status, user: customer.clientUserId, userStatus: clientUser?.status },
    request: request && { id: request._id, status: request.status, customer: request.clientRelationshipId, property: request.propertyId },
    property: property && { id: property._id, company: property.companyId, address: property.address, active: property.active, customer: property.clientRelationshipId } });
  return { missing, digest };
}
export async function assertIndependentReady(ctx: MutationCtx | QueryCtx, proposal: Doc<"proposals">, method: DeliveryMethod, digest?: string) {
  const review = await proposalReadiness(ctx, proposal, method);
  if (review.missing.length) throw new ConvexError(`proposalDelivery.missing.${review.missing[0]}`);
  if (digest !== review.digest) throw new ConvexError("proposalDelivery.changed");
  return review;
}

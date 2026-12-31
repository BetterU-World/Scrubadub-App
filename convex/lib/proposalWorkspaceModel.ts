import { billingIntention } from "./recurringFinancialContract";
import { quoteBreakdown, chargeBasis, estimateAddOnSelection } from "./estimateAddOns";
import { v } from "convex/values";
import { serviceType } from "./walkthroughTypes";
import { proposalPresentationValidator } from "./proposalIssueContent";
import { proposalAddOnLineValidator } from "./proposalAddOnLineItems";

export const workspaceValues = v.object({
  billingIntention: v.optional(billingIntention),
  title: v.string(), clientName: v.optional(v.string()), businessName: v.optional(v.string()),
  preliminaryEmail: v.optional(v.string()), preliminaryPhone: v.optional(v.string()),
  propertyAddress: v.optional(v.string()), serviceType: v.optional(serviceType),
  serviceFrequency: v.optional(v.union(v.literal("one_time"), v.literal("weekly"), v.literal("biweekly"), v.literal("monthly"), v.literal("quarterly"), v.literal("custom"))),
  serviceFrequencyNotes: v.optional(v.string()), scopeOfWork: v.optional(v.string()),
  monthlyPriceCents: v.optional(v.number()), oneTimePriceCents: v.optional(v.number()),
  notes: v.optional(v.string()), presentation: v.optional(proposalPresentationValidator),
  addOnLineItems: v.array(proposalAddOnLineValidator),
});
export const workspaceResult = v.object({
  proposalId: v.id("proposals"), revision: v.number(),
  status: v.union(v.literal("saved"), v.literal("recovered"), v.literal("conflict"), v.literal("occupied")),
  occupiedProposalId: v.optional(v.id("proposals")),
});
export const workspaceAssociation = v.object({
  clientRelationshipId: v.optional(v.id("clientRelationships")),
  propertyId: v.optional(v.id("properties")), clientRequestId: v.optional(v.id("clientRequests")),
});


export const recurringProposalQuote = v.object({ version: v.literal(2), revisionId: v.id("smartEstimateRevisions"), basis: chargeBasis, selections: v.array(estimateAddOnSelection), quote: quoteBreakdown });

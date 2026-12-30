import type { QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { ConvexError } from "convex/values";
import { assertSupportedProposalLifecycle } from "./proposalLifecycle";
import type { AcceptedProposalAddOnSnapshot } from "./acceptedProposalAddOnSnapshots";
import { validateProposalAddOnLines, proposalAddOnLineAmount, calculateProposalTotals } from "./proposalAddOnLineItems";
export function activationError(code: string): never { throw new ConvexError(`proposalActivation.errors.${code}`); }
/** New activation paths require verifiable issuance and consent; legacy paths are not rewritten. */
export async function acceptedProposalIssue(ctx: Pick<QueryCtx, "db">, proposal: Doc<"proposals">) {
  try { assertSupportedProposalLifecycle(proposal); } catch { activationError("reviewRequired"); }
  if (proposal.status !== "accepted" || !proposal.responseIssueId || !proposal.acceptedAt ||
      !["client_token", "client_portal", "owner_reported"].includes(proposal.responseSource ?? "") ||
      (proposal.responseSource === "owner_reported" && !proposal.responseRecordedByUserId)) activationError("reviewRequired");
  const issue = await ctx.db.get(proposal.responseIssueId);
  const customer = proposal.clientRelationshipId ? await ctx.db.get(proposal.clientRelationshipId) : null;
  if (!issue || issue.companyId !== proposal.companyId || issue.proposalId !== proposal._id || !issue.issuedAt || issue.withdrawnAt || !issue.content.clientName.trim() ||
      !customer || customer.companyId !== proposal.companyId || customer.status !== "active" ||
      (proposal.responseSource === "client_portal" && (!proposal.responseClientUserId || customer.clientUserId !== proposal.responseClientUserId))) activationError("reviewRequired");
  if (proposal.clientRequestId) {
    const request = await ctx.db.get(proposal.clientRequestId);
    if (!request || request.companyId !== proposal.companyId || request.clientRelationshipId !== customer._id ||
        ["archived", "declined"].includes(request.status)) activationError("association");
  }
  if (proposal.currentIssueId && proposal.currentIssueId !== issue._id) activationError("reviewRequired");
  if (proposal.responseSource === "owner_reported") {
    const recorder = await ctx.db.get(proposal.responseRecordedByUserId!);
    if (!recorder || recorder.companyId !== proposal.companyId) activationError("reviewRequired");
  }
  try {
    const lines = acceptedIssueAddOns(proposal, issue).map(line => ({ ...line, lineItemId: line.sourceProposalLineItemId, sourceType: line.originalSourceType }));
    const totals = calculateProposalTotals({ monthlyPriceCents: issue.content.proposal.monthlyPriceCents ?? undefined,
      oneTimePriceCents: issue.content.proposal.oneTimePriceCents ?? undefined, addOnLineItems: lines });
    for (const key of ["baseMonthlyPriceCents", "baseOneTimePriceCents", "monthlyTotalCents", "oneTimeTotalCents", "hasMonthlyPricing", "hasOneTimePricing", "hasUnfinalizedStartingAt"] as const) {
      if (totals[key] !== issue.content.proposal.totals[key]) activationError("reviewRequired");
    }
  } catch { activationError("reviewRequired"); }
  return { issue, customer };
}
/** Issue presentations omit catalog IDs. Use stable issue/position identity, never current catalog data. */
export function acceptedIssueAddOns(proposal: Doc<"proposals">, issue: Doc<"proposalIssues">): AcceptedProposalAddOnSnapshot[] {
  const validated = validateProposalAddOnLines(issue.content.proposal.addOnLineItems.map((line, index) => ({
    lineItemId: `accepted:${issue._id}:${index}`, sourceType: "custom" as const, name: line.name,
    pricingMethod: line.pricingMethod, unitPriceCents: line.unitPriceCents, unitLabel: line.unitLabel ?? undefined,
    quantity: line.quantity ?? undefined, finalizedPriceCents: line.finalizedPriceCents ?? undefined, billingCadence: line.billingCadence,
  })));
  return issue.content.proposal.addOnLineItems.map((line, index) => {
    if (line.lineTotalCents === null || proposalAddOnLineAmount(validated[index]) !== line.lineTotalCents) activationError("unsupported");
    return { snapshotId: `accepted:${issue._id}:${index}`, sourceProposalId: proposal._id,
      sourceProposalLineItemId: `accepted:${issue._id}:${index}`, originalSourceType: "custom",
      name: line.name, pricingMethod: line.pricingMethod, unitPriceCents: line.unitPriceCents,
      unitLabel: line.unitLabel ?? undefined, quantity: line.quantity ?? undefined,
      finalizedPriceCents: line.finalizedPriceCents ?? undefined, lineTotalCents: line.lineTotalCents, billingCadence: line.billingCadence };
  });
}

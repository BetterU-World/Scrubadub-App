import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { Doc } from "../_generated/dataModel";
import { acceptedProposalIssue } from "./acceptedProposalIssue";

export type PriceLine = { snapshotId: string; name: string; amountCents: number; quantity?: number; unitLabel?: string };
export type PriceSnapshot = { baseChargeCents: number; addOns: PriceLine[]; totalCents: number; currency: "usd"; createdAt: number };

function samePrice(left: PriceSnapshot, right: PriceSnapshot) {
  return left.baseChargeCents === right.baseChargeCents && left.totalCents === right.totalCents && left.currency === right.currency &&
    left.addOns.length === right.addOns.length && left.addOns.every((line, index) => {
      const other = right.addOns[index];
      return other && line.snapshotId === other.snapshotId && line.name === other.name && line.amountCents === other.amountCents && line.quantity === other.quantity && line.unitLabel === other.unitLabel;
    });
}

export function checkedPriceSnapshot(baseChargeCents: number, addOns: PriceLine[], createdAt = Date.now()): PriceSnapshot {
  if (!Number.isSafeInteger(baseChargeCents) || baseChargeCents < 0 || baseChargeCents > 100_000_000) throw new Error("Invalid base charge");
  if (addOns.length > 20) throw new Error("Too many priced add-ons");
  const ids = new Set<string>();
  let totalCents = baseChargeCents;
  for (const line of addOns) {
    if (!line.snapshotId || ids.has(line.snapshotId) || !line.name.trim() || line.name.length > 120 || !Number.isSafeInteger(line.amountCents) || line.amountCents < 0) throw new Error("Invalid priced add-on");
    if (line.quantity !== undefined && (!Number.isSafeInteger(line.quantity) || line.quantity < 1)) throw new Error("Invalid add-on quantity");
    ids.add(line.snapshotId);
    totalCents += line.amountCents;
    if (!Number.isSafeInteger(totalCents) || totalCents > 100_000_000) throw new Error("Customer charge is too large");
  }
  return { baseChargeCents, addOns, totalCents, currency: "usd", createdAt };
}

type ProposalPriceLine = Pick<Doc<"proposalIssues">["content"]["proposal"]["addOnLineItems"][number],
  "billingCadence" | "name" | "lineTotalCents" | "quantity" | "unitLabel">;

export function checkedOneTimeProposalSnapshot(
  baseChargeCents: number,
  lines: ProposalPriceLine[],
  snapshotPrefix: string,
): PriceSnapshot | null {
  const addOns: PriceLine[] = [];
  for (const line of lines) {
    if (line.billingCadence !== "one_time") continue;
    if (line.lineTotalCents === null) return null;
    addOns.push({
      snapshotId: `${snapshotPrefix}:${addOns.length}`,
      name: line.name,
      amountCents: line.lineTotalCents,
      quantity: line.quantity ?? undefined,
      unitLabel: line.unitLabel ?? undefined,
    });
  }
  return checkedPriceSnapshot(baseChargeCents, addOns);
}

export function normalizedJobPrice(job: any) {
  if (job.customerPricingStatus) return job.customerPricingStatus as "pending" | "awaiting_acceptance" | "accepted" | "no_charge";
  return job.customerChargeCents === undefined || job.customerChargeCents === 0 ? "pending" : "legacy_unverified";
}

export async function acceptedOneTimeProposalPrice(ctx: any, proposal: any, request: any, relationshipId: any) {
  if (request ? proposal.companyId !== request.companyId || proposal.clientRequestId !== request._id : !!proposal.clientRequestId) return null;
  if (proposal.clientRelationshipId !== relationshipId || proposal.status !== "accepted" || !proposal.responseIssueId || (!["client_token", "client_portal"].includes(proposal.responseSource) && (!proposal.responseRecordedByUserId || proposal.responseSource !== "owner_reported"))) return null;
  if (!request) { try { await acceptedProposalIssue(ctx, proposal); } catch { return null; } }
  if (proposal.responseSource === "client_portal") { const customer = await ctx.db.get(relationshipId) as any; if (!customer || customer.clientUserId !== proposal.responseClientUserId) return null; }
  const issue = await ctx.db.get(proposal.responseIssueId) as any;
  if (!issue || issue.companyId !== proposal.companyId || issue.proposalId !== proposal._id || !issue.issuedAt || issue.withdrawnAt) return null;
  const content = issue.content.proposal;
  if (!content.totals.hasOneTimePricing || content.totals.hasMonthlyPricing || content.totals.hasUnfinalizedStartingAt) return null;
  const snapshot = checkedOneTimeProposalSnapshot(content.totals.baseOneTimePriceCents, content.addOnLineItems, `proposal:${issue._id}`);
  if (!snapshot || snapshot.totalCents !== content.totals.oneTimeTotalCents || snapshot.totalCents <= 0) return null;
  return { snapshot, proposalId: proposal._id, issueId: issue._id, consent: { source: proposal.responseSource !== "owner_reported" ? "client_in_app" as const : "owner_reported_outside" as const, acceptedAt: proposal.acceptedAt ?? issue.issuedAt, acceptedAmountCents: snapshot.totalCents, recordedByUserId: proposal.responseRecordedByUserId, proposalIssueId: issue._id } };
}

export async function resolveJobInvoiceablePricing(ctx: any, jobId: any, companyId: any) {
  const job = await ctx.db.get(jobId) as Doc<"jobs"> | null;
  if (!job || job.companyId !== companyId) return { ok: false as const, reason: "wrong_company" as const };
  if (job.recurringFinancialSource) return { ok: false as const, reason: "recurring_release_closed" as const };
  if (job.commercialAccountId) return { ok: false as const, reason: "commercial_job" as const };
  if (job.status !== "approved") return { ok: false as const, reason: "not_approved" as const };
  const relationship = job.clientRelationshipId ? await ctx.db.get(job.clientRelationshipId) : null;
  if (!relationship || relationship.companyId !== companyId || relationship.status !== "active") return { ok: false as const, reason: "missing_relationship" as const };
  const status = normalizedJobPrice(job);
  if (status === "legacy_unverified") return { ok: false as const, reason: "legacy_unverified" as const };
  if (status === "pending") return { ok: false as const, reason: "price_pending" as const };
  if (status === "awaiting_acceptance") return { ok: false as const, reason: "consent_pending" as const };
  if (status === "no_charge") return { ok: false as const, reason: "no_charge" as const };
  const snapshot = job.customerPricingSnapshot;
  const consent = job.customerPriceConsent;
  if (!snapshot || !consent || !job.customerPricingRevision || !job.customerPricingSource) return { ok: false as const, reason: "invalid_snapshot" as const };
  if (snapshot.addOns.length > 0 && job.customerAddOnsFinalizedRevision !== job.customerPricingRevision) return { ok: false as const, reason: "add_ons_unconfirmed" as const };
  try {
    const calculated = checkedPriceSnapshot(snapshot.baseChargeCents, snapshot.addOns, snapshot.createdAt);
    if (calculated.totalCents <= 0 || calculated.totalCents !== snapshot.totalCents || snapshot.currency !== "usd" || job.customerChargeCents !== snapshot.totalCents || consent.acceptedAmountCents !== snapshot.totalCents) throw new Error("Price mismatch");
    if (job.customerPricingSource === "accepted_proposal") {
      if (!job.customerPriceProposalIssueId || consent.proposalIssueId !== job.customerPriceProposalIssueId) throw new Error("Proposal mismatch");
      const issue = await ctx.db.get(job.customerPriceProposalIssueId);
      const proposal = job.customerPriceProposalId ? await ctx.db.get(job.customerPriceProposalId) : null;
      const request = proposal?.clientRequestId ? await ctx.db.get(proposal.clientRequestId) : null;
      if (!issue || !proposal || proposal.companyId !== companyId || proposal.clientRelationshipId !== relationship._id ||
          (proposal.clientRequestId ? !request || request.companyId !== companyId || request.clientRelationshipId !== relationship._id :
            job.acceptedServiceSnapshot?.proposalIssueId !== issue._id) ||
          issue.companyId !== companyId || issue.proposalId !== proposal._id || !issue.issuedAt || issue.withdrawnAt) throw new Error("Proposal issue mismatch");
      if (job.acceptedServiceSnapshot) {
        const activation = await ctx.db.query("proposalActivations").withIndex("by_companyId_issueId_intent",
          (q: any) => q.eq("companyId", companyId).eq("issueId", issue._id).eq("intent", "one_time")).unique();
        if (!activation || activation.result.jobId !== job._id || activation.result.propertyId !== job.propertyId ||
            job.acceptedServiceSnapshot.proposalIssueId !== issue._id ||
            job.acceptedServiceSnapshot.publicScope !== issue.content.proposal.scopeOfWork ||
            job.acceptedServiceSnapshot.propertyAddress !== issue.content.proposal.propertyAddress) throw new Error("Activation provenance mismatch");
      }
      const accepted = await acceptedOneTimeProposalPrice(ctx, proposal, request, relationship._id);
      if (!accepted || accepted.issueId !== issue._id || !samePrice(snapshot, accepted.snapshot) || consent.source !== accepted.consent.source || consent.acceptedAt !== accepted.consent.acceptedAt || consent.recordedByUserId !== accepted.consent.recordedByUserId) throw new Error("Proposal price mismatch");
    } else {
      if (!job.customerPriceOfferId || consent.offerId !== job.customerPriceOfferId) throw new Error("Offer mismatch");
      const offer = await ctx.db.get(job.customerPriceOfferId);
      if (!offer || offer.companyId !== companyId || offer.clientRelationshipId !== relationship._id || offer.jobId !== jobId || offer.version !== job.customerPricingRevision || offer.status !== "accepted" || offer.source !== job.customerPricingSource || !samePrice(snapshot, offer.snapshot) || snapshot.createdAt !== offer.snapshot.createdAt || consent.acceptedAt !== offer.respondedAt) throw new Error("Offer version mismatch");
      if (offer.clientRequestId) {
        const request = await ctx.db.get(offer.clientRequestId);
        if (!request || request.companyId !== companyId || request.clientRelationshipId !== relationship._id || job.sourceClientRequestId !== request._id) throw new Error("Offer request mismatch");
      }
      if (consent.source === "client_in_app" && (offer.acceptedByClientUserId !== consent.clientUserId || relationship.clientUserId !== consent.clientUserId)) throw new Error("Client consent mismatch");
      if (consent.source === "owner_reported_outside" && (offer.outsideRecordedByUserId !== consent.recordedByUserId || !offer.outsideEvidenceNote || offer.outsideEvidenceNote !== consent.evidenceNote)) throw new Error("Outside consent mismatch");
    }
    if (consent.source === "owner_reported_outside" && !consent.recordedByUserId) throw new Error("Outside agreement has no actor");
    if (consent.source === "client_in_app" && job.customerPricingSource !== "accepted_proposal" && !consent.clientUserId) throw new Error("Client agreement has no actor");
  } catch { return { ok: false as const, reason: "invalid_snapshot" as const }; }
  const invoices = await ctx.db.query("invoices").withIndex("by_company", (q: any) => q.eq("companyId", companyId)).collect();
  if (invoices.some((invoice: any) => invoice.status !== "void" && invoice.jobIds.includes(jobId))) return { ok: false as const, reason: "already_invoiced" as const };
  return { ok: true as const, jobId, companyId, clientRelationshipId: relationship._id, pricingRevision: job.customerPricingRevision, currency: "usd" as const, baseChargeCents: snapshot.baseChargeCents, addOns: snapshot.addOns, totalCents: snapshot.totalCents, priceSource: job.customerPricingSource, consent };
}

/** Legacy offers cannot replace an immutable recurring financial source. */
export function assertLegacyJobPricing(job: Pick<Doc<"jobs">, "recurringFinancialSource"> | null | undefined) {
  if (job?.recurringFinancialSource) throw new Error("Pricing follows the accepted recurring service terms. Use recurring billing review.");
}
export async function requestHasRecurringPricing(ctx: Pick<QueryCtx, "db">, requestId: Id<"clientRequests">) {
  const jobs = await ctx.db.query("jobs").withIndex("by_sourceClientRequestId", q => q.eq("sourceClientRequestId", requestId)).take(101);
  if (jobs.length > 100) throw new Error("Linked service pricing requires review");
  if (jobs.some(job => !!job.recurringFinancialSource)) return true;
  // Commercial occurrence jobs link through their account rather than sourceClientRequestId.
  const request = await ctx.db.get(requestId);
  if (!request) return false;
  const proposals = await ctx.db.query("proposals").withIndex("by_clientRequestId", q => q.eq("clientRequestId", requestId)).take(101);
  if (proposals.length > 100) throw new Error("Linked service pricing requires review");
  for (const proposal of proposals) if (proposal.companyId === request.companyId && proposal.currentIssueId) {
    const context = await ctx.db.query("recurringServiceContexts").withIndex("by_companyId_acceptedIssueId", q => q.eq("companyId", request.companyId).eq("acceptedIssueId", proposal.currentIssueId!)).unique();
    if (context) return true;
  }
  return false;
}
export async function assertLegacyPricingSubject(ctx: Pick<QueryCtx, "db">, job: Doc<"jobs"> | null | undefined, requestId?: Id<"clientRequests">) {
  assertLegacyJobPricing(job);
  if (requestId && await requestHasRecurringPricing(ctx, requestId)) throw new Error("Pricing follows the accepted recurring service terms. Use recurring billing review.");
}

import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { requireJobFinancialSettlement } from "./subscriptionOperations";

const email = (value?: string) => value?.trim().toLowerCase() || "";
const name = (value?: string) => value?.trim().replace(/\s+/g, " ").toLowerCase() || "";
function phone(value?: string) {
  const digits = value?.replace(/\D/g, "") || "";
  return digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
}

export function hasRecordedCustomerTerms(job: Doc<"jobs">) {
  return job.customerChargeCents !== undefined || job.customerPricingSource !== undefined ||
    job.customerPricingRevision !== undefined || !!job.customerPricingSnapshot || !!job.customerPriceConsent ||
    !!job.customerPriceOfferId || !!job.customerPriceProposalId || !!job.customerPriceProposalIssueId ||
    (job.customerPricingStatus !== undefined && job.customerPricingStatus !== "pending") ||
    job.customerAddOnsFinalizedRevision !== undefined || job.customerAddOnsFinalizedAt !== undefined ||
    !!job.customerAddOnsFinalizedByUserId || !!job.customerNoChargeReason ||
    job.customerNoChargeRecordedAt !== undefined || !!job.customerNoChargeRecordedByUserId;
}

export async function historicalEligibility(ctx: QueryCtx, job: Doc<"jobs">, client?: Doc<"clientRelationships"> | null) {
  const deny = (reason: string) => ({ eligible: false, reason, matched: [] as string[] });
  if (job.clientRelationshipId) return deny("already_linked");
  if (job.status !== "approved" || !job.completedAt || !job.approvedAt ||
      job.completedAt > job.approvedAt) return deny("approval");
  if (job.commercialAccountId || job.commercialScheduleId || job.generatedFromCommercialSchedule ||
      job.type === "maintenance") return deny("commercial");
  if (job.residentialScheduleId || job.residentialOccurrenceId || job.residentialEpochId ||
      job.originalOccurrenceDate || job.residentialSlot !== undefined) return deny("recurring");
  if ((job.source && job.source !== "manual") || job.sourceConnectionId || job.sourcePlatform || job.sourceReservationId)
    return deny("calendar");
  if (job.sourceClientRequestId || job.sourceProposalId || job.sourceRedFlagId ||
      job.acceptedProposalAddOnSnapshots?.length || job.requiredAddOnSnapshots?.length) return deny("source");
  if (job.sharedFromJobId || job.sharedFromCompanyName || job.propertySnapshot) return deny("shared");
  if (hasRecordedCustomerTerms(job)) return deny("financial");
  const [property, offers, originalShare, copiedShare, settlement, occurrence, reservation, audit, invoices] = await Promise.all([
    job.propertyId ? ctx.db.get(job.propertyId) : null,
    ctx.db.query("servicePriceOffers").withIndex("by_job", q => q.eq("jobId", job._id)).first(),
    ctx.db.query("sharedJobs").withIndex("by_originalJobId", q => q.eq("originalJobId", job._id)).first(),
    ctx.db.query("sharedJobs").withIndex("by_copiedJobId", q => q.eq("copiedJobId", job._id)).first(),
    ctx.db.query("companySettlements").withIndex("by_originalJobId", q => q.eq("originalJobId", job._id)).first(),
    ctx.db.query("residentialOccurrences").withIndex("by_jobId", q => q.eq("jobId", job._id)).first(),
    ctx.db.query("calendarReservations").withIndex("by_linkedJobId", q => q.eq("linkedJobId", job._id)).first(),
    ctx.db.query("auditLog").withIndex("by_companyId_entityType_entityId", q =>
      q.eq("companyId", job.companyId).eq("entityType", "job").eq("entityId", job._id)).take(101),
    // Includes legacy commercial jobIds arrays and all void history, not only canonical sourceJobId records.
    ctx.db.query("invoices").withIndex("by_company", q => q.eq("companyId", job.companyId)).take(501),
  ]);
  if (offers || invoices.some(invoice => invoice.sourceJobId === job._id || invoice.jobIds.includes(job._id))) return deny("financial");
  if (invoices.length > 500 || audit.length > 100) return deny("review_limit");
  if (originalShare || copiedShare || settlement) return deny("shared");
  if (occurrence) return deny("recurring");
  if (reservation) return deny("calendar");
  if (!property || property.companyId !== job.companyId || property.type !== "residential") return deny("location");
  if (!audit.some(event => event.action === "create_job" && event.timestamp >= Math.floor(job._creationTime) - 1000 &&
      event.timestamp <= job._creationTime + 60000) || audit.some(event => event.action === "update_job")) return deny("provenance");
  if (job.executionSnapshotId) {
    const snapshot = await ctx.db.get(job.executionSnapshotId);
    if (!snapshot || snapshot.companyId !== job.companyId || snapshot.jobId !== job._id || snapshot.source === "shared") return deny("provenance");
  }
  if (job.subscriptionExecutionAdmission?.propertyId && job.subscriptionExecutionAdmission.propertyId !== job.propertyId) return deny("provenance");
  try { await requireJobFinancialSettlement(ctx, job); } catch { return deny("settlement"); }

  const contact = job.serviceContactSnapshot;
  const storedEmail = email(contact?.email), storedPhone = phone(contact?.phone);
  if ((storedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(storedEmail)) ||
      (storedPhone && (storedPhone.length < 10 || storedPhone.length > 15)) ||
      (!storedEmail && !storedPhone)) return deny("insufficient");
  if (!client) return { eligible: true, reason: "choose_client", matched: [] as string[] };
  if (client.companyId !== job.companyId || client.status !== "active" || client.clientType !== "residential") return deny("client");
  if (property.clientRelationshipId && property.clientRelationshipId !== client._id) return deny("conflict");
  const matched: string[] = [];
  if (storedEmail) {
    if (storedEmail !== email(client.email)) return deny("conflict");
    matched.push("email");
  }
  if (storedPhone) {
    if (storedPhone.length < 10 || storedPhone.length > 15 || storedPhone !== phone(client.phone)) return deny("conflict");
    matched.push("phone");
  }
  if (contact?.name && name(contact.name) !== name(client.primaryContactName) && name(contact.name) !== name(client.displayName)) return deny("conflict");
  return { eligible: matched.length > 0, reason: matched.length ? "ready" : "insufficient", matched };
}

/** A generic property edit must never rewrite executed customer identity or financial provenance. */
export async function requireSafePropertyChange(ctx: QueryCtx, job: Doc<"jobs">) {
  if (["approved", "submitted", "in_progress", "exception_review", "rework_requested", "cancelled"].includes(job.status) ||
      job.startedAt || job.completedAt || job.approvedAt || job.arrivedAt || job.executionHistory?.length ||
      job.visitEndedAt || job.subscriptionExecutionAdmission || hasRecordedCustomerTerms(job)) {
    throw Error("Historical location changes require review. Use the invoice client association workflow where eligible.");
  }
  const [offer, invoice] = await Promise.all([
    ctx.db.query("servicePriceOffers").withIndex("by_job", q => q.eq("jobId", job._id)).first(),
    ctx.db.query("invoices").withIndex("by_companyId_sourceJobId", q =>
      q.eq("companyId", job.companyId).eq("sourceJobId", job._id)).first(),
  ]);
  if (offer || invoice) throw Error("Job financial history prevents changing its location.");
}

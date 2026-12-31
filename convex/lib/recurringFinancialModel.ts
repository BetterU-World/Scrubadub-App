import { defineTable } from "convex/server";
import { v } from "convex/values";
import { recurringFinancialContract, financialPeriod } from "./recurringFinancialContract";
export const recurringJobSource = v.object({
  contextId: v.id("recurringServiceContexts"), versionId: v.id("recurringContractVersions"),
  contract: recurringFinancialContract, occurrenceKey: v.string(), issueId: v.id("proposalIssues"), publicScope: v.string(),
});
export const recurringInvoiceSource = v.object({
  contextId: v.id("recurringServiceContexts"), obligationIds: v.array(v.id("recurringObligations")),
  kind: v.union(v.literal("service"), v.literal("monthly")),
  billingTimezone: v.string(), publicScope: v.string(), propertyAddress: v.string(),
  periodStart: v.optional(v.string()), periodEndExclusive: v.optional(v.string()), serviceDate: v.optional(v.string()),
  lines: v.array(v.object({ obligationId: v.id("recurringObligations"), lineId: v.string(), name: v.string(), amountCents: v.number(),
    issueId: v.id("proposalIssues"), versionId: v.id("recurringContractVersions") })),
});
export const recurringFinancialTables = {
  recurringFinancialReviews: defineTable({
    companyId: v.id("companies"), contextId: v.id("recurringServiceContexts"), actorId: v.id("users"),
    operationKey: v.string(), requestDigest: v.string(), action: v.string(), note: v.string(), beforeDigest: v.string(),
    outcome: v.union(v.literal("completed"), v.literal("hold")), reason: v.optional(v.string()),
    invoiceId: v.optional(v.id("invoices")), versionId: v.optional(v.id("recurringContractVersions")), createdAt: v.number(),
  }).index("by_companyId_contextId_operationKey", ["companyId", "contextId", "operationKey"]).index("by_companyId_contextId", ["companyId", "contextId"]),
  recurringServiceContexts: defineTable({
    companyId: v.id("companies"), proposalId: v.id("proposals"), acceptedIssueId: v.id("proposalIssues"),
    clientRelationshipId: v.id("clientRelationships"), propertyId: v.id("properties"),
    residentialScheduleId: v.optional(v.id("residentialSchedules")), commercialScheduleId: v.optional(v.id("commercialSchedules")),
    commercialAccountId: v.optional(v.id("commercialAccounts")), agreementId: v.optional(v.id("serviceAgreements")),
    timezone: v.string(), startDate: v.string(), endDateExclusive: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("paused"), v.literal("ended"), v.literal("review_required")),
    reviewReason: v.optional(v.string()),
    transitions: v.array(v.object({ date: v.string(), status: v.union(v.literal("active"), v.literal("paused"), v.literal("ended")) })),
    initialJobId: v.optional(v.id("jobs")), createdAt: v.number(), createdBy: v.id("users"),
  }).index("by_companyId_acceptedIssueId", ["companyId", "acceptedIssueId"]),
  recurringContractVersions: defineTable({
    companyId: v.id("companies"), contextId: v.id("recurringServiceContexts"), issueId: v.id("proposalIssues"),
    proposalId: v.id("proposals"), effectiveDate: v.string(), contract: recurringFinancialContract,
    publicScope: v.string(), acceptedAt: v.number(), createdAt: v.number(),
  }).index("by_contextId_effectiveDate", ["contextId", "effectiveDate"]),
  recurringObligations: defineTable({
    companyId: v.id("companies"), contextId: v.id("recurringServiceContexts"), versionId: v.id("recurringContractVersions"),
    issueId: v.id("proposalIssues"), key: v.string(), lineId: v.string(), name: v.string(), period: financialPeriod,
    amountCents: v.number(), currency: v.literal("usd"), jobId: v.optional(v.id("jobs")),
    occurrenceKey: v.optional(v.string()), serviceDate: v.optional(v.string()),
    periodStart: v.optional(v.string()), periodEndExclusive: v.optional(v.string()),
    state: v.union(v.literal("ready"), v.literal("allocated"), v.literal("review_required")),
    activeInvoiceId: v.optional(v.id("invoices")), reviewReason: v.optional(v.string()), createdAt: v.number(),
  }).index("by_companyId_contextId_key", ["companyId", "contextId", "key"])
    .index("by_companyId_jobId", ["companyId", "jobId"]),
  recurringInvoiceAllocations: defineTable({
    companyId: v.id("companies"), obligationId: v.id("recurringObligations"), invoiceId: v.id("invoices"),
    state: v.union(v.literal("active"), v.literal("released")), createdAt: v.number(), releasedAt: v.optional(v.number()),
  }).index("by_invoiceId", ["invoiceId"]).index("by_obligationId", ["obligationId"]),
  commercialOccurrences: defineTable({ companyId: v.id("companies"), scheduleId: v.id("commercialSchedules"),
    originalDate: v.string(), jobId: v.optional(v.id("jobs")), status: v.union(v.literal("generated"), v.literal("cancelled")), createdAt: v.number(),
  }).index("by_scheduleId_originalDate", ["scheduleId", "originalDate"]),
};

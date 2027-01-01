import { recurringFinancialContract } from "./recurringFinancialContract";
import { v } from "convex/values";
export const activationIntent = v.union(v.literal("one_time"), v.literal("commercial"), v.literal("agreement"), v.literal("recurring"));
export const activationJobType = v.union(v.literal("standard"), v.literal("deep_clean"), v.literal("turnover"), v.literal("move_in_out"), v.literal("post_construction"));
export const acceptedServiceSnapshot = v.object({
  proposalIssueId: v.id("proposalIssues"), customerName: v.string(), propertyAddress: v.string(),
  publicScope: v.string(), pricingBasis: v.union(v.literal("one_time"), v.literal("fixed_monthly"), v.literal("per_service")),
});
export const activationResult = v.object({
  recurringContextId: v.optional(v.id("recurringServiceContexts")),
  residentialScheduleId: v.optional(v.id("residentialSchedules")), commercialScheduleId: v.optional(v.id("commercialSchedules")),
  jobId: v.optional(v.id("jobs")), accountId: v.optional(v.id("commercialAccounts")),
  agreementId: v.optional(v.id("serviceAgreements")), propertyId: v.optional(v.id("properties")),
});
export const activationPlan = v.object({
  issueId: v.id("proposalIssues"), revision: v.number(), digest: v.string(), customerName: v.string(),
  address: v.string(), publicScope: v.string(), basis: v.union(v.literal("one_time"), v.literal("fixed_monthly"), v.literal("unsupported"), v.literal("per_service")),
  amountCents: v.number(), timezone: v.string(), frequency: v.union(v.string(), v.null()),
  financialContract: v.optional(recurringFinancialContract),
  recurringSchedules: v.optional(v.array(v.object({ id: v.union(v.id("residentialSchedules"), v.id("commercialSchedules")), title: v.string(), startDate: v.string(), startTime: v.string(), durationMinutes: v.number() }))),
  recurringAccounts: v.optional(v.array(v.object({ id: v.id("commercialAccounts"), title: v.string() }))),
  jobTypes: v.array(activationJobType),
  properties: v.array(v.object({ id: v.id("properties"), name: v.string(), address: v.string() })),
  canCreateProperty: v.boolean(),
  actions: v.array(v.object({ intent: activationIntent, allowed: v.boolean(), reason: v.string(), result: v.union(activationResult, v.null()) })),
});

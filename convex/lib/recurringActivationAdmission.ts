import type { Infer } from "convex/values";
import type { activationJobType } from "./proposalActivationModel";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import { recurringBreakdown, validateRecurringContract } from "./recurringFinancialContract";
import { recurringReleaseApproved, assertRecurringAdmission } from "./recurringAdmission";
import { hasOwnerOrManagerPermission as can } from "./auth";
import { stablePricingFingerprint } from "./estimateProposalTransfer";
import { localToday, civilDate } from "./residentialDates";
import { saveResidentialScheduleForSession } from "../residentialSchedules";
import { createCommercialScheduleForSession } from "../mutations/commercialSchedules";
import { planRecurringActivation, commitRecurringActivation } from "./recurringFinancial";

export async function recurringActivationPlan(ctx: QueryCtx | MutationCtx, actor: Doc<"users">, p: Doc<"proposals">,
  issue: Doc<"proposalIssues">, properties: Doc<"properties">[], subscription: boolean) {
  const contract = validateRecurringContract(issue.content.financialContract!);
  if (issue.content.financialPreparationIncomplete || contract.frequency !== issue.content.proposal.serviceFrequency) throw Error("Incomplete accepted recurring contract");
  const commercial = p.serviceType === "commercial";
  const company = await ctx.db.get(p.companyId);
  const capable = can(actor, "canManageSchedule") && can(actor, "canCreateJobs") && (!commercial || can(actor, "canManageBusinessConfiguration"));
  const receipt = await ctx.db.query("proposalActivations").withIndex("by_companyId_issueId_intent", q => q.eq("companyId", p.companyId).eq("issueId", issue._id).eq("intent", "recurring")).unique();
  const context = receipt?.result.recurringContextId ? await ctx.db.get(receipt.result.recurringContextId) : null;
  if (receipt && (!context || context.companyId !== p.companyId || context.acceptedIssueId !== issue._id || context.clientRelationshipId !== p.clientRelationshipId)) throw Error("Incomplete recurring activation requires review");
  const groups = await Promise.all((capable ? properties : []).map(property => commercial ?
    ctx.db.query("commercialSchedules").withIndex("by_companyId_propertyId", q => q.eq("companyId", p.companyId).eq("propertyId", property._id)).take(101) :
    ctx.db.query("residentialSchedules").withIndex("by_companyId_propertyId", q => q.eq("companyId", p.companyId).eq("propertyId", property._id)).take(101)));
  const schedules = groups.flat();
  const accounts = commercial && capable ? await ctx.db.query("commercialAccounts").withIndex("by_companyId_clientRelationshipId_updatedAt", q => q.eq("companyId", p.companyId).eq("clientRelationshipId", p.clientRelationshipId)).take(101) : [];
  const compatibleAccounts = accounts.filter(a => a.status === "active" && !a.contractAmountCents && !a.serviceAgreementId);
  const candidates = schedules.filter(s => s.status === "active" && !s.recurringServiceContextId && !!s.startDate && s.startDate >= localToday(contract.timezone) && properties.some(property => property._id === s.propertyId) &&
    ("commercialAccountId" in s ? compatibleAccounts.some(a => a._id === s.commercialAccountId) && s.frequency === contract.frequency :
      s.frequency === (contract.frequency === "monthly" ? "monthly" : "weekly") && (contract.frequency === "monthly" || s.intervalWeeks === (contract.frequency === "biweekly" ? 2 : 1)))).slice(0, 100);
  const hasJobs = await Promise.all(candidates.map(s => "commercialAccountId" in s ?
    ctx.db.query("jobs").withIndex("by_commercialSchedule", q => q.eq("commercialScheduleId", s._id)).take(1) :
    ctx.db.query("jobs").withIndex("by_residentialScheduleId_scheduledDate", q => q.eq("residentialScheduleId", s._id)).take(1)));
  const historicalConflict = !context && (schedules.some(s => s.status === "active" && !candidates.some(candidate => candidate._id === s._id)) || hasJobs.some(rows => rows.length));
  const options = candidates.filter((_, i) => !hasJobs[i].length).map(s => ({ id: s._id, title: "title" in s ? s.title : properties.find(p => p._id === s.propertyId)?.name ?? "", startDate: s.startDate ?? "",
      startTime: "startTime" in s ? s.startTime : s.defaultStartTime ?? "", durationMinutes: "durationMinutes" in s ? s.durationMinutes :
        s.defaultStartTime && s.defaultDueTime ? ((+s.defaultDueTime.slice(0, 2) * 60 + +s.defaultDueTime.slice(3)) - (+s.defaultStartTime.slice(0, 2) * 60 + +s.defaultStartTime.slice(3))) : 0 }));
  const reason = !capable ? "permission" : !subscription ? "subscription" : !["residential", "commercial"].includes(p.serviceType ?? "") ? "unsupported" : !properties.length ? "propertyRequired" :
    company?.timezone !== contract.timezone ? "billingTimezone" : schedules.length > 100 || accounts.length > 100 ? "inventoryReview" : historicalConflict ? "historyReview" : commercial && !compatibleAccounts.length ? "accountRequired" :
    !recurringReleaseApproved() ? "unsupported" : "";
  const value = { issueId: issue._id, revision: p.updatedAt, customerName: issue.content.clientName, address: issue.content.proposal.propertyAddress ?? "",
    publicScope: issue.content.proposal.scopeOfWork ?? "", basis: "per_service" as const, amountCents: recurringBreakdown(contract).subsequent,
    timezone: contract.timezone, frequency: contract.frequency, jobTypes: [] as Infer<typeof activationJobType>[], canCreateProperty: false,
    properties: properties.map(p => ({ id: p._id, name: p.name, address: p.address })), financialContract: contract,
    recurringSchedules: options, recurringAccounts: compatibleAccounts.map(a => ({ id: a._id, title: a.clientName })),
    actions: [{ intent: "recurring" as const, allowed: !reason || !!context && capable, reason: context && capable ? "" : reason, result: capable ? receipt?.result ?? null : null }] };
  return { ...value, digest: stablePricingFingerprint(value) };
}
export async function activateRecurring(ctx: MutationCtx, a: { userId: Id<"users">; sessionToken: string; proposalId: Id<"proposals">;
  scheduleId?: Id<"residentialSchedules"> | Id<"commercialSchedules">; commercialAccountId?: Id<"commercialAccounts">; createSchedule?: boolean;
  propertyId?: Id<"properties">; scheduledDate?: string; startTime?: string; durationMinutes?: number }, p: Doc<"proposals">, issue: Doc<"proposalIssues">) {
  assertRecurringAdmission();
  const contract = validateRecurringContract(issue.content.financialContract!), commercial = p.serviceType === "commercial";
  let id = a.scheduleId;
  if (!id) {
    const date = a.scheduledDate ?? "", time = a.startTime ?? "", duration = a.durationMinutes ?? 0;
    civilDate(date);
    if (!a.createSchedule || !a.propertyId || date < localToday(contract.timezone) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(duration) || duration < 30 || duration > 1440) throw Error("Review first scheduling details");
    const property = await ctx.db.get(a.propertyId);
    if (!property || property.companyId !== p.companyId || !property.active || property.clientRelationshipId !== p.clientRelationshipId || property.address.trim().toLowerCase() !== issue.content.proposal.propertyAddress?.trim().toLowerCase()) throw Error("Property compatibility required");
    const existing = commercial ? await ctx.db.query("commercialSchedules").withIndex("by_companyId_propertyId", q => q.eq("companyId", p.companyId).eq("propertyId", property._id)).take(101) : await ctx.db.query("residentialSchedules").withIndex("by_companyId_propertyId", q => q.eq("companyId", p.companyId).eq("propertyId", property._id)).take(101);
    if (existing.length > 100 || existing.some(s => s.status === "active")) throw Error("Review or associate the existing service schedule instead of creating a duplicate");
    const day = civilDate(date).getUTCDay();
    if (commercial) {
      if (!a.commercialAccountId) throw Error("Select a compatible existing commercial account");
      const end = +time.slice(0, 2) * 60 + +time.slice(3) + duration;
      if (end >= 1440) throw Error("Overnight commercial scheduling requires review");
      id = await createCommercialScheduleForSession(ctx, { userId: a.userId, sessionToken: a.sessionToken, commercialAccountId: a.commercialAccountId,
        propertyId: property._id, title: issue.content.proposal.title, frequency: contract.frequency, daysOfWeek: [day], dayOfMonth: +date.slice(8), startDate: date,
        defaultStartTime: time, defaultDueTime: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` });
    } else id = await saveResidentialScheduleForSession(ctx, { userId: a.userId, sessionToken: a.sessionToken, settings: { propertyId: property._id, type: "standard",
      frequency: contract.frequency === "monthly" ? "monthly" : "weekly", intervalWeeks: contract.frequency === "biweekly" ? 2 : 1,
      daysOfWeek: [day], startDate: date, startTime: time, durationMinutes: duration, cleanerIds: [], addOns: [] } });
  } else if (a.createSchedule) throw Error("Choose creation or association, not both");
  const schedule = commercial ? await ctx.db.get(id as Id<"commercialSchedules">) : await ctx.db.get(id as Id<"residentialSchedules">);
  if (!schedule?.startDate) throw Error("Schedule start date required");
  const input = { ...a, scheduleId: id, startDate: schedule.startDate, kind: commercial ? "commercial" as const : "residential" as const };
  const plan = await planRecurringActivation(ctx, input);
  const contextId = await commitRecurringActivation(ctx, { ...input, confirmed: true, expectedDigest: plan.digest });
  return { recurringContextId: contextId, propertyId: schedule.propertyId, ...(commercial ? { commercialScheduleId: id as Id<"commercialSchedules"> } : { residentialScheduleId: id as Id<"residentialSchedules"> }) };
}

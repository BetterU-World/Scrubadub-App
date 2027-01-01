import { v, type Infer } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { hasOwnerOrManagerPermission as can } from "./lib/auth";
import { requireJobFinancialSettlement, requireSubscriptionOperation, restrictedOperations, restrictionBoundary } from "./lib/subscriptionOperations";
import { assertRecurringAdmission } from "./lib/recurringAdmission";
import { approveRecurringObligations, claimMonthlyObligations, calendarMonth, allocateRecurringInvoice, voidRecurringInvoice, appendRecurringVersion, bindRecurringJob } from "./lib/recurringFinancial";
import { stablePricingFingerprint } from "./lib/estimateProposalTransfer";
import { localToday } from "./lib/residentialDates";
const auth = { userId: v.id("users"), sessionToken: v.string(), contextId: v.id("recurringServiceContexts") };
const authV = v.object(auth);
const outcome = v.object({ status: v.union(v.literal("completed"), v.literal("hold")), reason: v.optional(v.string()), invoiceId: v.optional(v.id("invoices")), versionId: v.optional(v.id("recurringContractVersions")) });
async function inspect(ctx: QueryCtx | MutationCtx, a: Infer<typeof authV>) {
  const actor = await requireOwnerOrManagerCapability(ctx, a.sessionToken, a.userId, "canManageInvoices");
  const context = await ctx.db.get(a.contextId);
  if (!context || context.companyId !== actor.companyId) throw Error("Access denied");
  const obligations = await ctx.db.query("recurringObligations").withIndex("by_companyId_contextId_key", q => q.eq("companyId", context.companyId).eq("contextId", context._id)).take(101);
  const versions = await ctx.db.query("recurringContractVersions").withIndex("by_contextId_effectiveDate", q => q.eq("contextId", context._id)).order("desc").take(101);
  const history = await ctx.db.query("recurringFinancialReviews").withIndex("by_companyId_contextId", q => q.eq("companyId", context.companyId).eq("contextId", context._id)).order("desc").take(20);
  const schedule = context.residentialScheduleId ? await ctx.db.get(context.residentialScheduleId) : context.commercialScheduleId ? await ctx.db.get(context.commercialScheduleId) : null;
  const account = context.commercialAccountId ? await ctx.db.get(context.commercialAccountId) : null;
  const property = await ctx.db.get(context.propertyId);
  const invoices = await Promise.all([...new Set(obligations.flatMap(o => o.activeInvoiceId ? [o.activeInvoiceId] : []))].map(id => ctx.db.get(id)));
  const jobs = context.residentialScheduleId ? await ctx.db.query("jobs").withIndex("by_residentialScheduleId_scheduledDate", q => q.eq("residentialScheduleId", context.residentialScheduleId)).order("desc").take(100) : context.commercialScheduleId ? await ctx.db.query("jobs").withIndex("by_commercialSchedule", q => q.eq("commercialScheduleId", context.commercialScheduleId)).order("desc").take(100) : [];
  const amendments = can(actor, "canManageSalesAndCommercial") ? await ctx.db.query("proposals").withIndex("by_companyId_status_archivedAt_updatedAt", q => q.eq("companyId", context.companyId).eq("status", "accepted").eq("archivedAt", undefined)).order("desc").take(100) : [];
  const digest = stablePricingFingerprint({ context, obligations, versions, schedule, account, property, invoices, jobs });
  return { actor, context, obligations, versions, schedule, account, property, invoices, jobs, amendments, history, digest };
}
export const workspace = query({ args: auth, returns: v.object({ digest: v.string(), state: v.string(), reason: v.optional(v.string()),
  invoices: v.array(v.object({ id: v.id("invoices"), number: v.string(), state: v.string(), cents: v.number() })),
  jobs: v.array(v.object({ id: v.id("jobs"), date: v.string(), state: v.string() })), amendments: v.array(v.object({ id: v.id("proposals"), title: v.string() })),
  lifecycle: v.array(v.object({ date: v.string(), state: v.string() })),
  limited: v.boolean(), obligations: v.array(v.object({ id: v.id("recurringObligations"), name: v.string(), cents: v.number(), period: v.string(), state: v.string(), jobId: v.optional(v.id("jobs")), invoiceId: v.optional(v.id("invoices")) })),
  history: v.array(v.object({ action: v.string(), outcome: v.string(), note: v.string(), createdAt: v.number() })) }), handler: async (ctx, a) => {
  const s = await inspect(ctx, a);
  return { digest: s.digest, state: s.context.status, reason: s.context.reviewReason, limited: s.obligations.length > 100 || s.versions.length > 100,
    lifecycle: (s.account?.lifecycleHistory ?? []).filter(h => h.occurredAt >= s.context.createdAt).slice(-200).map(h => ({ date: localToday(s.context.timezone, h.occurredAt), state: h.type === "resumed" ? "active" : h.type })),
    invoices: s.invoices.filter((i): i is NonNullable<typeof i> => !!i && i.companyId === s.context.companyId).map(i => ({ id: i._id, number: i.invoiceNumber, state: i.status, cents: i.totalCents })),
    jobs: s.jobs.filter(j => j.companyId === s.context.companyId && j.recurringFinancialSource?.contextId === s.context._id).map(j => ({ id: j._id, date: j.scheduledDate, state: j.status })), amendments: s.amendments.filter(p => p.clientRelationshipId === s.context.clientRelationshipId && p.propertyId === s.context.propertyId && p.billingIntention && p._id !== s.context.proposalId).map(p => ({ id: p._id, title: p.title })),
    obligations: s.obligations.slice(0, 100).map(o => ({ id: o._id, name: o.name, cents: o.amountCents, period: o.period, state: o.state, jobId: o.jobId, invoiceId: o.activeInvoiceId })),
    history: s.history.map(h => ({ action: h.action, outcome: h.outcome, note: h.note, createdAt: h.createdAt })) };
} });
const actions = v.union(v.literal("draft_service"), v.literal("draft_month"), v.literal("retry_approval"), v.literal("void_rebill"),
  v.literal("reconcile_lifecycle"), v.literal("amend"), v.literal("restore_claims"), v.literal("rebind_job"), v.literal("hold"));
export const perform = mutation({ args: { ...auth, action: actions, operationKey: v.string(), expectedDigest: v.string(), confirmed: v.literal(true), note: v.string(),
  jobId: v.optional(v.id("jobs")), invoiceId: v.optional(v.id("invoices")), monthStart: v.optional(v.string()), proposalId: v.optional(v.id("proposals")), effectiveDate: v.optional(v.string()) },
  returns: outcome, handler: async (ctx, a) => {
    const s = await inspect(ctx, a), c = s.context;
    assertRecurringAdmission();
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(a.operationKey) || !a.note.trim() || a.note.length > 1000) throw Error("Confirmation and review note required");
    const prior = await ctx.db.query("recurringFinancialReviews").withIndex("by_companyId_contextId_operationKey", q => q.eq("companyId", c.companyId).eq("contextId", c._id).eq("operationKey", a.operationKey)).unique();
    const financeOnly = ["draft_service", "draft_month", "void_rebill", "hold"].includes(a.action);
    if (!financeOnly && (!can(s.actor, "canManageSchedule") || (c.commercialAccountId && !can(s.actor, "canManageBusinessConfiguration")))) throw Error("Schedule management permission required");
    if (["retry_approval", "restore_claims"].includes(a.action) && !can(s.actor, "canApproveForms")) throw Error("Completed work review permission required");
    if (a.action === "amend" && !can(s.actor, "canManageSalesAndCommercial")) throw Error("Sales permission required");
    const requestDigest = stablePricingFingerprint({ action: a.action, job: a.jobId, invoice: a.invoiceId, month: a.monthStart, proposal: a.proposalId, date: a.effectiveDate, note: a.note });
    if (prior) {
      if (prior.action !== a.action || prior.requestDigest !== requestDigest) throw Error("Operation key is already used");
      return { status: prior.outcome, reason: prior.reason, invoiceId: prior.invoiceId, versionId: prior.versionId };
    }
    if (a.expectedDigest !== s.digest) throw Error("Financial review changed. Reload and review again");
    let result: Infer<typeof outcome> = { status: "completed" };
    const hold = (reason: string) => { result = { status: "hold", reason }; };
    const job = a.jobId ? await ctx.db.get(a.jobId) : null;
    if (a.jobId && (!job || job.companyId !== c.companyId || job.recurringFinancialSource?.contextId !== c._id)) throw Error("Access denied");
    if (job) await requireJobFinancialSettlement(ctx, job);
    if (s.versions.length > 100) hold("Too many contract versions for bounded reconciliation; retain HOLD for support review");
    else if (a.action === "hold") hold(a.note.trim());
    else if (a.action === "draft_service" || a.action === "retry_approval") {
      if (!job) throw Error("Select an approved billable service");
      const ids = await approveRecurringObligations(ctx, c.companyId, job._id);
      if (a.action === "draft_service") result.invoiceId = await allocateRecurringInvoice(ctx, c.companyId, ids);
    } else if (a.action === "draft_month") {
      if (!a.monthStart) throw Error("Select a closed calendar month");
      if (await restrictedOperations(ctx, c.companyId)) {
        const boundary = await restrictionBoundary(ctx, c.companyId), period = calendarMonth(a.monthStart);
        if (boundary === null || c.createdAt >= boundary || period.end > localToday(c.timezone, boundary) || s.versions.some(v => v.effectiveDate < period.end && v.acceptedAt >= boundary)) throw Error("Monthly settlement requires verified pre-restriction contract and closed-period evidence");
      } else await requireSubscriptionOperation(ctx, c.companyId, "new_operational_work");
      const ids = await claimMonthlyObligations(ctx, c.companyId, c._id, a.monthStart);
      if (ids.length) result.invoiceId = await allocateRecurringInvoice(ctx, c.companyId, ids);
      else result.reason = "No billable monthly obligation for the selected period under the accepted terms";
    } else if (a.action === "void_rebill") {
      const invoice = a.invoiceId ? await ctx.db.get(a.invoiceId) : null;
      if (!invoice || invoice.companyId !== c.companyId || invoice.recurringSource?.contextId !== c._id) throw Error("Access denied");
      await voidRecurringInvoice(ctx, c.companyId, invoice._id);
      result.invoiceId = await allocateRecurringInvoice(ctx, c.companyId, invoice.recurringSource.obligationIds);
    } else if (a.action === "rebind_job") {
      if (!job || job.status !== "scheduled" || (await ctx.db.query("recurringObligations").withIndex("by_companyId_jobId", q => q.eq("companyId", c.companyId).eq("jobId", job._id)).take(1)).length) hold("Only an unperformed, unclaimed occurrence can adopt applicable accepted terms");
      else { await ctx.db.patch(job._id, { recurringFinancialSource: undefined }); await bindRecurringJob(ctx, c.companyId, c._id, job._id); }
    } else if (a.action === "restore_claims") {
      if (!job || job.status !== "approved" || !job.completedAt || c.initialJobId && c.initialJobId !== job._id) hold("Initial entitlement must stay on the original approved service; unresolved correction remains on HOLD");
      else {
        const rows = s.obligations.filter(o => o.jobId === job._id);
        if (!rows.length || rows.some(o => o.activeInvoiceId || o.serviceDate !== localToday(c.timezone, job.completedAt!)) || s.obligations.length > 100) hold("Void unpaid allocations first; changed service-period or paid corrections require separate reconciliation");
        else {
          await ctx.db.patch(c._id, { status: c.transitions[c.transitions.length - 1].status, reviewReason: undefined });
          for (const o of rows) await ctx.db.patch(o._id, { state: "ready", reviewReason: undefined });
          await approveRecurringObligations(ctx, c.companyId, job._id);
        }
      }
    } else {
      const schedule = s.schedule, latest = s.versions[0], property = s.property;
      if (!schedule || schedule.companyId !== c.companyId || !property || !property.active || property.companyId !== c.companyId || property.clientRelationshipId !== c.clientRelationshipId || schedule.propertyId !== c.propertyId ||
          s.account && (s.account.status !== "active" && a.action !== "reconcile_lifecycle" || s.account.companyId !== c.companyId || s.account.clientRelationshipId !== c.clientRelationshipId) || !latest) hold("Reconcile the genuine customer/property/account/schedule in its existing workflow first");
      else if (a.action === "amend") {
        if (!a.proposalId || !a.effectiveDate) throw Error("Select a newly accepted proposal and prospective date");
        const proposal = await ctx.db.get(a.proposalId), issue = proposal?.responseIssueId ? await ctx.db.get(proposal.responseIssueId) : null;
        const next = issue?.content.financialContract;
        if (!next || next.frequency !== latest.contract.frequency && schedule.startDate !== a.effectiveDate) hold("A frequency amendment needs a matching prospective schedule start");
        else {
          await ctx.db.patch(c._id, { status: c.transitions[c.transitions.length - 1].status, reviewReason: undefined });
          result.versionId = await appendRecurringVersion(ctx, c.companyId, c._id, a.proposalId, a.effectiveDate);
        }
      } else {
        const expected = latest.contract.frequency === "monthly" ? "monthly" : "weekly";
        const frequencyMatches = "intervalWeeks" in schedule ? schedule.frequency === expected && (expected === "monthly" || schedule.intervalWeeks === (latest.contract.frequency === "biweekly" ? 2 : 1)) : schedule.frequency === latest.contract.frequency;
        const company = await ctx.db.get(c.companyId), issue = await ctx.db.get(latest.issueId);
        const recorded = (s.account?.lifecycleHistory ?? []).filter(h => h.occurredAt >= c.createdAt).map(h => ({ date: localToday(c.timezone, h.occurredAt), status: h.type === "resumed" ? "active" as const : h.type }));
        const missing = recorded.filter(h => !c.transitions.some(t => t.date === h.date && t.status === h.status));
        if (!frequencyMatches || company?.timezone !== c.timezone || ("timezone" in schedule && schedule.timezone !== c.timezone) || property.address.trim().toLowerCase() !== issue?.content.proposal.propertyAddress?.trim().toLowerCase() || latest.contract.timezone !== c.timezone || (missing.length === 0 && schedule.status !== c.transitions[c.transitions.length - 1].status) ||
            s.obligations.some(o => o.period === "initial" && o.state === "review_required") || c.reviewReason?.includes("initial") || c.reviewReason?.includes("same-day") || c.transitions.some((t, i) => i > 0 && t.date.slice(8) !== "01")) hold("Missing consent or ambiguous lifecycle/partial-period facts cannot be cleared by a review note");
        else if (missing.length) {
          const lastDate = c.transitions[c.transitions.length - 1].date;
          if (c.transitions.length + missing.length > 200 || missing.some((t, i) => t.date <= (i ? missing[i - 1].date : lastDate) || t.date > localToday(c.timezone)) || missing[missing.length - 1].status !== schedule.status || (s.account && s.account.status !== schedule.status)) hold("Conflicting recorded lifecycle facts remain on HOLD; do not invent missing transition dates");
          else {
            const last = missing[missing.length - 1];
            await ctx.db.patch(c._id, { transitions: [...c.transitions, ...missing], status: last.status, reviewReason: undefined, ...(last.status === "ended" ? { endDateExclusive: last.date } : {}) });
            if (missing.some(t => t.status !== "ended" && t.date.slice(8) !== "01")) hold("Recorded in-month pause/resume requires an explicit partial-period policy decision; future dates are not inferred");
          }
        } else await ctx.db.patch(c._id, { status: schedule.status, reviewReason: undefined });
      }
    }
    if (result.invoiceId) await ctx.db.patch(result.invoiceId, { recurringAdmissionVersion: 1 });
    if (result.status === "hold") await ctx.db.patch(c._id, { status: "review_required", reviewReason: result.reason });
    await ctx.db.insert("recurringFinancialReviews", { companyId: c.companyId, contextId: c._id, actorId: s.actor._id, operationKey: a.operationKey,
      requestDigest, action: a.action, note: a.note.trim(), beforeDigest: a.expectedDigest, outcome: result.status, reason: result.reason, invoiceId: result.invoiceId, versionId: result.versionId, createdAt: Date.now() });
    return result;
  } });

export const operationStatus = query({ args: { ...auth, operationKey: v.string() }, returns: v.union(outcome, v.null()), handler: async (ctx, a) => {
  const s = await inspect(ctx, a);
  const row = await ctx.db.query("recurringFinancialReviews").withIndex("by_companyId_contextId_operationKey", q => q.eq("companyId", s.context.companyId).eq("contextId", s.context._id).eq("operationKey", a.operationKey)).unique();
  return row ? { status: row.outcome, reason: row.reason, invoiceId: row.invoiceId, versionId: row.versionId } : null;
} });

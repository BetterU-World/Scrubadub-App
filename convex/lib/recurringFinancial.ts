import { assertRecurringInvoice } from "./recurringInvoiceInvariant";
export { assertRecurringInvoice } from "./recurringInvoiceInvariant";
import { nextInvoiceNumber } from "../mutations/invoices";
/** Server-only implementation primitives. No public/internal Convex endpoint admits this lifecycle.
 * Isolated convex-test transactions exercise these helpers; 04C must approve admission separately.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { acceptedProposalIssue } from "./acceptedProposalIssue";
import { validateRecurringContract, type RecurringFinancialContract } from "./recurringFinancialContract";
import { requireOwnerOrManagerCapability } from "./sessionAuth";
import { hasOwnerOrManagerPermission } from "./auth";
import { requireSubscriptionOperation } from "./subscriptionOperations";
import { requireActiveSubscription } from "./subscriptionGating";
import { civilDate, localToday } from "./residentialDates";
import { stablePricingFingerprint } from "./estimateProposalTransfer";
import { calculateInvoiceTotals } from "./invoiceAddOnLineItems";

function commercialDuration(start?: string, end?: string) {
  if (!start || !end) review("commercial service time/duration required");
  const minutes = (s: string) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) review("invalid service time"); const [h, m] = s.split(":").map(Number); return h * 60 + m; };
  const duration = minutes(end) - minutes(start);
  if (duration <= 0) review("commercial duration");
  return duration;
}
type Ctx = Pick<QueryCtx, "db">;
type ActivationInput = { userId: Id<"users">; sessionToken: string; proposalId: Id<"proposals">;
  scheduleId: Id<"residentialSchedules"> | Id<"commercialSchedules">; kind: "residential" | "commercial"; startDate: string };
function review(reason: string): never { throw Error(`Recurring review required: ${reason}`); }
const normalized = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
async function contextFor(ctx: Ctx, companyId: Id<"companies">, id: Id<"recurringServiceContexts">) {
  const c = await ctx.db.get(id);
  if (!c || c.companyId !== companyId) throw Error("Access denied");
  if (c.status === "review_required") review(c.reviewReason ?? "context");
  if (c.commercialAccountId) {
    const account = await ctx.db.get(c.commercialAccountId);
    if (!account || account.companyId !== companyId || account.clientRelationshipId !== c.clientRelationshipId || (account.status !== "active" && !(account.status === c.status && c.transitions[c.transitions.length - 1].status === account.status))) {
      review("commercial account lifecycle requires reconciliation");
    }
    const history = (account.lifecycleHistory ?? []).filter(h => h.occurredAt >= c.createdAt);
    if (history.length > 200 || history.some(h => !c.transitions.some(t => t.date === localToday(c.timezone, h.occurredAt) && t.status === (h.type === "resumed" ? "active" : h.type)))) review("commercial account lifecycle requires reconciliation");
    if (account.status !== "active" && !history.some(h => h.type === account.status && localToday(c.timezone, h.occurredAt) === c.transitions[c.transitions.length - 1].date)) review("commercial account lifecycle requires reconciliation");
  }
  return c;
}
async function versionFor(ctx: Ctx, c: Doc<"recurringServiceContexts">, date: string) {
  civilDate(date);
  const v = await ctx.db.query("recurringContractVersions").withIndex("by_contextId_effectiveDate",
    q => q.eq("contextId", c._id).lte("effectiveDate", date)).order("desc").first();
  if (!v || v.companyId !== c.companyId) review("missing contract version");
  validateRecurringContract(v.contract);
  if (v.contract.timezone !== c.timezone) review("billing timezone changed");
  return v;
}
function activeOn(c: Doc<"recurringServiceContexts">, date: string) {
  if (date < c.startDate || c.endDateExclusive && date >= c.endDateExclusive) return false;
  return [...c.transitions].reverse().find(t => t.date <= date)?.status === "active";
}
async function acceptedTerms(ctx: Ctx, companyId: Id<"companies">, proposalId: Id<"proposals">) {
  const p = await ctx.db.get(proposalId);
  if (!p || p.companyId !== companyId) throw Error("Access denied");
  const { issue, customer } = await acceptedProposalIssue(ctx, p);
  const contract = issue.content.financialContract;
  if (!contract) review("historical billing intention is unknown");
  validateRecurringContract(contract);
  if (issue.content.proposal.serviceFrequency !== contract.frequency || !issue.content.proposal.scopeOfWork?.trim()) review("inconsistent accepted scope/frequency");
  return { p, issue, customer, contract };
}

/** An existing canonical schedule is an explicit, reviewable association, never a fake request. */
export async function planRecurringActivation(ctx: QueryCtx | MutationCtx, a: ActivationInput) {
  const actor = await requireOwnerOrManagerCapability(ctx, a.sessionToken, a.userId, "canManageSalesAndCommercial");
  if (!hasOwnerOrManagerPermission(actor, "canManageSchedule") || !hasOwnerOrManagerPermission(actor, "canCreateJobs") ||
      a.kind === "commercial" && !hasOwnerOrManagerPermission(actor, "canManageBusinessConfiguration")) throw Error("Operational permission required");
  civilDate(a.startDate);
  const companyId = actor.companyId!;
  await requireSubscriptionOperation(ctx, companyId, "new_operational_work");
  await requireActiveSubscription(ctx, companyId);
  const { p, issue, customer, contract } = await acceptedTerms(ctx, companyId, a.proposalId);
  if (a.kind === "commercial" ? p.serviceType !== "commercial" : p.serviceType !== "residential") review("service classification");
  const schedule = a.kind === "residential" ? await ctx.db.get(a.scheduleId as Id<"residentialSchedules">) : await ctx.db.get(a.scheduleId as Id<"commercialSchedules">);
  const property = schedule?.propertyId ? await ctx.db.get(schedule.propertyId) : null;
  const company = await ctx.db.get(companyId);
  if (!schedule || schedule.companyId !== companyId || schedule.status !== "active" ||
      !property || property.companyId !== companyId || !property.active || property.clientRelationshipId !== customer._id ||
      p.propertyId && p.propertyId !== property._id || normalized(property.address) !== normalized(issue.content.proposal.propertyAddress ?? "") ||
      company?.timezone !== contract.timezone || a.startDate < localToday(contract.timezone) || schedule.startDate !== a.startDate) review("schedule/customer/property/timezone");
  const residential = a.kind === "residential" ? schedule as Doc<"residentialSchedules"> : null;
  const commercial = a.kind === "commercial" ? schedule as Doc<"commercialSchedules"> : null;
  if (residential && (residential.clientRelationshipId !== customer._id || residential.timezone !== contract.timezone ||
      (contract.frequency === "weekly" ? residential.frequency !== "weekly" || residential.intervalWeeks !== 1 :
       contract.frequency === "biweekly" ? residential.frequency !== "weekly" || residential.intervalWeeks !== 2 :
       contract.frequency === "monthly" ? residential.frequency !== "monthly" : true))) review("incompatible service frequency");
  let account: Doc<"commercialAccounts"> | null = null;
  if (commercial) {
    account = await ctx.db.get(commercial.commercialAccountId);
    // Fixed-monthly account billing must never be silently converted to per-service billing.
    if (!account || account.companyId !== companyId || account.clientRelationshipId !== customer._id || account.status !== "active" ||
        account.contractAmountCents || commercial.frequency !== contract.frequency) review("commercial billing/frequency compatibility");
  }
  const agreement = account?.serviceAgreementId ? await ctx.db.get(account.serviceAgreementId) : null;
  if (account?.serviceAgreementId && (!agreement || agreement.companyId !== companyId || agreement.clientRelationshipId !== customer._id || agreement.acceptedServiceSnapshot?.proposalIssueId !== issue._id)) review("agreement compatibility");
  const prior = await ctx.db.query("recurringServiceContexts").withIndex("by_companyId_acceptedIssueId",
    q => q.eq("companyId", companyId).eq("acceptedIssueId", issue._id)).unique();
  const receipt = await ctx.db.query("proposalActivations").withIndex("by_companyId_issueId_intent",
    q => q.eq("companyId", companyId).eq("issueId", issue._id).eq("intent", "recurring")).unique();
  if (!!prior !== !!receipt || receipt && receipt.result.recurringContextId !== prior?._id) review("incomplete activation receipt");
  if (schedule.recurringServiceContextId && schedule.recurringServiceContextId !== prior?._id) review("schedule already associated");
  if (prior && (prior.propertyId !== property._id || (residential ? prior.residentialScheduleId !== schedule._id : prior.commercialScheduleId !== schedule._id))) review("activation conflict");
  // Existing generated jobs require deliberate historical adoption; no backfill or financial inference.
  if (!prior) {
    const jobs = residential ? await ctx.db.query("jobs").withIndex("by_residentialScheduleId_scheduledDate", q => q.eq("residentialScheduleId", residential._id)).take(1) :
      await ctx.db.query("jobs").withIndex("by_commercialSchedule", q => q.eq("commercialScheduleId", commercial!._id)).take(1);
    if (jobs.length) review("ambiguous historical adoption");
  }
  const summary = { issueId: issue._id, customer: issue.content.clientName, propertyId: property._id,
    address: issue.content.proposal.propertyAddress, scope: issue.content.proposal.scopeOfWork,
    frequency: contract.frequency, contract, startDate: a.startDate, startTime: residential?.startTime ?? commercial?.defaultStartTime,
    durationMinutes: residential?.durationMinutes ?? commercialDuration(commercial?.defaultStartTime, commercial?.defaultDueTime), timezone: contract.timezone, accountId: account?._id,
    existingContextId: prior?._id, agreementId: agreement?._id, scheduleId: schedule._id };
  return { actor, p, issue, customer, property, schedule, contract, summary,
    digest: stablePricingFingerprint({ summary, updatedAt: schedule.updatedAt, proposalRevision: p.updatedAt }) };
}
export async function commitRecurringActivation(ctx: MutationCtx, a: ActivationInput & { confirmed: boolean; expectedDigest: string }) {
  const plan = await planRecurringActivation(ctx, a);
  if (!a.confirmed || a.expectedDigest !== plan.digest) review("confirm current review");
  if (plan.summary.existingContextId) return plan.summary.existingContextId;
  const id = await ctx.db.insert("recurringServiceContexts", {
    companyId: plan.p.companyId, proposalId: plan.p._id, acceptedIssueId: plan.issue._id,
    clientRelationshipId: plan.customer._id, propertyId: plan.property._id,
    ...(a.kind === "residential" ? { residentialScheduleId: a.scheduleId as Id<"residentialSchedules"> } :
      { commercialScheduleId: a.scheduleId as Id<"commercialSchedules">, commercialAccountId: plan.summary.accountId }),
    agreementId: plan.summary.agreementId,
    timezone: plan.contract.timezone, startDate: a.startDate, status: "active",
    transitions: [{ date: a.startDate, status: "active" }], createdAt: Date.now(), createdBy: plan.actor._id,
  });
  await ctx.db.insert("recurringContractVersions", { companyId: plan.p.companyId, contextId: id, issueId: plan.issue._id,
    proposalId: plan.p._id, effectiveDate: a.startDate, contract: plan.contract, publicScope: plan.issue.content.proposal.scopeOfWork!,
    acceptedAt: plan.p.acceptedAt!, createdAt: Date.now() });
  await ctx.db.insert("proposalActivations", { companyId: plan.p.companyId, proposalId: plan.p._id, issueId: plan.issue._id,
    intent: "recurring", actorId: plan.actor._id, createdAt: Date.now(), result: { recurringContextId: id, propertyId: plan.property._id,
      ...(a.kind === "residential" ? { residentialScheduleId: a.scheduleId as Id<"residentialSchedules"> } : { commercialScheduleId: a.scheduleId as Id<"commercialSchedules"> }) } });
  await ctx.db.patch(plan.schedule._id, { recurringServiceContextId: id });
  return id;
}

/** Called at generation: preserves original occurrence identity through later moves. */
export async function bindRecurringJob(ctx: MutationCtx, companyId: Id<"companies">, contextId: Id<"recurringServiceContexts">, jobId: Id<"jobs">) {
  const c = await contextFor(ctx, companyId, contextId), j = await ctx.db.get(jobId);
  if (!j || j.companyId !== companyId || j.propertyId !== c.propertyId || j.clientRelationshipId !== c.clientRelationshipId ||
      j.status !== "scheduled" || j.recurringFinancialSource) review("job binding");
  let occurrenceKey: string;
  if (c.residentialScheduleId) {
    const o = j.residentialOccurrenceId ? await ctx.db.get(j.residentialOccurrenceId) : null;
    if (!o || o.companyId !== companyId || o.scheduleId !== c.residentialScheduleId || o.jobId && o.jobId !== jobId || o.status === "cancelled") review("residential occurrence");
    occurrenceKey = `residential:${o._id}`;
  } else {
    const o = j.commercialOccurrenceId ? await ctx.db.get(j.commercialOccurrenceId) : null;
    if (!o || o.companyId !== companyId || o.scheduleId !== c.commercialScheduleId || o.jobId !== jobId || o.status === "cancelled") review("commercial occurrence");
    occurrenceKey = `commercial:${o._id}`;
  }
  if (!activeOn(c, j.scheduledDate)) review("service inactive");
  const version = await versionFor(ctx, c, j.scheduledDate);
  const issue = await ctx.db.get(version.issueId);
  if (!issue || issue.companyId !== companyId || !issue.content.proposal.propertyAddress) review("accepted job presentation");
  await ctx.db.patch(jobId, { sourceProposalId: version.proposalId,
    acceptedServiceSnapshot: { proposalIssueId: version.issueId, customerName: issue.content.clientName, propertyAddress: issue.content.proposal.propertyAddress,
      publicScope: version.publicScope, pricingBasis: "per_service" }, recurringFinancialSource: {
    contract: version.contract,
    contextId, versionId: version._id, issueId: version.issueId, publicScope: version.publicScope, occurrenceKey } });
}

async function claim(ctx: MutationCtx, c: Doc<"recurringServiceContexts">, version: Doc<"recurringContractVersions">,
  line: RecurringFinancialContract["lines"][number], key: string,
  extra: { jobId?: Id<"jobs">; occurrenceKey?: string; serviceDate?: string; periodStart?: string; periodEndExclusive?: string }) {
  const old = await ctx.db.query("recurringObligations").withIndex("by_companyId_contextId_key",
    q => q.eq("companyId", c.companyId).eq("contextId", c._id).eq("key", key)).unique();
  if (old) {
    if (old.amountCents !== line.amountCents || old.issueId !== version.issueId || old.jobId !== extra.jobId || old.state === "review_required") review("conflicting obligation");
    return old._id;
  }
  return ctx.db.insert("recurringObligations", { companyId: c.companyId, contextId: c._id, versionId: version._id,
    issueId: version.issueId, key, lineId: line.lineId, name: line.name, period: line.period,
    amountCents: line.amountCents, currency: "usd", ...extra, state: "ready", createdAt: Date.now() });
}
/** Invoke inside the successful billable-approval transaction, never on generation/completion alone. */
export async function approveRecurringObligations(ctx: MutationCtx, companyId: Id<"companies">, jobId: Id<"jobs">) {
  const j = await ctx.db.get(jobId);
  if (!j || j.companyId !== companyId) throw Error("Access denied");
  const source = j.recurringFinancialSource;
  if (!source) return [];
  if (j.status !== "approved" || !j.completedAt || !j.approvedAt) review("approved billable completion required");
  const c = await contextFor(ctx, companyId, source.contextId);
  if (j.propertyId !== c.propertyId || j.clientRelationshipId !== c.clientRelationshipId ||
      (c.residentialScheduleId ? j.residentialScheduleId !== c.residentialScheduleId : j.commercialScheduleId !== c.commercialScheduleId)) review("job/service context compatibility");
  const date = localToday(c.timezone, j.completedAt);
  if (!activeOn(c, date)) review("completion during inactive service");
  const v = await ctx.db.get(source.versionId);
  if (!v || v.companyId !== companyId || v.contextId !== c._id || v.issueId !== source.issueId || v.publicScope !== source.publicScope) review("accepted provenance");
  validateRecurringContract(v.contract);
  if (stablePricingFingerprint(source.contract) !== stablePricingFingerprint(v.contract)) review("job contract snapshot mismatch");
  // A move across a consent-backed amendment boundary needs an explicit prospective decision.
  if ((await versionFor(ctx, c, date))._id !== v._id) review("completion crosses contract version");
  if (j.residentialOccurrenceId) {
    const o = await ctx.db.get(j.residentialOccurrenceId);
    if (!o || o.companyId !== companyId || o.scheduleId !== c.residentialScheduleId || o.jobId !== j._id || o.status === "cancelled" || source.occurrenceKey !== `residential:${o._id}`) review("cancelled or inconsistent occurrence");
  } else {
    const o = j.commercialOccurrenceId ? await ctx.db.get(j.commercialOccurrenceId) : null;
    if (!o || o.companyId !== companyId || o.scheduleId !== c.commercialScheduleId || o.jobId !== j._id || o.status === "cancelled" || source.occurrenceKey !== `commercial:${o._id}`) review("cancelled or inconsistent occurrence");
  }
  // This read+write on one context serializes concurrent first approvals under Convex OCC.
  const first = !c.initialJobId || c.initialJobId === j._id;
  if (!c.initialJobId) await ctx.db.patch(c._id, { initialJobId: j._id });
  const ids: Id<"recurringObligations">[] = [];
  for (const l of v.contract.lines) if (l.period === "per_service" || l.period === "initial" && first) {
    ids.push(await claim(ctx, c, v, l, l.period === "initial" ? `initial:${l.lineId}` : `service:${source.occurrenceKey}:${l.lineId}`,
      { jobId, occurrenceKey: source.occurrenceKey, serviceDate: date }));
  }
  return ids;
}

export function calendarMonth(start: string) {
  const d = civilDate(start);
  if (d.getUTCDate() !== 1) review("calendar month must start on day one");
  d.setUTCMonth(d.getUTCMonth() + 1);
  return { start, end: d.toISOString().slice(0, 10) };
}
/** Separate, calendar-month arrears: no job count, artificial job, or proration. */
export async function claimMonthlyObligations(ctx: MutationCtx, companyId: Id<"companies">, contextId: Id<"recurringServiceContexts">, monthStart: string, now = Date.now()) {
  const c = await contextFor(ctx, companyId, contextId), { start, end } = calendarMonth(monthStart);
  const property = await ctx.db.get(c.propertyId), customer = await ctx.db.get(c.clientRelationshipId);
  if (!property?.active || property.companyId !== companyId || property.clientRelationshipId !== c.clientRelationshipId || !customer || customer.companyId !== companyId || customer.status !== "active") review("monthly customer/property lifecycle requires review");
  if (localToday(c.timezone, now) < end) review("month has not closed");
  if (end <= c.startDate || c.endDateExclusive && start >= c.endDateExclusive) return [];
  const effective = start < c.startDate ? c.startDate : start;
  const v = await versionFor(ctx, c, effective);
  const changes = await ctx.db.query("recurringContractVersions").withIndex("by_contextId_effectiveDate",
    q => q.eq("contextId", c._id).gt("effectiveDate", effective).lt("effectiveDate", end)).take(1);
  if (changes.length) review("contract change inside monthly period");
  const transitions = c.transitions.filter(t => t.date > effective && t.date < end && !(t.status === "ended" && t.date === c.endDateExclusive));
  if (transitions.length) review("pause/resume/termination inside monthly period");
  if (!activeOn(c, effective)) return [];
  const firstPartial = c.startDate > start, finalPartial = !!c.endDateExclusive && c.endDateExclusive < end;
  if (firstPartial && v.contract.firstPartialPeriod === "omit" || finalPartial && v.contract.finalPartialPeriod === "omit") return [];
  const ids: Id<"recurringObligations">[] = [];
  for (const l of v.contract.lines) if (l.period === "monthly") ids.push(await claim(ctx, c, v, l, `monthly:${l.lineId}:${start}`,
    { periodStart: start, periodEndExclusive: end }));
  return ids;
}

/** Operational transitions cannot rewrite periods that have already started. */
export async function transitionRecurringContext(ctx: MutationCtx, companyId: Id<"companies">, contextId: Id<"recurringServiceContexts">,
  date: string, status: "active" | "paused" | "ended", now = Date.now()) {
  const c = await contextFor(ctx, companyId, contextId); civilDate(date);
  if (c.status === "ended" || date < localToday(c.timezone, now) || date <= c.transitions[c.transitions.length - 1].date || c.transitions.length >= 200) review("ambiguous lifecycle transition");
  await ctx.db.patch(c._id, { status, transitions: [...c.transitions, { date, status }], ...(status === "ended" ? { endDateExclusive: date } : {}) });
}

/** Scheduling remains operational; financial uncertainty becomes an explicit hold, never inferred consent. */
export async function reviewRecurringScheduleChange(ctx: MutationCtx, companyId: Id<"companies">,
  contextId: Id<"recurringServiceContexts"> | undefined, reason: string) {
  if (!contextId) return;
  const c = await ctx.db.get(contextId);
  if (!c || c.companyId !== companyId) throw Error("Access denied");
  await ctx.db.patch(c._id, { status: "review_required", reviewReason: reason });
}
export async function syncRecurringScheduleStatus(ctx: MutationCtx, companyId: Id<"companies">,
  contextId: Id<"recurringServiceContexts"> | undefined, status: "active" | "paused" | "ended") {
  if (!contextId) return;
  const c = await ctx.db.get(contextId);
  if (!c || c.companyId !== companyId) throw Error("Access denied");
  if (c.status === "review_required") return;
  if (c.status === status) return;
  const date = localToday(c.timezone);
  if (date <= c.transitions[c.transitions.length - 1].date) {
    await reviewRecurringScheduleChange(ctx, companyId, contextId, "same-day lifecycle facts require reconciliation");
    return;
  }
  await transitionRecurringContext(ctx, companyId, contextId, date, status);
}

/** Future accepted issues only. Stable line identity cannot change financial period or reset initial entitlement. */
export async function appendRecurringVersion(ctx: MutationCtx, companyId: Id<"companies">, contextId: Id<"recurringServiceContexts">,
  proposalId: Id<"proposals">, effectiveDate: string, now = Date.now()) {
  const c = await contextFor(ctx, companyId, contextId), a = await acceptedTerms(ctx, companyId, proposalId);
  civilDate(effectiveDate);
  if (effectiveDate <= localToday(c.timezone, now) || a.contract.timezone !== c.timezone || a.customer._id !== c.clientRelationshipId ||
      a.p.propertyId && a.p.propertyId !== c.propertyId || normalized(a.issue.content.proposal.propertyAddress ?? "") !== normalized((await ctx.db.get(c.propertyId))!.address)) review("prospective amendment compatibility");
  const latest = await ctx.db.query("recurringContractVersions").withIndex("by_contextId_effectiveDate", q => q.eq("contextId", c._id)).order("desc").first();
  if (!latest || effectiveDate <= latest.effectiveDate || a.issue._id === latest.issueId) review("overlapping amendment");
  const initialBefore = latest.contract.lines.filter(l => l.period === "initial"), initialAfter = a.contract.lines.filter(l => l.period === "initial");
  if (stablePricingFingerprint(initialBefore) !== stablePricingFingerprint(initialAfter)) review("initial-service amendment requires reconciliation");
  for (const line of a.contract.lines) if (latest.contract.lines.some(l => l.lineId === line.lineId && l.period !== line.period)) review("line period changed");
  return ctx.db.insert("recurringContractVersions", { companyId, contextId, issueId: a.issue._id, proposalId,
    contract: a.contract, publicScope: a.issue.content.proposal.scopeOfWork!, effectiveDate, acceptedAt: a.p.acceptedAt!, createdAt: now });
}

/** A new, strictly gated canonical invoice origin. This never issues or initiates payment. */
export async function allocateRecurringInvoice(ctx: MutationCtx, companyId: Id<"companies">, ids: Id<"recurringObligations">[], now = Date.now()) {
  if (!ids.length || ids.length > 21 || new Set(ids).size !== ids.length) review("invalid allocation selection");
  const obligations = await Promise.all(ids.map(id => ctx.db.get(id)));
  if (obligations.some(o => !o || o.companyId !== companyId || o.state === "review_required")) throw Error("Access denied or review required");
  const rows = obligations as Doc<"recurringObligations">[], c = await contextFor(ctx, companyId, rows[0].contextId);
  const monthly = rows[0].period === "monthly";
  if (rows.some(o => o.contextId !== c._id || (o.period === "monthly") !== monthly ||
      (monthly ? o.periodStart !== rows[0].periodStart : o.jobId !== rows[0].jobId))) review("consolidation is unsupported");
  const expected = rows[0].period === "monthly" ? await claimMonthlyObligations(ctx, companyId, c._id, rows[0].periodStart!, now) :
    await approveRecurringObligations(ctx, companyId, rows[0].jobId!);
  if (stablePricingFingerprint([...expected].sort()) !== stablePricingFingerprint([...ids].sort())) review("all charge lines must be allocated together");
  const existing = new Set(rows.map(o => o.activeInvoiceId));
  if (existing.size === 1 && rows[0].activeInvoiceId) {
    const invoice = await ctx.db.get(rows[0].activeInvoiceId);
    if (!invoice || invoice.companyId !== companyId || invoice.status === "void") review("incompatible invoice allocation");
    assertRecurringInvoice(invoice);
    if (rows.some(o => o.state !== "allocated") || stablePricingFingerprint([...invoice.recurringSource!.obligationIds].sort()) !== stablePricingFingerprint([...ids].sort())) review("incompatible existing invoice allocation");
    return invoice._id;
  }
  if (rows.some(o => o.state !== "ready" || o.activeInvoiceId)) review("duplicate invoice allocation");
  const customer = await ctx.db.get(c.clientRelationshipId), property = await ctx.db.get(c.propertyId);
  if (!customer || customer.companyId !== companyId || customer.status !== "active" || !property || property.companyId !== companyId) review("invoice customer");
  const lines = rows.map(o => ({ obligationId: o._id, lineId: o.lineId, name: o.name, amountCents: o.amountCents, issueId: o.issueId, versionId: o.versionId }));
  const totals = calculateInvoiceTotals(rows.filter(o => o.lineId === "base").reduce((a, o) => a + o.amountCents, 0), rows.filter(o => o.lineId !== "base").map(o => ({ lineTotalCents: o.amountCents } as any)), 0);
  const accepted = await ctx.db.get(rows[0].issueId);
  const version = await ctx.db.get(rows[0].versionId);
  if (!accepted || accepted.companyId !== companyId || !version || !accepted.content.proposal.propertyAddress) review("invoice accepted source");
  const invoice = { companyId, invoiceType: "recurring" as const, clientRelationshipId: customer._id,
    recurringSource: { contextId: c._id, kind: monthly ? "monthly" as const : "service" as const, obligationIds: ids, lines,
      billingTimezone: c.timezone, publicScope: version.publicScope, propertyAddress: accepted.content.proposal.propertyAddress,
      ...(monthly ? { periodStart: rows[0].periodStart, periodEndExclusive: rows[0].periodEndExclusive } : { serviceDate: rows[0].serviceDate }) },
    billToSnapshot: { displayName: accepted.content.clientName, email: customer.email },
    paymentDueDays: 30,
    title: monthly ? "Monthly service charge" : "Service invoice", invoiceNumber: await nextInvoiceNumber(ctx, companyId),
    status: "draft" as const, ...totals, jobIds: monthly ? [] : [rows[0].jobId!], createdAt: now, updatedAt: now };
  assertRecurringInvoice(invoice);
  const invoiceId = await ctx.db.insert("invoices", invoice);
  for (const o of rows) {
    await ctx.db.patch(o._id, { state: "allocated", activeInvoiceId: invoiceId });
    await ctx.db.insert("recurringInvoiceAllocations", { companyId, obligationId: o._id, invoiceId, state: "active", createdAt: now });
  }
  return invoiceId;
}
/** Only unpaid draft/issued invoices; release allocations, never the underlying obligation or initial claim. */
export async function voidRecurringInvoice(ctx: MutationCtx, companyId: Id<"companies">, invoiceId: Id<"invoices">) {
  const invoice = await ctx.db.get(invoiceId);
  if (!invoice || invoice.companyId !== companyId) throw Error("Access denied");
  if (invoice.status === "paid" || invoice.paidAt || invoice.canonicalPaymentAttemptId || invoice.stripePaymentIntentId) review("paid/settlement immutable");
  assertRecurringInvoice(invoice);
  const attempts = await ctx.db.query("invoicePaymentAttempts").withIndex("by_invoiceId", q => q.eq("invoiceId", invoiceId)).take(1);
  if (attempts.length) review("payment attempt requires reconciliation");
  const allocations = await ctx.db.query("recurringInvoiceAllocations").withIndex("by_invoiceId", q => q.eq("invoiceId", invoiceId)).take(22);
  if (invoice.status === "void") return;
  if (allocations.length !== invoice.recurringSource!.obligationIds.length || allocations.some(a => !invoice.recurringSource!.obligationIds.includes(a.obligationId)) || new Set(allocations.map(a => a.obligationId)).size !== allocations.length) review("incompatible existing allocations");
  for (const a of allocations) {
    const o = await ctx.db.get(a.obligationId);
    if (a.companyId !== companyId || a.state !== "active" || !o || o.companyId !== companyId || o.contextId !== invoice.recurringSource!.contextId || o.activeInvoiceId !== invoiceId || !["allocated", "review_required"].includes(o.state)) review("incompatible existing allocations");
    await ctx.db.patch(o._id, { state: o.state === "review_required" ? "review_required" : "ready", activeInvoiceId: undefined });
    await ctx.db.patch(a._id, { state: "released", releasedAt: Date.now() });
  }
  await ctx.db.patch(invoiceId, { status: "void", voidedAt: Date.now(), updatedAt: Date.now() });
}
export async function flagRecurringCorrection(ctx: MutationCtx, companyId: Id<"companies">, jobId: Id<"jobs">) {
  const job = await ctx.db.get(jobId);
  if (!job || job.companyId !== companyId) throw Error("Access denied");
  if (!job.recurringFinancialSource) return;
  const c = await contextFor(ctx, companyId, job.recurringFinancialSource.contextId);
  const rows = await ctx.db.query("recurringObligations").withIndex("by_companyId_jobId", q => q.eq("companyId", companyId).eq("jobId", jobId)).take(22);
  for (const o of rows) await ctx.db.patch(o._id, { state: "review_required", reviewReason: "service correction" });
  if (c.initialJobId === jobId) await ctx.db.patch(c._id, { status: "review_required", reviewReason: "initial-service correction" });
}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { safeProposalPayload } from "../../proposalDeliveryInternal";
import { proposalIssueContent } from "../proposalIssueContent";
import { prepareRecurringContract, recurringBreakdown, validateRecurringContract, type BillingIntention } from "../recurringFinancialContract";
import { allocateRecurringInvoice, appendRecurringVersion, approveRecurringObligations, bindRecurringJob, calendarMonth,
  claimMonthlyObligations, commitRecurringActivation, flagRecurringCorrection, planRecurringActivation, transitionRecurringContext,
  voidRecurringInvoice } from "../recurringFinancial";
import { assertInvoiceInvariant } from "../invoiceModel";
const release = vi.hoisted(() => ({ approved: true }));
vi.mock("../recurringAdmission", async () => {
  const actual = await vi.importActual<typeof import("../recurringAdmission")>("../recurringAdmission");
  return { recurringReleaseApproved: () => release.approved && actual.recurringReleaseApproved(),
    assertRecurringAdmission: () => { if (!release.approved) throw Error("Recurring invoice admission is closed pending integrated approval"); actual.assertRecurringAdmission(); },
    assertRecurringReleaseClosed: (v: any) => { if ((v.billingIntention || v.recurringQuote || v.financialContract) && !release.approved) throw Error("Recurring admission is closed"); actual.assertRecurringReleaseClosed(v); } };
});
const modules = import.meta.glob("../../**/*.ts");
const now = Date.parse("2099-01-01T12:00:00Z");
beforeEach(() => {
  release.approved = true;
  vi.useFakeTimers(); vi.setSystemTime(now);
  vi.stubEnv("TOKEN_PEPPER", "recurring-tests");
  vi.stubEnv("APP_URL", "https://example.test");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("Unexpected external effect"); }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const extras = [
  { lineItemId: "extra", sourceType: "custom" as const, name: "Extra", pricingMethod: "flat" as const, unitPriceCents: 1500, billingCadence: "one_time" as const },
  { lineItemId: "initial", sourceType: "custom" as const, name: "Initial", pricingMethod: "flat" as const, unitPriceCents: 5000, billingCadence: "one_time" as const },
  { lineItemId: "monthly", sourceType: "custom" as const, name: "Monthly", pricingMethod: "flat" as const, unitPriceCents: 2500, billingCadence: "monthly" as const },
];
const billing: BillingIntention = { version: 1, basis: "per_service", baseCents: 15000, timezone: "America/New_York",
  serviceInvoiceTiming: "after_approval", monthlyInvoiceTiming: "calendar_month_arrears", firstPartialPeriod: "full", finalPartialPeriod: "omit",
  pause: "suspend_future_months", extras: [{ lineId: "extra", period: "per_service" }, { lineId: "initial", period: "initial" }, { lineId: "monthly", period: "monthly" }] };
async function setup(commercial = false, startDate = "2099-01-01") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Company", timezone: billing.timezone!, tier: "scrub_pro", subscriptionStatus: "active",
      subscriptionIdentityState: "verified", currentPeriodEnd: now + 365 * 86400000 });
    const userId = await ctx.db.insert("users", { companyId, role: "owner", status: "active", name: "Owner", email: "owner@example.test", passwordHash: "unused" });
    await ctx.db.insert("authSessions", { principalType: "staff", userId, tokenHash: await hashTokenForLookup("session"), version: 1,
      createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 });
    const customer = await ctx.db.insert("clientRelationships", { companyId, displayName: "Customer", clientType: commercial ? "commercial" : "residential", status: "active", createdAt: now, updatedAt: now });
    const propertyId = await ctx.db.insert("properties", { companyId, clientRelationshipId: customer, name: "Home", address: "1 Main",
      type: commercial ? "commercial" : "residential", active: true, amenities: [], accessInstructions: "PRIVATE" });
    const proposalId = await ctx.db.insert("proposals", { companyId, sourceKind: "independent", status: "draft", serviceType: commercial ? "commercial" : "residential",
      clientRelationshipId: customer, propertyId, clientName: "Customer", title: "Service", propertyAddress: "1 Main", scopeOfWork: "Accepted public scope",
      serviceFrequency: "weekly", addOnLineItems: extras, billingIntention: billing, createdByUserId: userId, createdAt: now, updatedAt: now });
    const p = (await ctx.db.get(proposalId))!;
    const content = proposalIssueContent(await safeProposalPayload(ctx, p));
    const issueId = await ctx.db.insert("proposalIssues", { companyId, proposalId, content, issueNumber: 1, preparedAt: now, issuedAt: now,
      tokenNonce: "nonce", tokenHash: "test", tokenCreatedAt: now });
    await ctx.db.patch(proposalId, { status: "accepted", publicationVersion: 1, responseIssueId: issueId, currentIssueId: issueId,
      acceptedAt: now, responseSource: "owner_reported", responseRecordedByUserId: userId });
    const accountId = commercial ? await ctx.db.insert("commercialAccounts", { companyId, clientRelationshipId: customer, clientName: "Account", status: "active", contractAmountCents: 0, createdAt: now, updatedAt: now }) : undefined;
    const scheduleId = commercial ? await ctx.db.insert("commercialSchedules", { companyId, commercialAccountId: accountId!, propertyId,
      title: "Weekly", status: "active", frequency: "weekly", daysOfWeek: [4], startDate, defaultStartTime: "09:00", defaultDueTime: "10:00", createdAt: now, updatedAt: now }) :
      await ctx.db.insert("residentialSchedules", { companyId, propertyId, clientRelationshipId: customer, type: "standard", frequency: "weekly", intervalWeeks: 1,
        daysOfWeek: [4], startDate, startTime: "09:00", durationMinutes: 60, cleanerIds: [], addOns: [], timezone: billing.timezone!,
        status: "active", revision: 1, createdBy: userId, updatedBy: userId, createdAt: now, updatedAt: now, nextGenerationAt: now });
    return { companyId, userId, customer, propertyId, proposalId, issueId, scheduleId, accountId };
  });
  const input = { userId: ids.userId, sessionToken: "session", proposalId: ids.proposalId, scheduleId: ids.scheduleId, kind: commercial ? "commercial" as const : "residential" as const, startDate };
  const plan = await t.run(ctx => planRecurringActivation(ctx, input));
  const contextId = await t.run(ctx => commitRecurringActivation(ctx, { ...input, confirmed: true, expectedDigest: plan.digest }));
  return { t, ...ids, input, contextId, commercial };
}
type S = Awaited<ReturnType<typeof setup>>;
async function job(s: S, date: string) {
  return s.t.run(async ctx => {
    const id = await ctx.db.insert("jobs", { companyId: s.companyId, clientRelationshipId: s.customer, propertyId: s.propertyId,
      cleanerIds: [], type: "standard", status: "scheduled", scheduledDate: date, durationMinutes: 60, reworkCount: 0,
      ...(s.commercial ? { commercialAccountId: s.accountId, commercialScheduleId: s.scheduleId as any } : { residentialScheduleId: s.scheduleId as any }) });
    if (s.commercial) {
      const o = await ctx.db.insert("commercialOccurrences", { companyId: s.companyId, scheduleId: s.scheduleId as any, originalDate: date, jobId: id, status: "generated", createdAt: now });
      await ctx.db.patch(id, { commercialOccurrenceId: o });
    } else {
      const o = await ctx.db.insert("residentialOccurrences", { companyId: s.companyId, scheduleId: s.scheduleId as any, originalDate: date,
        originalStartTime: "09:00", originalDurationMinutes: 60, timezone: billing.timezone!, scheduleRevision: 1, jobId: id, status: "generated", generatedAt: now });
      await ctx.db.patch(id, { residentialOccurrenceId: o, originalOccurrenceDate: date });
    }
    await bindRecurringJob(ctx, s.companyId, s.contextId, id);
    return id;
  });
}
async function approve(s: S, id: Awaited<ReturnType<typeof job>>, date: string) {
  return s.t.run(async ctx => {
    await ctx.db.patch(id, { status: "approved", completedAt: Date.parse(date + "T17:00:00Z"), approvedAt: now });
    return approveRecurringObligations(ctx, s.companyId, id);
  });
}
async function sum(s: S, ids: any[]) { return s.t.run(async ctx => (await Promise.all(ids.map(id => ctx.db.get(id)))).reduce((a, o: any) => a + o.amountCents, 0)); }

describe("recurring financial contract and obligation mechanics (isolated; release closed)", () => {
  it("retains exact $215/$165/$25, $735 first month and $685 subsequent month", async () => {
    const s = await setup(); const amounts = [];
    for (const d of ["2099-01-01", "2099-01-08", "2099-01-15", "2099-01-22"]) amounts.push(await sum(s, await approve(s, await job(s, d), d)));
    expect(amounts).toEqual([21500, 16500, 16500, 16500]);
    const monthly = await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T05:00:00Z")));
    expect(await sum(s, monthly)).toBe(2500); expect(amounts.reduce((a, b) => a + b, 0) + await sum(s, monthly)).toBe(73500);
    let later = 0;
    for (const d of ["2099-02-01", "2099-02-08", "2099-02-15", "2099-02-22"]) later += await sum(s, await approve(s, await job(s, d), d));
    expect(later + await sum(s, await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-02-01", Date.parse("2099-03-01T05:00:00Z"))))).toBe(68500);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("requires explicit billing answers while preserving incomplete drafts", () => {
    expect(prepareRecurringContract({ billingIntention: { version: 1, basis: "per_service", extras: [] } }).missing).toContain("serviceTiming");
    const c = prepareRecurringContract({ billingIntention: billing, serviceFrequency: "weekly", addOnLineItems: extras }).contract!;
    expect(recurringBreakdown(c)).toEqual({ first: 21500, subsequent: 16500, initial: 5000, monthly: 2500 });
    expect(() => validateRecurringContract({ ...c, version: 9 as any })).toThrow("Unsupported");
    expect(() => validateRecurringContract({ ...c, lines: [...c.lines, c.lines[0]] })).toThrow("identity");
  });
  it("replays semantic activation across actors and creates no request or invoice", async () => {
    const s = await setup(); const plan = await s.t.run(ctx => planRecurringActivation(ctx, s.input));
    expect(await s.t.run(ctx => commitRecurringActivation(ctx, { ...s.input, confirmed: true, expectedDigest: plan.digest }))).toBe(s.contextId);
    const counts = await s.t.run(async ctx => [await ctx.db.query("clientRequests").collect(), await ctx.db.query("invoices").collect(), await ctx.db.query("recurringServiceContexts").collect()]);
    expect(counts.map(c => c.length)).toEqual([0, 0, 1]);
    expect(plan.summary).toMatchObject({ scope: "Accepted public scope", startTime: "09:00", durationMinutes: 60, frequency: "weekly" });
  });
  it("uses immutable issue terms after editable proposal/catalog changes", async () => {
    const s = await setup(); await s.t.run(ctx => ctx.db.patch(s.proposalId, { billingIntention: { ...billing, baseCents: 99999 }, addOnLineItems: [], scopeOfWork: "PRIVATE EDIT" }));
    const id = await job(s, "2099-01-01"); expect(await sum(s, await approve(s, id, "2099-01-01"))).toBe(21500);
    expect((await s.t.run(ctx => ctx.db.get(id)))?.recurringFinancialSource?.publicScope).toBe("Accepted public scope");
  });
  it.each([false, true])("preserves %s occurrence identity on reschedule and reapproval", async commercial => {
    const s = await setup(commercial); const id = await job(s, "2099-01-01"), original = (await s.t.run(ctx => ctx.db.get(id)))!.recurringFinancialSource!.occurrenceKey;
    await s.t.run(ctx => ctx.db.patch(id, { scheduledDate: "2099-01-03" }));
    const a = await approve(s, id, "2099-01-03"), b = await approve(s, id, "2099-01-03");
    expect(b).toEqual(a); expect(await sum(s, a)).toBe(21500);
    expect((await s.t.run(ctx => ctx.db.get(id)))!.recurringFinancialSource!.occurrenceKey).toBe(original);
  });
  it("does not consume initial eligibility on cancelled/skipped generation", async () => {
    const s = await setup(); const first = await job(s, "2099-01-01"); await s.t.run(ctx => ctx.db.patch(first, { status: "cancelled" }));
    await expect(s.t.run(ctx => approveRecurringObligations(ctx, s.companyId, first))).rejects.toThrow("approved billable");
    expect(await sum(s, await approve(s, await job(s, "2099-01-08"), "2099-01-08"))).toBe(21500);
  });
  it("serializes concurrent first approvals; late earlier approval never moves surcharge", async () => {
    const s = await setup(); const [a, b] = await Promise.all([job(s, "2099-01-08"), job(s, "2099-01-15")]);
    const result = await Promise.all([approve(s, a, "2099-01-08"), approve(s, b, "2099-01-15")]);
    expect((await Promise.all(result.map(ids => sum(s, ids)))).sort()).toEqual([16500, 21500]);
    expect(await sum(s, await approve(s, await job(s, "2099-01-01"), "2099-01-01"))).toBe(16500);
    expect((await s.t.run(ctx => ctx.db.query("recurringObligations").collect())).filter(o => o.period === "initial")).toHaveLength(1);
  });
  it("creates zero-service monthly invoice without artificial jobs and deduplicates period", async () => {
    const s = await setup(); const closed = Date.parse("2099-02-01T05:00:00Z");
    const a = await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", closed));
    expect(await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", closed))).toEqual(a);
    const i = await s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, a, closed));
    expect(await s.t.run(ctx => ctx.db.get(i))).toMatchObject({ invoiceType: "recurring", totalCents: 2500, status: "draft", jobIds: [] });
    expect(await s.t.run(ctx => ctx.db.query("jobs").collect())).toHaveLength(0);
  });
  it("uses local timezone month boundary and leap calendar ranges", async () => {
    const s = await setup();
    await expect(s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T04:59:59Z")))).rejects.toThrow("not closed");
    expect(calendarMonth("2096-02-01")).toEqual({ start: "2096-02-01", end: "2096-03-01" });
    expect(() => calendarMonth("2099-02-02")).toThrow("day one");
  });
  it("applies agreed full first partial month and suspends paused zero-service months", async () => {
    const s = await setup(false, "2099-01-10");
    expect(await sum(s, await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T05:00:00Z"))))).toBe(2500);
    await s.t.run(ctx => transitionRecurringContext(ctx, s.companyId, s.contextId, "2099-02-01", "paused"));
    expect(await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-02-01", Date.parse("2099-03-01T05:00:00Z")))).toEqual([]);
    await s.t.run(ctx => transitionRecurringContext(ctx, s.companyId, s.contextId, "2099-03-01", "active"));
    expect(await sum(s, await approve(s, await job(s, "2099-03-01"), "2099-03-01"))).toBe(21500);
  });
  it("does not reset a claimed initial surcharge on pause/resume", async () => {
    const s = await setup(); await approve(s, await job(s, "2099-01-01"), "2099-01-01");
    await s.t.run(ctx => transitionRecurringContext(ctx, s.companyId, s.contextId, "2099-02-01", "paused"));
    await s.t.run(ctx => transitionRecurringContext(ctx, s.companyId, s.contextId, "2099-03-01", "active"));
    expect(await sum(s, await approve(s, await job(s, "2099-03-01"), "2099-03-01"))).toBe(16500);
  });
  it("requires review for ambiguous partial paused periods", async () => {
    const s = await setup(); await s.t.run(ctx => transitionRecurringContext(ctx, s.companyId, s.contextId, "2099-01-20", "paused"));
    await expect(s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T05:00:00Z")))).rejects.toThrow("inside monthly period");
  });
  it("allocates once and preserves obligation IDs through unpaid void/rebill", async () => {
    const s = await setup(), id = await job(s, "2099-01-01"), obligations = await approve(s, id, "2099-01-01");
    const invoiceId = await s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, obligations));
    expect(await s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, obligations))).toBe(invoiceId);
    await s.t.run(ctx => voidRecurringInvoice(ctx, s.companyId, invoiceId));
    const replacement = await s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, obligations));
    expect(replacement).not.toBe(invoiceId); expect((await s.t.run(ctx => ctx.db.get(replacement)))?.recurringSource?.obligationIds).toEqual(obligations);
    expect((await s.t.run(ctx => ctx.db.get(s.contextId)))?.initialJobId).toBe(id);
    expect((await s.t.run(ctx => ctx.db.query("recurringInvoiceAllocations").collect())).filter(a => a.state === "released")).toHaveLength(3);
  });
  it("blocks paid correction and flags initial-service correction without transfer", async () => {
    const s = await setup(), id = await job(s, "2099-01-01"), obligations = await approve(s, id, "2099-01-01");
    const invoiceId = await s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, obligations));
    await s.t.run(ctx => ctx.db.patch(invoiceId, { status: "paid", paidAt: now }));
    await expect(s.t.run(ctx => voidRecurringInvoice(ctx, s.companyId, invoiceId))).rejects.toThrow("immutable");
    await s.t.run(ctx => flagRecurringCorrection(ctx, s.companyId, id));
    expect(await s.t.run(ctx => ctx.db.get(s.contextId))).toMatchObject({ status: "review_required", initialJobId: id });
  });
  it("denies cross-company claims and requires granular operational capability", async () => {
    const s = await setup(); const foreign = await s.t.run(ctx => ctx.db.insert("companies", { name: "Foreign", timezone: "UTC" }));
    await expect(s.t.run(ctx => claimMonthlyObligations(ctx, foreign, s.contextId, "2099-01-01"))).rejects.toThrow("Access denied");
    await s.t.run(ctx => ctx.db.patch(s.userId, { role: "manager", canManageSalesAndCommercial: true, canManageSchedule: false, canCreateJobs: false }));
    await expect(s.t.run(ctx => planRecurringActivation(ctx, s.input))).rejects.toThrow("permission");
  });
  it("rejects new recurring issuance and direct activation/invoice calls server-side", async () => {
    release.approved = false; // Compatible source rollback still closes new writers.
    const s = await setup(); const auth = { userId: s.userId, sessionToken: "session", proposalId: s.proposalId };
    const p = await s.t.query(api.proposalActivation.plan, auth); expect(p?.basis).toBe("per_service"); expect(p?.actions.every(a => !!a.result || !a.allowed)).toBe(true);
    const financial = await s.t.query(api.recurringFinancialOperations.workspace, { userId: s.userId, sessionToken: "session", contextId: s.contextId });
    await expect(s.t.mutation(api.recurringFinancialOperations.perform, { userId: s.userId, sessionToken: "session", contextId: s.contextId, action: "hold", operationKey: "production_gate_check_01", expectedDigest: financial.digest, confirmed: true, note: "Direct write must remain closed" })).rejects.toThrow("admission is closed");
    await expect(s.t.mutation(api.proposalActivation.commit, { ...auth, intent: "one_time", confirmed: true, expectedDigest: p!.digest })).rejects.toThrow("unsupported");
    await s.t.run(ctx => ctx.db.patch(s.proposalId, { status: "draft", currentIssueId: undefined, responseIssueId: undefined }));
    expect((await s.t.query(api.proposalPublishing.review, auth)).linkMissing).toContain("recurring");
    const ids = await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T05:00:00Z")));
    const i = await s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, ids, Date.parse("2099-02-01T05:00:00Z")));
    expect(() => assertInvoiceInvariant({ invoiceType: "recurring" })).toThrow("admission is closed");
    await expect(s.t.mutation(api.mutations.invoices.markIssued, { userId: s.userId, sessionToken: "session", invoiceId: i })).rejects.toThrow();
  });
  it("requires new accepted consent for prospective terms", async () => {
    const s = await setup();
    await expect(s.t.run(ctx => appendRecurringVersion(ctx, s.companyId, s.contextId, s.proposalId, "2098-12-31"))).rejects.toThrow("prospective");
    await expect(s.t.run(ctx => appendRecurringVersion(ctx, s.companyId, s.contextId, s.proposalId, "2099-02-01"))).rejects.toThrow("overlapping");
  });
  it("applies a consent-backed future version without repricing a previous job or resetting initial entitlement", async () => {
    const s = await setup(); const oldJob = await job(s, "2099-01-08");
    await approve(s, oldJob, "2099-01-08");
    const newProposal = await s.t.run(async ctx => {
      const old = (await ctx.db.get(s.proposalId))!, { _id, _creationTime, ...fields } = old;
      const proposalId = await ctx.db.insert("proposals", { ...fields, status: "draft", currentIssueId: undefined, responseIssueId: undefined,
        billingIntention: { ...billing, baseCents: 20000 } });
      const content = proposalIssueContent(await safeProposalPayload(ctx, (await ctx.db.get(proposalId))!));
      const issueId = await ctx.db.insert("proposalIssues", { companyId: s.companyId, proposalId, content, issueNumber: 1, preparedAt: now, issuedAt: now,
        tokenNonce: "amendment", tokenHash: "amendment", tokenCreatedAt: now });
      await ctx.db.patch(proposalId, { status: "accepted", currentIssueId: issueId, responseIssueId: issueId });
      return proposalId;
    });
    await s.t.run(ctx => appendRecurringVersion(ctx, s.companyId, s.contextId, newProposal, "2099-02-01"));
    const next = await job(s, "2099-02-08");
    expect(await sum(s, await approve(s, next, "2099-02-08"))).toBe(21500);
    const prior = (await s.t.run(ctx => ctx.db.get(oldJob)))!;
    expect(prior.recurringFinancialSource?.contract.lines[0].amountCents).toBe(15000);
    expect(prior.recurringFinancialSource?.issueId).toBe(s.issueId);
    expect((await s.t.run(ctx => ctx.db.get(s.contextId)))?.initialJobId).toBe(oldJob);
  });
  it("uses explicitly agreed final partial-month omission without automatic proration", async () => {
    const s = await setup(); await s.t.run(ctx => transitionRecurringContext(ctx, s.companyId, s.contextId, "2099-01-20", "ended"));
    expect(await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T05:00:00Z")))).toEqual([]);
  });
  it("rejects selecting only some invoice lines or mixing monthly and service charges", async () => {
    const s = await setup(), service = await approve(s, await job(s, "2099-01-01"), "2099-01-01");
    const closed = Date.parse("2099-02-01T05:00:00Z");
    const monthly = await s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", closed));
    await expect(s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, service.slice(0, 1)))).rejects.toThrow("all charge lines");
    await expect(s.t.run(ctx => allocateRecurringInvoice(ctx, s.companyId, [...service, ...monthly], closed))).rejects.toThrow("consolidation");
  });
  it("keeps incomplete private billing intentions through real workspace save and rejects direct publication", async () => {
    const s = await setup();
    const result = await s.t.mutation(api.proposalWorkspace.save, { userId: s.userId, sessionToken: "session", operationKey: "recurring_draft_save_01",
      values: { title: "Preparation", serviceType: "residential", serviceFrequency: "weekly", addOnLineItems: [],
        billingIntention: { version: 1, basis: "per_service", extras: [] } } });
    const auth = { userId: s.userId, sessionToken: "session", proposalId: result.proposalId };
    expect((await s.t.query(api.proposalWorkspace.get, auth))?.values.billingIntention).toEqual({ version: 1, basis: "per_service", extras: [] });
    const preview = await s.t.query(api.proposalWorkspace.get, auth);
    expect(preview?.preview.financialPreparationIncomplete).toBe(true);
    const review = await s.t.query(api.proposalPublishing.review, auth);
    await expect(s.t.action(api.proposalDeliveryActions.publishProposal, { ...auth, expectedRevision: result.revision, reviewDigest: review.digest,
      operationKey: "recurring_publish_block_01", reviewed: true, method: "link", renew: false })).rejects.toThrow();
  });
  it("hooks real residential generation into immutable source and original-occurrence deduplication", async () => {
    const s = await setup();
    const args = { userId: s.userId, sessionToken: "session", scheduleId: s.scheduleId as any, startDate: "2099-01-01", endDate: "2099-01-14" };
    const first = await s.t.mutation(api.residentialSchedules.generate, args);
    expect(first.createdCount).toBe(2);
    const generated = await s.t.run(ctx => ctx.db.query("jobs").collect());
    expect(generated[0].recurringFinancialSource?.contract.lines[0].amountCents).toBe(15000);
    await s.t.run(ctx => ctx.db.patch(generated[0]._id, { scheduledDate: "2099-01-03" }));
    expect((await s.t.mutation(api.residentialSchedules.generate, args)).createdCount).toBe(0);
    expect(await s.t.run(ctx => ctx.db.query("recurringObligations").collect())).toHaveLength(0);
  });
  it("hooks real commercial generation into durable original-occurrence deduplication", async () => {
    const s = await setup(true);
    const args = { userId: s.userId, sessionToken: "session", commercialScheduleId: s.scheduleId as any, startDate: "2099-01-01", endDate: "2099-01-14" };
    const first = await s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, args);
    expect(first.createdCount).toBe(2);
    const generated = await s.t.run(ctx => ctx.db.query("jobs").collect());
    expect(generated[0].commercialOccurrenceId).toBeTruthy();
    await s.t.run(ctx => ctx.db.patch(generated[0]._id, { scheduledDate: "2099-01-03" }));
    expect((await s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, args)).createdCount).toBe(0);
  });
  it("fails closed when a generated job's customer or property no longer matches its financial context", async () => {
    const s = await setup(), id = await job(s, "2099-01-01");
    await s.t.run(ctx => ctx.db.patch(id, { propertyId: undefined }));
    await expect(approve(s, id, "2099-01-01")).rejects.toThrow("compatibility");
    expect(await s.t.run(ctx => ctx.db.query("recurringObligations").collect())).toHaveLength(0);
  });
  it("requires review when a commercial account is paused independently of the financial timeline", async () => {
    const s = await setup(true);
    await s.t.run(ctx => ctx.db.patch(s.accountId!, { status: "paused" }));
    await expect(s.t.run(ctx => claimMonthlyObligations(ctx, s.companyId, s.contextId, "2099-01-01", Date.parse("2099-02-01T05:00:00Z")))).rejects.toThrow("lifecycle requires reconciliation");
    expect(await s.t.run(ctx => ctx.db.query("recurringObligations").collect())).toHaveLength(0);
  });
});

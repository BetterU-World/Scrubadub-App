import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { invoiceEmailPayload } from "../invoiceEmailDelivery";
import { assertRecurringInvoiceProvenance } from "../recurringInvoiceProvenance";
const release = vi.hoisted(() => ({ approved: true }));
// Positive journeys use the actual release decision. Only rollback closure is simulated.
vi.mock("../recurringAdmission", async () => {
  const actual = await vi.importActual<typeof import("../recurringAdmission")>("../recurringAdmission");
  return { recurringReleaseApproved: () => release.approved && actual.recurringReleaseApproved(),
    assertRecurringAdmission: () => { if (!release.approved) throw Error("Recurring invoice admission is closed pending integrated approval"); actual.assertRecurringAdmission(); },
    assertRecurringReleaseClosed: (v: any) => { if ((v.billingIntention || v.recurringQuote || v.financialContract) && !release.approved) throw Error("Recurring admission is closed"); actual.assertRecurringReleaseClosed(v); } };
});
const modules = import.meta.glob("../../**/*.ts"), now = Date.parse("2099-01-01T12:00:00Z");
beforeEach(() => {
  release.approved = true; vi.useFakeTimers({ now });
  vi.stubEnv("TOKEN_PEPPER", "integrated-recurring"); vi.stubEnv("APP_URL", "https://example.test");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true"); vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("No external side effects in isolated integration tests"); }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
async function setup(commercial = false, accepted = true, withRequest = false) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Provider", timezone: "America/New_York", tier: "scrub_pro", subscriptionStatus: "active",
      subscriptionIdentityState: "verified", currentPeriodEnd: now + 365 * 86400000, stripeConnectArchitecture: "merchant_direct_v2", stripeConnectAccountId: "acct_provider" });
    const userId = await ctx.db.insert("users", { companyId, name: "Owner", email: "owner@example.test", role: "owner", status: "active", passwordHash: "unused" });
    const manager = await ctx.db.insert("users", { companyId, name: "Sales", email: "manager@example.test", role: "manager", status: "active", passwordHash: "unused", canManageSalesAndCommercial: true });
    for (const [user, token] of [[userId, "owner"], [manager, "manager"]] as const) await ctx.db.insert("authSessions", { principalType: "staff", userId: user, tokenHash: await hashTokenForLookup(token), version: 1, createdAt: now, lastUsedAt: now, expiresAt: now + 8640000000, idleExpiresAt: now + 8640000000 });
    const client = await ctx.db.insert("clientUsers", { displayName: "Customer", email: "client@example.test", status: "active", createdAt: now, updatedAt: now });
    const other = await ctx.db.insert("clientUsers", { displayName: "Other", email: "other@example.test", status: "active", createdAt: now, updatedAt: now });
    for (const [id, token] of [[client, "client"], [other, "other"]] as const) await ctx.db.insert("authSessions", { principalType: "client", clientUserId: id, tokenHash: await hashTokenForLookup(token), version: 1, createdAt: now, lastUsedAt: now, expiresAt: now + 8640000000, idleExpiresAt: now + 8640000000 });
    const customer = await ctx.db.insert("clientRelationships", { companyId, clientUserId: client, displayName: "Customer", email: "client@example.test", status: "active", clientType: commercial ? "commercial" : "residential", createdAt: now, updatedAt: now });
    const propertyId = await ctx.db.insert("properties", { companyId, clientRelationshipId: customer, name: "Site", address: "1 Main", type: commercial ? "commercial" : "residential", amenities: [], active: true, accessInstructions: "PRIVATE CREDENTIALS" });
    const account = commercial ? await ctx.db.insert("commercialAccounts", { companyId, clientRelationshipId: customer, clientName: "Customer", status: "active", contractAmountCents: 0, createdAt: now, updatedAt: now }) : undefined;
    const requestId = withRequest ? await ctx.db.insert("clientRequests", { companyId, clientRelationshipId: customer, propertyId, source: "manual", status: "new", leadType: "commercial", requesterName: "Customer", requesterEmail: "client@example.test", propertySnapshot: { address: "1 Main" }, createdAt: now }) : undefined;
    return { companyId, userId, manager, client, other, customer, propertyId, account, requestId };
  });
  const auth = { userId: ids.userId, sessionToken: "owner" };
  const saved = await t.mutation(api.proposalWorkspace.save, { ...auth, operationKey: "integrated_draft_create_01", values: { title: "Cleaning", serviceType: commercial ? "commercial" : "residential",
    scopeOfWork: "Accepted public scope", propertyAddress: "1 Main", serviceFrequency: "weekly", billingIntention: { version: 1, basis: "per_service", baseCents: 15000,
      timezone: "America/New_York", serviceInvoiceTiming: "after_approval", monthlyInvoiceTiming: "calendar_month_arrears", firstPartialPeriod: "full", finalPartialPeriod: "omit", pause: "suspend_future_months",
      extras: [{ lineId: "extra", period: "per_service" }, { lineId: "initial", period: "initial" }, { lineId: "monthly", period: "monthly" }] },
    addOnLineItems: [{ lineItemId: "extra", sourceType: "custom", name: "Service extra", pricingMethod: "flat", unitPriceCents: 1500, billingCadence: "one_time" },
      { lineItemId: "initial", sourceType: "custom", name: "Initial surcharge", pricingMethod: "flat", unitPriceCents: 5000, billingCadence: "one_time" },
      { lineItemId: "monthly", sourceType: "custom", name: "Monthly charge", pricingMethod: "flat", unitPriceCents: 2500, billingCadence: "monthly" }] } });
  const associated = await t.mutation(api.proposalWorkspace.associate, { ...auth, proposalId: saved.proposalId, expectedRevision: saved.revision, operationKey: "integrated_associate_01", association: { clientRelationshipId: ids.customer, propertyId: ids.propertyId, clientRequestId: ids.requestId }, acknowledgeDifferences: true });
  const args = { ...auth, proposalId: saved.proposalId }, review = await t.query(api.proposalPublishing.review, args);
  if (accepted) {
    const issued = await t.action(api.proposalDeliveryActions.publishProposal, { ...args, expectedRevision: associated.revision, reviewDigest: review.digest, operationKey: "integrated_publish_01", reviewed: true, method: "link", renew: false });
    await t.action(api.proposalDeliveryActions.respondToProposal, { token: issued.url!.split("/").pop()!, decision: "accepted" });
  }
  return { t, ...ids, auth, args, saved, associated, review, commercial, clientAuth: { clientUserId: ids.client, sessionToken: "client" } };
}
type S = Awaited<ReturnType<typeof setup>>;
async function activate(s: S) {
  const plan = (await s.t.query(api.proposalActivation.plan, s.args))!;
  return s.t.mutation(api.proposalActivation.commit, { ...s.args, intent: "recurring", expectedDigest: plan.digest, confirmed: true,
    createSchedule: true, propertyId: s.propertyId, commercialAccountId: s.account, scheduledDate: "2099-01-01", startTime: "09:00", durationMinutes: 60 });
}
async function command(s: S, contextId: any, action: any, extra: Record<string, any> = {}, key = crypto.randomUUID()) {
  const view = await s.t.query(api.recurringFinancialOperations.workspace, { ...s.auth, contextId });
  return s.t.mutation(api.recurringFinancialOperations.perform, { ...s.auth, contextId, action, expectedDigest: view.digest, operationKey: key, confirmed: true, note: "Reviewed exact accepted source and records", ...extra });
}
async function generate(s: S, result: Awaited<ReturnType<typeof activate>>) {
  if (result.residentialScheduleId) await s.t.mutation(api.residentialSchedules.generate, { ...s.auth, scheduleId: result.residentialScheduleId, startDate: "2099-01-01", endDate: "2099-01-14" });
  else await s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, { ...s.auth, commercialScheduleId: result.commercialScheduleId!, startDate: "2099-01-01", endDate: "2099-01-14" });
  return s.t.run(ctx => ctx.db.query("jobs").collect());
}
async function approve(s: S, job: any) {
  const formId = await s.t.run(async ctx => {
    await ctx.db.patch(job._id, { status: "submitted", completedAt: now, submittedExecutionSequence: 1, notes: "PRIVATE STAFF COMMENT" });
    return ctx.db.insert("forms", { companyId: s.companyId, jobId: job._id, cleanerId: s.userId, cleanerScore: 10, finalPass: true, submittedAt: now, status: "submitted" });
  });
  await s.t.mutation(api.mutations.forms.approve, { ...s.auth, formId });
}
describe("combined recurring canonical lifecycle under simulated approved admission", () => {
  it.each([false, true])("issues/accepts, activates, generates and invoices %s without synthetic requests", async commercial => {
    const s = await setup(commercial), before = await s.t.run(ctx => ctx.db.query("residentialSchedules").collect());
    const plan = (await s.t.query(api.proposalActivation.plan, s.args))!;
    expect(plan.basis).toBe("per_service"); expect(plan.financialContract?.lines.map(l => l.amountCents)).toEqual([15000, 1500, 5000, 2500]);
    expect(await s.t.run(ctx => ctx.db.query("residentialSchedules").collect())).toEqual(before);
    const result = await activate(s), jobs = await generate(s, result);
    await approve(s, jobs[0]);
    const draft = await command(s, result.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    expect(await s.t.run(ctx => ctx.db.get(draft.invoiceId!))).toMatchObject({ invoiceType: "recurring", totalCents: 21500, baseSubtotalCents: 15000, addOnSubtotalCents: 6500 });
    expect((await s.t.query(api.queries.clientPortal.getClientBilling, s.clientAuth)).invoices).toHaveLength(0);
    await s.t.mutation(api.mutations.invoices.markIssued, { ...s.auth, invoiceId: draft.invoiceId! });
    const portal = await s.t.query(api.queries.clientPortal.getClientBilling, s.clientAuth);
    expect(portal.invoices[0].totalCents).toBe(21500); expect(JSON.stringify(portal)).not.toMatch(/PRIVATE|CREDENTIALS|versionId|contextId/);
    const payload = await s.t.run(ctx => invoiceEmailPayload(ctx, s.companyId, draft.invoiceId!));
    expect(payload.invoice.totalCents).toBe(21500); expect(payload.invoice.addOnLineItems.map(l => l.lineTotalCents)).toEqual([1500, 5000]);
    expect(await s.t.run(ctx => ctx.db.query("clientRequests").collect())).toHaveLength(0); expect(fetch).not.toHaveBeenCalled();
  });
  it("replays explicit activation and finance commands after a lost response", async () => {
    const s = await setup(), r = await activate(s), replay = await activate(s);
    expect(replay.recurringContextId).toBe(r.recurringContextId);
    const jobs = await generate(s, r); await approve(s, jobs[0]);
    const view = await s.t.query(api.recurringFinancialOperations.workspace, { ...s.auth, contextId: r.recurringContextId! });
    const args = { ...s.auth, contextId: r.recurringContextId!, action: "draft_service" as const, jobId: jobs[0]._id, operationKey: "uncertain_invoice_create_01", expectedDigest: view.digest, confirmed: true as const, note: "Reviewed" };
    const first = await s.t.mutation(api.recurringFinancialOperations.perform, args);
    expect(await s.t.mutation(api.recurringFinancialOperations.perform, args)).toEqual(first);
    expect(await s.t.query(api.recurringFinancialOperations.operationStatus, { ...s.auth, contextId: r.recurringContextId!, operationKey: args.operationKey })).toEqual(first);
  });
  it("creates a separate zero-service monthly invoice, then void/rebills the same obligations", async () => {
    const s = await setup(), r = await activate(s); vi.setSystemTime(Date.parse("2099-02-01T05:00:00Z"));
    const first = await command(s, r.recurringContextId, "draft_month", { monthStart: "2099-01-01" });
    const invoice = (await s.t.run(ctx => ctx.db.get(first.invoiceId!)))!;
    expect(invoice).toMatchObject({ totalCents: 2500, jobIds: [], recurringSource: { kind: "monthly" } });
    const next = await command(s, r.recurringContextId, "void_rebill", { invoiceId: invoice._id });
    expect((await s.t.run(ctx => ctx.db.get(next.invoiceId!)))?.recurringSource?.obligationIds).toEqual(invoice.recurringSource!.obligationIds);
    expect(await s.t.run(ctx => ctx.db.query("jobs").collect())).toHaveLength(0);
    await s.t.mutation(api.mutations.invoices.markIssued, { ...s.auth, invoiceId: next.invoiceId! });
    await s.t.mutation(api.mutations.invoices.markPaid, { ...s.auth, invoiceId: next.invoiceId! });
    await expect(command(s, r.recurringContextId, "void_rebill", { invoiceId: next.invoiceId! })).rejects.toThrow("immutable");
  });
  it("uses the unchanged canonical payment attempt reservation and settlement readers", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r); await approve(s, jobs[0]);
    const draft = await command(s, r.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    await s.t.mutation(api.mutations.invoices.markIssued, { ...s.auth, invoiceId: draft.invoiceId! });
    const inspected = await s.t.query(internal.invoicePaymentInternal.inspect, { clientUserId: s.client, invoiceId: draft.invoiceId! });
    expect(inspected).toMatchObject({ amountCents: 21500, invoiceType: "recurring", connectedStripeAccountId: "acct_provider" });
    await expect(s.t.query(internal.invoicePaymentInternal.inspect, { clientUserId: s.other, invoiceId: draft.invoiceId! })).rejects.toThrow("denied");
    const id = await s.t.mutation(internal.invoicePaymentInternal.reserve, { clientUserId: s.client, invoiceId: draft.invoiceId!, connectedStripeAccountId: "acct_provider" });
    await s.t.run(ctx => ctx.db.patch(id, { status: "open", stripeCheckoutSessionId: "cs_isolated" }));
    const facts = { attemptId: id, sessionId: "cs_isolated", paymentIntentId: "pi_isolated", amountCents: 21500, currency: "usd", destination: "", feeCents: 200,
      eventAccount: "acct_provider", eventSource: "connect", invoiceIdMetadata: String(draft.invoiceId), companyIdMetadata: String(s.companyId) };
    expect(await s.t.mutation(internal.invoicePaymentInternal.applySuccess, facts)).toBe("paid");
    expect(await s.t.mutation(internal.invoicePaymentInternal.applySuccess, facts)).toBe("already_paid");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not let sales permission grant finance or scheduling, and keeps the production gate closed", async () => {
    const s = await setup(), r = await activate(s);
    await expect(s.t.query(api.recurringFinancialOperations.workspace, { userId: s.manager, sessionToken: "manager", contextId: r.recurringContextId! })).rejects.toThrow();
    await expect(s.t.mutation(api.proposalActivation.commit, { userId: s.manager, sessionToken: "manager", proposalId: s.saved.proposalId, intent: "recurring", expectedDigest: "ignored", confirmed: true })).rejects.toThrow();
    release.approved = false;
    await expect(activate(s)).rejects.toThrow("closed");
    await expect(command(s, r.recurringContextId, "draft_month", { monthStart: "2099-01-01" })).rejects.toThrow("closed");
    const draft = await setup(false, false);
    await expect(draft.t.action(api.proposalDeliveryActions.publishProposal, { ...draft.args, expectedRevision: draft.associated.revision, reviewDigest: draft.review.digest, operationKey: "closed_publish_check_01", reviewed: true, method: "link", renew: false })).rejects.toThrow();
  });
  it("holds ambiguous lifecycle recovery and records the review without moving the initial claim", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r); await approve(s, jobs[0]);
    await command(s, r.recurringContextId, "hold");
    const c = (await s.t.run(ctx => ctx.db.get(r.recurringContextId!)))!;
    expect(c.status).toBe("review_required"); expect(c.initialJobId).toBe(jobs[0]._id);
    await s.t.run(ctx => ctx.db.patch(c._id, { reviewReason: "same-day lifecycle facts require reconciliation" }));
    expect((await command(s, c._id, "reconcile_lifecycle")).status).toBe("hold");
    expect((await s.t.run(ctx => ctx.db.get(c._id)))?.initialJobId).toBe(jobs[0]._id);
  });
  it("rejects invoice source/amount corruption instead of exposing an unrelated origin", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r); await approve(s, jobs[0]);
    const draft = await command(s, r.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    await s.t.run(ctx => ctx.db.patch(draft.invoiceId!, { totalCents: 99999 }));
    await expect(s.t.run(async ctx => assertRecurringInvoiceProvenance(ctx, (await ctx.db.get(draft.invoiceId!))!))).rejects.toThrow();
  });
  it("preserves the initial claim through explicit unpaid correction and original-service restoration", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r); await approve(s, jobs[0]);
    const draft = await command(s, r.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    await s.t.run(async ctx => {
      const c = (await ctx.db.get(r.recurringContextId!))!;
      await ctx.db.patch(c._id, { status: "review_required", reviewReason: "initial-service correction" });
      const rows = await ctx.db.query("recurringObligations").withIndex("by_companyId_jobId", q => q.eq("companyId", s.companyId).eq("jobId", jobs[0]._id)).collect();
      for (const o of rows) await ctx.db.patch(o._id, { state: "review_required", reviewReason: "service correction" });
    });
    await s.t.mutation(api.mutations.invoices.voidInvoice, { ...s.auth, invoiceId: draft.invoiceId! });
    expect((await command(s, r.recurringContextId, "restore_claims", { jobId: jobs[0]._id })).status).toBe("completed");
    const replacement = await command(s, r.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    expect((await s.t.run(ctx => ctx.db.get(replacement.invoiceId!)))?.totalCents).toBe(21500);
    expect((await s.t.run(ctx => ctx.db.get(r.recurringContextId!)))?.initialJobId).toBe(jobs[0]._id);
  });
  it("rebinds a moved unperformed occurrence without changing its original identity or claiming charges", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r);
    const key = jobs[0].recurringFinancialSource!.occurrenceKey;
    await s.t.run(ctx => ctx.db.patch(jobs[0]._id, { scheduledDate: "2099-01-03" }));
    expect((await command(s, r.recurringContextId, "rebind_job", { jobId: jobs[0]._id })).status).toBe("completed");
    expect((await s.t.run(ctx => ctx.db.get(jobs[0]._id)))?.recurringFinancialSource?.occurrenceKey).toBe(key);
    expect(await s.t.run(ctx => ctx.db.query("recurringObligations").collect())).toHaveLength(0);
  });
  it("supports a newly accepted prospective amendment through the authorized review command", async () => {
    const s = await setup(), r = await activate(s);
    const source = (await s.t.run(ctx => ctx.db.get(s.saved.proposalId)))!;
    const next = await s.t.mutation(api.proposalWorkspace.save, { ...s.auth, operationKey: "amendment_prepare_01", values: { title: "Future service terms", serviceType: "residential",
      serviceFrequency: "weekly", propertyAddress: "1 Main", scopeOfWork: "Accepted future scope", addOnLineItems: source.addOnLineItems!, billingIntention: { ...source.billingIntention!, baseCents: 20000 } } });
    const linked = await s.t.mutation(api.proposalWorkspace.associate, { ...s.auth, proposalId: next.proposalId, expectedRevision: next.revision, operationKey: "amendment_link_01", association: { clientRelationshipId: s.customer, propertyId: s.propertyId }, acknowledgeDifferences: true });
    const args = { ...s.auth, proposalId: next.proposalId }, review = await s.t.query(api.proposalPublishing.review, args);
    const issued = await s.t.action(api.proposalDeliveryActions.publishProposal, { ...args, expectedRevision: linked.revision, reviewDigest: review.digest, operationKey: "amendment_publish_01", reviewed: true, method: "link", renew: false });
    await s.t.action(api.proposalDeliveryActions.respondToProposal, { token: issued.url!.split("/").pop()!, decision: "accepted" });
    const applied = await command(s, r.recurringContextId, "amend", { proposalId: next.proposalId, effectiveDate: "2099-02-01" });
    expect((await s.t.run(ctx => ctx.db.get(applied.versionId!)))?.contract.lines[0].amountCents).toBe(20000);
    expect((await s.t.run(ctx => ctx.db.get(r.recurringContextId!)))?.acceptedIssueId).toBe(source.responseIssueId);
  });
  it("serializes two staff activation attempts and reopens one legitimate schedule/context", async () => {
    const s = await setup();
    const [a, b] = await Promise.all([activate(s), activate(s)]);
    expect(a.recurringContextId).toBe(b.recurringContextId);
    expect(await s.t.run(ctx => ctx.db.query("residentialSchedules").collect())).toHaveLength(1);
    await s.t.run(ctx => ctx.db.patch(s.manager, { canManageSchedule: true, canCreateJobs: true }));
    const plan = (await s.t.query(api.proposalActivation.plan, { ...s.args, userId: s.manager, sessionToken: "manager" }))!;
    const replay = await s.t.mutation(api.proposalActivation.commit, { ...s.args, userId: s.manager, sessionToken: "manager", intent: "recurring", expectedDigest: plan.digest, confirmed: true });
    expect(replay.recurringContextId).toBe(a.recurringContextId);
  });
  it("recovers already approved obligations without approving skipped/canceled services", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r);
    await s.t.run(ctx => ctx.db.patch(jobs[0]._id, { status: "approved", approvedAt: now, completedAt: now }));
    await command(s, r.recurringContextId, "retry_approval", { jobId: jobs[0]._id });
    expect((await s.t.run(ctx => ctx.db.query("recurringObligations").collect())).reduce((sum, o) => sum + o.amountCents, 0)).toBe(21500);
    await s.t.run(ctx => ctx.db.patch(jobs[1]._id, { status: "cancelled" }));
    await expect(command(s, r.recurringContextId, "retry_approval", { jobId: jobs[1]._id })).rejects.toThrow("approved billable");
  });
  it("reconciles recorded month-boundary commercial pause facts without inventing dates or losing the earned month", async () => {
    const s = await setup(true), r = await activate(s), pauseAt = Date.parse("2099-02-01T05:00:00Z");
    vi.setSystemTime(pauseAt);
    await s.t.run(async ctx => {
      await ctx.db.patch(s.account!, { status: "paused", lifecycleHistory: [{ type: "paused", occurredAt: pauseAt, actorId: s.userId, actorName: "Owner", actorRole: "owner" }] });
      await ctx.db.patch(r.commercialScheduleId!, { status: "paused" });
      await ctx.db.patch(r.recurringContextId!, { status: "review_required", reviewReason: "Account/schedule lifecycle mismatch" });
    });
    expect((await command(s, r.recurringContextId, "reconcile_lifecycle")).status).toBe("completed");
    const january = await command(s, r.recurringContextId, "draft_month", { monthStart: "2099-01-01" });
    expect((await s.t.run(ctx => ctx.db.get(january.invoiceId!)))?.totalCents).toBe(2500);
    vi.setSystemTime(Date.parse("2099-03-01T05:00:00Z"));
    // A staff member signs in again between monthly reviews; expiry enforcement remains real.
    await s.t.run(async ctx => { for (const row of await ctx.db.query("authSessions").collect()) if (row.userId === s.userId) await ctx.db.patch(row._id, { expiresAt: Date.now() + 86400000, idleExpiresAt: Date.now() + 86400000 }); });
    expect((await command(s, r.recurringContextId, "draft_month", { monthStart: "2099-02-01" })).invoiceId).toBeUndefined();
    expect((await s.t.run(ctx => ctx.db.get(r.recurringContextId!)))?.status).toBe("paused");
  });
  it("holds incompatible payment-attempt origins before checkout eligibility", async () => {
    const s = await setup(), r = await activate(s), jobs = await generate(s, r); await approve(s, jobs[0]);
    const invoice = await command(s, r.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    await s.t.mutation(api.mutations.invoices.markIssued, { ...s.auth, invoiceId: invoice.invoiceId! });
    await s.t.run(ctx => ctx.db.insert("invoicePaymentAttempts", { companyId: s.companyId, clientRelationshipId: s.customer, invoiceId: invoice.invoiceId!, invoiceType: "job",
      amountCents: 21500, currency: "usd", platformFeeCents: 200, status: "failed", createdAt: now, updatedAt: now }));
    await expect(s.t.query(internal.invoicePaymentInternal.inspect, { clientUserId: s.client, invoiceId: invoice.invoiceId! })).rejects.toThrow("provenance requires review");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("denies cross-company financial review and an expired staff session", async () => {
    const s = await setup(), r = await activate(s);
    const foreignUser = await s.t.run(async ctx => {
      const companyId = await ctx.db.insert("companies", { name: "Foreign", timezone: "UTC" });
      const userId = await ctx.db.insert("users", { companyId, role: "owner", name: "Foreign", status: "active", email: "foreign@example.test", passwordHash: "unused" });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, tokenHash: await hashTokenForLookup("foreign"), version: 1, createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 });
      return userId;
    });
    await expect(s.t.query(api.recurringFinancialOperations.workspace, { userId: foreignUser, sessionToken: "foreign", contextId: r.recurringContextId! })).rejects.toThrow("denied");
    await s.t.run(async ctx => { for (const session of await ctx.db.query("authSessions").collect()) if (session.userId === s.userId) await ctx.db.patch(session._id, { expiresAt: now - 1 }); });
    await expect(s.t.query(api.recurringFinancialOperations.workspace, { ...s.auth, contextId: r.recurringContextId! })).rejects.toThrow("session");
  });
  it("does not issue a new recurring residential offer disguised as legacy one-time pricing", async () => {
    const s = await setup(false, false), record = (await s.t.query(api.proposalWorkspace.get, s.args))!;
    await s.t.mutation(api.proposalWorkspace.save, { ...s.args, operationKey: "legacy_basis_check_01", expectedRevision: record.revision,
      values: { ...record.values, billingIntention: undefined, addOnLineItems: [], oneTimePriceCents: 15000 } });
    expect((await s.t.query(api.proposalPublishing.review, s.args)).linkMissing).toContain("recurring");
  });
  it("associates a genuine empty canonical schedule and holds historical adoption instead of duplicating service", async () => {
    const s = await setup();
    const scheduleId = await s.t.mutation(api.residentialSchedules.save, { ...s.auth, settings: { propertyId: s.propertyId, type: "standard", frequency: "weekly", intervalWeeks: 1,
      daysOfWeek: [4], startDate: "2099-01-01", startTime: "09:00", durationMinutes: 60, cleanerIds: [], addOns: [] } });
    const plan = (await s.t.query(api.proposalActivation.plan, s.args))!;
    expect(plan.recurringSchedules?.map(s => s.id)).toEqual([scheduleId]);
    await expect(activate(s)).rejects.toThrow("duplicate");
    const linked = await s.t.mutation(api.proposalActivation.commit, { ...s.args, intent: "recurring", expectedDigest: plan.digest, confirmed: true, scheduleId });
    expect(linked.residentialScheduleId).toBe(scheduleId);
    expect(await s.t.run(ctx => ctx.db.query("residentialSchedules").collect())).toHaveLength(1);
    const historical = await setup();
    const oldSchedule = await historical.t.mutation(api.residentialSchedules.save, { ...historical.auth, settings: { propertyId: historical.propertyId, type: "standard", frequency: "weekly", intervalWeeks: 1,
      daysOfWeek: [4], startDate: "2099-01-01", startTime: "09:00", durationMinutes: 60, cleanerIds: [], addOns: [] } });
    await historical.t.mutation(api.residentialSchedules.generate, { ...historical.auth, scheduleId: oldSchedule, startDate: "2099-01-01", endDate: "2099-01-14" });
    const review = (await historical.t.query(api.proposalActivation.plan, historical.args))!;
    expect(review.actions[0]).toMatchObject({ allowed: false, reason: "historyReview" });
    expect((await historical.t.run(ctx => ctx.db.query("jobs").collect())).every(j => !j.recurringFinancialSource)).toBe(true);
  });
});


describe("legacy pricing exclusion for authoritative recurring jobs", () => {
  it("rejects direct, request-linked and pre-existing offer writes without changing financial history", async () => {
    const s = await setup(), result = await activate(s), jobs = await generate(s, result);
    await approve(s, jobs[0]); await command(s, result.recurringContextId, "draft_service", { jobId: jobs[0]._id });
    const ids = await s.t.run(async ctx => {
      const requestId = await ctx.db.insert("clientRequests", { companyId: s.companyId, clientRelationshipId: s.customer,
        source: "manual", status: "new", requesterName: "Customer", requesterEmail: "client@example.test", propertySnapshot: {}, createdAt: now });
      const snapshot = { baseChargeCents: 9900, addOns: [{ snapshotId: "legacy", name: "Legacy extra", amountCents: 100 }], totalCents: 10000, currency: "usd" as const, createdAt: now };
      const offerId = await ctx.db.insert("servicePriceOffers", { companyId: s.companyId, clientRelationshipId: s.customer, clientRequestId: requestId,
        jobId: jobs[1]._id, version: 1, source: "direct_quote", snapshot, status: "issued", createdByUserId: s.userId, createdAt: now });
      await ctx.db.patch(jobs[1]._id, { sourceClientRequestId: requestId, customerPriceOfferId: offerId, customerPricingRevision: 1,
        customerPricingStatus: "accepted", customerPricingSnapshot: snapshot, customerChargeCents: 10000 });
      await ctx.db.patch(requestId, { currentPriceOfferId: offerId });
      await ctx.db.patch(result.recurringContextId!, { status: "review_required", reviewReason: "Conflicting legacy pricing requires review" });
      return { requestId, offerId };
    });
    const tables = ["jobs", "servicePriceOffers", "clientRequests", "proposalIssues", "recurringServiceContexts", "recurringContractVersions", "recurringObligations", "invoices", "recurringInvoiceAllocations"] as const;
    const snapshot = () => s.t.run(async ctx => Object.fromEntries(await Promise.all(tables.map(async table => [table, await ctx.db.query(table).collect()]))));
    const before = await snapshot();
    for (const auth of [s.auth, { userId: s.manager, sessionToken: "manager" }]) {
      for (const target of [{ jobId: jobs[1]._id }, { requestId: ids.requestId }]) await expect(s.t.mutation(api.mutations.servicePriceOffers.issue, { ...auth, ...target, expectedRevision: 1, baseChargeCents: 9900, addOns: [] })).rejects.toThrow("accepted recurring service terms");
      await expect(s.t.mutation(api.mutations.servicePriceOffers.markNoCharge, { ...auth, jobId: jobs[1]._id, expectedRevision: 1, reason: "waived" })).rejects.toThrow("accepted recurring service terms");
      await expect(s.t.mutation(api.mutations.servicePriceOffers.recordOutsideAcceptance, { ...auth, offerId: ids.offerId, expectedRevision: 1, evidenceNote: "Original agreement" })).rejects.toThrow("accepted recurring service terms");
      await expect(s.t.mutation(api.mutations.servicePriceOffers.confirmDeliveredAddOns, { ...auth, jobId: jobs[1]._id, expectedRevision: 1 })).rejects.toThrow("accepted recurring service terms");
    }
    for (const decision of ["accepted", "declined"] as const) await expect(s.t.mutation(api.mutations.servicePriceOffers.respond, { ...s.clientAuth, offerId: ids.offerId, decision })).rejects.toThrow("accepted recurring service terms");
    await expect(s.t.mutation(api.mutations.jobs.update, { ...s.auth, jobId: jobs[1]._id, customerChargeCents: 0 })).rejects.toThrow("pricing workflow");
    expect(await snapshot()).toEqual(before);
    expect(await s.t.query(api.queries.servicePriceOffers.forJob, { ...s.auth, jobId: jobs[1]._id })).toMatchObject({ recurring: true });
    expect(await s.t.query(api.queries.servicePriceOffers.forRequest, { ...s.auth, requestId: ids.requestId })).toMatchObject({ recurring: true });
    expect(await s.t.query(api.queries.servicePriceOffers.forClientRequest, { ...s.clientAuth, requestId: ids.requestId })).toEqual({ recurring: true, offer: null });
  });
});

describe("commercial request pricing backreferences", () => {
  it("rejects request-only offers and decisions when occurrence jobs link through an activated account", async () => {
    const s = await setup(true, true, true), a = await activate(s), jobs = await generate(s, a);
    expect(jobs.every(j => !j.sourceClientRequestId)).toBe(true);
    const old = await s.t.run(async ctx => {
      const id = await ctx.db.insert("servicePriceOffers", { companyId: s.companyId, clientRelationshipId: s.customer, clientRequestId: s.requestId!, version: 1, source: "direct_quote", status: "issued", createdByUserId: s.userId, createdAt: now, snapshot: { baseChargeCents: 100, addOns: [], totalCents: 100, currency: "usd", createdAt: now } });
      await ctx.db.patch(s.requestId!, { currentPriceOfferId: id });
      await ctx.db.patch(a.recurringContextId!, { status: "review_required", reviewReason: "Retained conflicting legacy offer" });
      return id;
    });
    const snapshot = () => s.t.run(async ctx => ({ request: await ctx.db.get(s.requestId!), offer: await ctx.db.get(old), context: await ctx.db.get(a.recurringContextId!), jobs: await ctx.db.query("jobs").collect(), obligations: await ctx.db.query("recurringObligations").collect(), issues: await ctx.db.query("proposalIssues").collect(), invoices: await ctx.db.query("invoices").collect() }));
    const before = await snapshot();
    await expect(s.t.mutation(api.mutations.servicePriceOffers.issue, { ...s.auth, requestId: s.requestId!, expectedRevision: 1, baseChargeCents: 100, addOns: [] })).rejects.toThrow("accepted recurring service terms");
    await expect(s.t.mutation(api.mutations.servicePriceOffers.recordOutsideAcceptance, { ...s.auth, offerId: old, expectedRevision: 1, evidenceNote: "Old legacy agreement" })).rejects.toThrow("accepted recurring service terms");
    for (const decision of ["accepted", "declined"] as const) await expect(s.t.mutation(api.mutations.servicePriceOffers.respond, { ...s.clientAuth, offerId: old, decision })).rejects.toThrow("accepted recurring service terms");
    expect(await s.t.query(api.queries.servicePriceOffers.forRequest, { ...s.auth, requestId: s.requestId! })).toMatchObject({ recurring: true });
    expect(await s.t.query(api.queries.servicePriceOffers.forClientRequest, { ...s.clientAuth, requestId: s.requestId! })).toEqual({ recurring: true, offer: null });
    expect(await snapshot()).toEqual(before);
  });
});

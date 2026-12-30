import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { buildInvoiceAddOnSnapshot } from "../invoiceAddOnLineItems";
import { resolveJobInvoiceablePricing } from "../jobPricing";
const modules = import.meta.glob("../../**/*.ts");
beforeEach(() => {
  vi.stubEnv("TOKEN_PEPPER", "activation-tests");
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("Unexpected external side effect"); }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
async function setup(commercial = false, propertyLinked = true, requestLinked = false) {
  const t = convexTest(schema, modules), now = Date.now();
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Company", timezone: "America/New_York", tier: "scrub_pro",
      subscriptionStatus: "active", subscriptionIdentityState: "verified", currentPeriodEnd: now + 86400000 });
    const foreign = await ctx.db.insert("companies", { name: "Foreign", timezone: "UTC" });
    async function staff(email: string, role: "owner" | "manager", company = companyId) {
      const userId = await ctx.db.insert("users", { companyId: company, name: email, email, role, status: "active", passwordHash: "unused",
        canManageSalesAndCommercial: true, canManageSchedule: role === "manager", canCreateJobs: role === "manager" });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup(email),
        createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 });
      return { userId, sessionToken: email };
    }
    const owner = await staff("owner@example.test", "owner"), otherOwner = await staff("other@example.test", "owner");
    const catalog = await ctx.db.insert("companyAddOns", { companyId, name: "Accepted extra", pricingMethod: "flat", priceCents: 1500,
      isActive: true, isPublic: true, displayOrder: 0, createdByUserId: owner.userId, createdAt: now, updatedAt: now });
    const manager = await staff("manager@example.test", "manager"), outsider = await staff("outside@example.test", "owner", foreign);
    const customer = await ctx.db.insert("clientRelationships", { companyId, displayName: "Customer", clientType: commercial ? "commercial" : "residential", status: "active", createdAt: now, updatedAt: now });
    const property = propertyLinked ? await ctx.db.insert("properties", { companyId, clientRelationshipId: customer, name: "Site", address: "1 Main",
      type: commercial ? "commercial" : "residential", amenities: [], active: true, accessInstructions: "PRIVATE ACCESS" }) : undefined;
    const request = requestLinked ? await ctx.db.insert("clientRequests", { companyId, clientRelationshipId: customer, propertyId: property,
      requesterName: "Customer", requesterEmail: "", propertySnapshot: { address: "1 Main" }, source: "manual", status: "new", createdAt: now }) : undefined;
    return { companyId, owner, otherOwner, manager, outsider, customer, property, request, catalog };
  });
  const created = await t.mutation(api.proposalWorkspace.save, { ...ids.owner, operationKey: "activation_create_0001", values: {
    title: "Agreed cleaning", serviceType: commercial ? "commercial" : "residential", propertyAddress: "1 Main", scopeOfWork: "Accepted public scope",
    serviceFrequency: commercial ? "weekly" : "one_time", ...(commercial ? { monthlyPriceCents: 15000 } : { oneTimePriceCents: 15000 }),
    addOnLineItems: [{ lineItemId: "accepted_extra", sourceType: "catalog", sourceCompanyAddOnId: ids.catalog, name: "Accepted extra", pricingMethod: "flat", unitPriceCents: 1500, billingCadence: commercial ? "monthly" : "one_time" }],
    presentation: { locale: "en" },
  } });
  const associated = await t.mutation(api.proposalWorkspace.associate, { ...ids.owner, proposalId: created.proposalId, expectedRevision: created.revision,
    operationKey: "activation_associate_0001", association: { clientRelationshipId: ids.customer, propertyId: ids.property, clientRequestId: ids.request }, acknowledgeDifferences: true });
  const review = await t.query(api.proposalPublishing.review, { ...ids.owner, proposalId: created.proposalId });
  const issued = await t.action(api.proposalDeliveryActions.publishProposal, { ...ids.owner, proposalId: created.proposalId,
    expectedRevision: associated.revision, reviewDigest: review.digest, operationKey: "activation_publish_0001", reviewed: true, method: "link", renew: false });
  await t.action(api.proposalDeliveryActions.respondToProposal, { token: issued.url!.split("/").pop()!, decision: "accepted" });
  return { t, ...ids, proposalId: created.proposalId, issueId: issued.issueId };
}
type S = Awaited<ReturnType<typeof setup>>;
const auth = (s: S) => ({ ...s.owner, proposalId: s.proposalId });
async function plan(s: S) { return (await s.t.query(api.proposalActivation.plan, auth(s)))!; }
async function schedule(s: S, extra: Record<string, any> = {}) {
  return s.t.mutation(api.proposalActivation.commit, { ...auth(s), intent: "one_time", expectedDigest: (await plan(s)).digest,
    confirmed: true, propertyId: s.property, scheduledDate: "2099-01-01", startTime: "09:00", durationMinutes: 60, ...extra });
}
async function counts(s: S) { return s.t.run(async ctx => Object.fromEntries(await Promise.all(
  (["jobs", "properties", "clientRequests", "commercialAccounts", "serviceAgreements", "invoices", "proposalActivations", "invoicePaymentAttempts"] as const)
    .map(async table => [table, (await ctx.db.query(table).collect()).length])))); }

describe("accepted proposal activation", () => {
  it("acceptance and repeated planning create no operational records or messages", async () => {
    const s = await setup(), before = await counts(s);
    expect(before.jobs).toBe(0); expect(before.proposalActivations).toBe(0);
    await plan(s); await plan(s); expect(await counts(s)).toEqual(before); expect(fetch).not.toHaveBeenCalled();
  });
  it("creates a request-free canonical job with immutable scope, exact price and invoiceable consent", async () => {
    const s = await setup();
    await s.t.run(ctx => ctx.db.patch(s.proposalId, { scopeOfWork: "Changed live scope", oneTimePriceCents: 99999, notes: "PRIVATE NOTES", addOnLineItems: [] }));
    await s.t.run(ctx => ctx.db.patch(s.catalog, { name: "Changed catalog", priceCents: 99999, isActive: false, internalNotes: "PRIVATE CATALOG" }));
    const p = await plan(s); expect(p.publicScope).toBe("Accepted public scope"); expect(p.amountCents).toBe(16500);
    const result = await schedule(s);
    const job = await s.t.run(ctx => ctx.db.get(result.jobId!));
    expect(job).toMatchObject({ sourceProposalId: s.proposalId, customerChargeCents: 16500, customerPricingSource: "accepted_proposal",
      acceptedServiceSnapshot: { publicScope: "Accepted public scope", proposalIssueId: s.issueId }, requiredAddOnSnapshots: [{ name: "Accepted extra" }] });
    expect(job?.notes).toBeUndefined(); expect(job?.sourceClientRequestId).toBeUndefined();
    expect(JSON.stringify(job?.acceptedServiceSnapshot)).not.toContain("PRIVATE");
    await s.t.run(ctx => ctx.db.patch(result.jobId!, { status: "approved", customerAddOnsFinalizedRevision: 1 }));
    expect(await s.t.run(ctx => resolveJobInvoiceablePricing(ctx, result.jobId!, s.companyId))).toMatchObject({ ok: true, totalCents: 16500 });
    expect((await counts(s)).invoices).toBe(0); expect((await counts(s)).invoicePaymentAttempts).toBe(0); expect(fetch).not.toHaveBeenCalled();
    await s.t.run(ctx => ctx.db.patch(s.property!, { address: "Updated CRM address" }));
    const invoiceId = await s.t.mutation(api.mutations.invoices.createFromJob, { ...s.owner, jobId: result.jobId! });
    expect(await s.t.run(ctx => ctx.db.get(invoiceId))).toMatchObject({ status: "draft", totalCents: 16500, serviceSnapshot: { address: "1 Main" } });
  });
  it("reuses a genuine request without creating another request and preserves the existing path", async () => {
    const s = await setup(false, true, true), before = await counts(s), result = await schedule(s);
    expect((await s.t.run(ctx => ctx.db.get(result.jobId!)))?.sourceClientRequestId).toBe(s.request);
    expect((await counts(s)).clientRequests).toBe(before.clientRequests);
    expect((await plan(s)).actions[0].result?.jobId).toBe(result.jobId);
  });
  it("requires explicit property creation, preserves ownership and deduplicates lost-response retries", async () => {
    const s = await setup(false, false);
    await expect(schedule(s)).rejects.toThrow("association");
    const first = await schedule(s, { createProperty: true });
    const replay = await schedule(s, { createProperty: true, expectedDigest: "lost-response-old-digest" });
    expect(replay).toEqual(first); expect((await counts(s)).properties).toBe(1); expect((await counts(s)).jobs).toBe(1);
  });
  it("concurrent staff use one semantic result even with different reviews", async () => {
    const s = await setup(), p = await plan(s);
    const args = { proposalId: s.proposalId, intent: "one_time" as const, expectedDigest: p.digest, confirmed: true,
      propertyId: s.property, scheduledDate: "2099-01-01", startTime: "09:00", durationMinutes: 60 };
    const results = await Promise.all([s.t.mutation(api.proposalActivation.commit, { ...s.owner, ...args }), s.t.mutation(api.proposalActivation.commit, { ...s.otherOwner, ...args })]);
    expect(results[0]).toEqual(results[1]); expect((await counts(s)).jobs).toBe(1); expect((await counts(s)).proposalActivations).toBe(1);
  });
  it("rejects stale review, missing confirmation, revoked capability and foreign tenant", async () => {
    const s = await setup(), p = await plan(s), before = await counts(s);
    await expect(schedule(s, { confirmed: false })).rejects.toThrow("confirmation");
    await s.t.run(ctx => ctx.db.patch(s.customer, { displayName: "Updated", updatedAt: Date.now() + 1 }));
    await expect(schedule(s, { expectedDigest: p.digest })).rejects.toThrow("stale");
    await expect(s.t.query(api.proposalActivation.plan, { ...s.outsider, proposalId: s.proposalId })).rejects.toThrow("unavailable");
    await s.t.run(ctx => ctx.db.patch(s.manager.userId, { canManageSchedule: false }));
    await expect(schedule(s, { ...s.manager })).rejects.toThrow("permission");
    expect(await counts(s)).toEqual(before);
  });
  it.each(["inactiveCustomer", "foreignProperty", "missingConsent", "withdrawnIssue", "invalidSession"] as const)("fails closed for %s", async mode => {
    const s = await setup();
    if (mode === "inactiveCustomer") await s.t.run(ctx => ctx.db.patch(s.customer, { status: "archived" }));
    if (mode === "foreignProperty") await s.t.run(ctx => ctx.db.patch(s.property!, { clientRelationshipId: undefined }));
    if (mode === "missingConsent") await s.t.run(ctx => ctx.db.patch(s.proposalId, { responseSource: undefined }));
    if (mode === "withdrawnIssue") await s.t.run(ctx => ctx.db.patch(s.issueId, { withdrawnAt: Date.now() }));
    if (mode === "invalidSession") await expect(schedule(s, { sessionToken: "invalid" })).rejects.toThrow();
    else { expect(await s.t.query(api.proposalActivation.plan, auth(s))).toBeNull();
      await expect(schedule(s, { expectedDigest: "unverified" })).rejects.toThrow(); }
    expect((await counts(s)).jobs).toBe(0);
  });
  it("requires customer management for property creation and distinct account/agreement capabilities", async () => {
    const s = await setup(false, false);
    const p = await s.t.query(api.proposalActivation.plan, { ...s.manager, proposalId: s.proposalId });
    expect(p?.canCreateProperty).toBe(false);
    await expect(schedule(s, { ...s.manager, createProperty: true, expectedDigest: p!.digest })).rejects.toThrow("association");
    const c = await setup(true);
    const cp = await c.t.query(api.proposalActivation.plan, { ...c.manager, proposalId: c.proposalId });
    expect(cp?.actions.every(a => a.reason === "permission")).toBe(true);
  });
  it("preserves supported commercial monthly terms in request-free accounts and agreements", async () => {
    const s = await setup(true);
    const first = await plan(s); expect(first.basis).toBe("fixed_monthly");
    await s.t.run(ctx => ctx.db.patch(s.proposalId, { monthlyPriceCents: 99999, scopeOfWork: "Changed", addOnLineItems: [], notes: "PRIVATE" }));
    const accountResult = await s.t.mutation(api.proposalActivation.commit, { ...auth(s), intent: "commercial", expectedDigest: first.digest, confirmed: true });
    const next = await plan(s);
    const agreementResult = await s.t.mutation(api.proposalActivation.commit, { ...auth(s), intent: "agreement", expectedDigest: next.digest, confirmed: true });
    const account = await s.t.run(ctx => ctx.db.get(accountResult.accountId!));
    const agreement = await s.t.run(ctx => ctx.db.get(agreementResult.agreementId!));
    expect(account).toMatchObject({ contractAmountCents: 15000, serviceFrequency: "weekly", serviceAgreementId: agreementResult.agreementId });
    expect(agreement).toMatchObject({ status: "draft", contractAmountCents: 16500, scopeOfWork: "Accepted public scope", commercialAccountId: accountResult.accountId });
    expect(agreement?.notes).toBeUndefined();
    expect((await s.t.run(ctx => buildInvoiceAddOnSnapshot(ctx, account))).items).toMatchObject([{ name: "Accepted extra", lineTotalCents: 1500 }]);
    const display = await s.t.query(api.queries.commercialAccounts.getById, { ...s.owner, accountId: accountResult.accountId! });
    expect(display?.linkedProperty?._id).toBe(s.property);
    const lineId = display!.sourceProposal!.addOnLineItems[0].lineItemId;
    expect(lineId).toContain(String(s.issueId));
    const scheduleId = await s.t.mutation(api.mutations.commercialSchedules.create, { ...s.owner,
      commercialAccountId: accountResult.accountId!, propertyId: s.property, title: "Weekly", frequency: "weekly",
      daysOfWeek: [4], startDate: "2099-01-01", addOnSelections: [{ sourceProposalLineItemId: lineId, executionApplicability: "every_job" }] });
    await s.t.mutation(api.mutations.commercialSchedules.generateCommercialJobsFromSchedule, { ...s.owner,
      commercialScheduleId: scheduleId, startDate: "2099-01-01", endDate: "2099-01-07" });
    const jobs = await s.t.run(ctx => ctx.db.query("jobs").collect());
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].acceptedServiceSnapshot).toMatchObject({ publicScope: "Accepted public scope", proposalIssueId: s.issueId });
    await expect(s.t.mutation(api.mutations.commercialAccounts.update, { ...s.owner, accountId: accountResult.accountId!,
      clientName: "Customer", clientRelationshipId: s.customer, serviceAddress: "1 Main", contractAmountCents: 99999,
      serviceFrequency: "weekly", status: "active" })).rejects.toThrow("amendment");
    expect((await counts(s)).clientRequests).toBe(0); expect((await counts(s)).invoices).toBe(0); expect(fetch).not.toHaveBeenCalled();
  });
  it("rolls back explicit property creation on invalid schedule and rechecks revoked sessions/subscriptions", async () => {
    const s = await setup(false, false), p = await plan(s), before = await counts(s);
    await expect(schedule(s, { createProperty: true, scheduledDate: "2099-02-30" })).rejects.toThrow("schedule");
    expect(await counts(s)).toEqual(before);
    await s.t.run(ctx => ctx.db.patch(s.companyId, { subscriptionStatus: "canceled" }));
    await expect(schedule(s, { createProperty: true, expectedDigest: p.digest })).rejects.toThrow("subscription");
    expect(await counts(s)).toEqual(before);
    await s.t.run(async ctx => {
      const sessions = await ctx.db.query("authSessions").collect();
      for (const session of sessions) if (session.userId === s.owner.userId) await ctx.db.patch(session._id, { revokedAt: Date.now() });
    });
    await expect(s.t.query(api.proposalActivation.plan, auth(s))).rejects.toThrow();
  });
  it("blocks unsupported recurring activation and unverified existing records instead of duplicating", async () => {
    const s = await setup();
    await s.t.run(async ctx => {
      const issue = (await ctx.db.get(s.issueId))!;
      await ctx.db.patch(s.issueId, { content: { ...issue.content, proposal: { ...issue.content.proposal, serviceFrequency: "weekly" } } });
    });
    expect((await plan(s)).actions[0].reason).toBe("unsupported");
    await expect(schedule(s)).rejects.toThrow("unsupported");
    const c = await setup(true);
    await c.t.run(ctx => ctx.db.insert("commercialAccounts", { companyId: c.companyId, sourceProposalId: c.proposalId, clientName: "Old", status: "active", createdAt: Date.now(), updatedAt: Date.now() }));
    expect((await plan(c)).actions.find(a => a.intent === "commercial")?.reason).toBe("existingReview");
  });
});

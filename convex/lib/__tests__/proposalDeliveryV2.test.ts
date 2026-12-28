import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashTokenForLookup } from "../tokenHash";
import { isClientVisibleProposal } from "../clientProposalVisibility";
const modules = import.meta.glob("../../**/*.ts");
const work = api.proposalWorkspace;
beforeEach(() => {
  vi.stubEnv("TOKEN_PEPPER", "proposal-workspace-pepper");
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "true");
  vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("Unexpected network side effect"); }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
async function setup() {
  const t = convexTest(schema, modules); const now = Date.now();
  const ids = await t.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Company", timezone: "UTC", tier: "scrub_pro", subscriptionStatus: "active", subscriptionIdentityState: "verified", currentPeriodEnd: now + 86400000 });
    const foreign = await ctx.db.insert("companies", { name: "Foreign", timezone: "UTC" });
    async function staff(email: string, role: "owner" | "manager", sales?: boolean, company = companyId) {
      const userId = await ctx.db.insert("users", { companyId: company, status: "active", email, name: email, passwordHash: "unused", role, canManageSalesAndCommercial: sales });
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup(email), createdAt: now, lastUsedAt: now, expiresAt: now + 86400000, idleExpiresAt: now + 86400000 });
      return { userId, sessionToken: email };
    }
    const owner = await staff("owner@example.test", "owner"); const sales = await staff("sales@example.test", "manager", true);
    const denied = await staff("denied@example.test", "manager"); const other = await staff("other@example.test", "owner", false, foreign);
    const customer = await ctx.db.insert("clientRelationships", { companyId, displayName: "Sam", clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    const otherCustomer = await ctx.db.insert("clientRelationships", { companyId, displayName: "Other", clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    const foreignCustomer = await ctx.db.insert("clientRelationships", { companyId: foreign, displayName: "Foreign", clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    const property = await ctx.db.insert("properties", { companyId, clientRelationshipId: customer, name: "Home", address: "1 Main", type: "residential", active: true, amenities: [], accessInstructions: "Never disclose" });
    const request = await ctx.db.insert("clientRequests", { companyId, clientRelationshipId: customer, propertyId: property, requesterName: "Sam", requesterEmail: "", propertySnapshot: { address: "1 Main" }, createdAt: now, status: "new", source: "manual" });
    return { companyId, owner, sales, denied, other, customer, otherCustomer, foreignCustomer, property, request };
  });
  return { t, ...ids };
}
type Setup = Awaited<ReturnType<typeof setup>>;
const blank = { title: "", addOnLineItems: [] };
const key = (n: number) => `proposal_operation_${String(n).padStart(6, "0")}`;
async function create(s: Setup, n = 1, values = blank) { return s.t.mutation(work.save, { ...s.owner, operationKey: key(n), values }); }
async function counts(s: Setup) {
  return s.t.run(async ctx => Object.fromEntries(await Promise.all((["proposals", "clientRelationships", "clientRequests", "properties", "smartEstimates", "smartEstimateRevisions", "walkthroughs", "serviceAgreements", "commercialSchedules", "residentialSchedules", "jobs", "invoices", "notifications", "clientUsers", "proposalIssues", "transactionalDocumentDeliveryAttempts"] as const).map(async table => [table, (await ctx.db.query(table).collect()).length]))));
}
const op = (s: Setup, row: Awaited<ReturnType<typeof create>>, n: number) => ({ ...s.owner, proposalId: row.proposalId, expectedRevision: row.revision, operationKey: key(n) });

async function ready(s: Setup) {
  const a = await create(s);
  const b = await s.t.mutation(work.save, { ...op(s, a, 2), values: { title: "Cleaning offer", scopeOfWork: "Clean floors", propertyAddress: "1 Main", serviceType: "residential", oneTimePriceCents: 15000, addOnLineItems: [], presentation: { locale: "en" } } });
  return s.t.mutation(work.associate, { ...op(s, b, 3), association: { clientRelationshipId: s.customer }, acknowledgeDifferences: true });
}
async function publish(s: Setup, id: Awaited<ReturnType<typeof create>>["proposalId"], n: number, method: "link" | "portal" = "link", renew = false) {
  const review = await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: id });
  return s.t.action(api.proposalDeliveryActions.publishProposal, { ...s.owner, proposalId: id, expectedRevision: review.revision, reviewDigest: review.digest, operationKey: key(n), reviewed: true, method, renew });
}
async function portal(s: Setup) {
  return s.t.run(async ctx => {
    const clientUserId = await ctx.db.insert("clientUsers", { email: "client@example.test", passwordHash: "unused", displayName: "Sam", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    await ctx.db.patch(s.customer, { clientUserId });
    await ctx.db.insert("authSessions", { principalType: "client", clientUserId, version: 1, tokenHash: await hashTokenForLookup("portal"), createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400000, idleExpiresAt: Date.now() + 86400000 });
    return { clientUserId, sessionToken: "portal" };
  });
}
const token = (url: string | undefined) => url!.split("/").pop()!;
describe("connected proposal delivery", () => {
  it("previews saved associations with local content and rejects foreign or issued preview sources", async () => {
    const s = await setup(); const a = await ready(s); const before = await counts(s);
    const preview = await s.t.query(work.preview, { ...s.owner, proposalId: a.proposalId, values: { ...blank, title: "Local title" } });
    expect(preview.clientName).toBe("Sam"); expect(preview.proposal.title).toBe("Local title");
    await expect(s.t.query(work.preview, { ...s.other, proposalId: a.proposalId, values: blank })).rejects.toThrow("unavailable");
    expect(await counts(s)).toEqual(before);
    const issued = await publish(s, a.proposalId, 40);
    const detail = await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId });
    expect(detail?.issueNumber).toBe(1); expect(detail?.preview.clientName).toBe("Sam");
    await expect(s.t.query(work.preview, { ...s.owner, proposalId: a.proposalId, values: blank })).rejects.toThrow("unavailable");
  });
  it("requires complete reviewed identity and channel prerequisites without creating records", async () => {
    const s = await setup(); const a = await create(s); const before = await counts(s);
    const review = await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: a.proposalId });
    expect(review.linkMissing).toEqual(expect.arrayContaining(["customer", "title", "scope", "location", "serviceType", "price"]));
    await expect(publish(s, a.proposalId, 4)).rejects.toThrow("customer");
    expect(await counts(s)).toEqual(before); expect(fetch).not.toHaveBeenCalled();
  });
  it("issues an email-free/request-free/property-free link and recovers one immutable issue", async () => {
    const s = await setup(); const a = await ready(s); const before = await counts(s);
    const review = await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: a.proposalId });
    expect(review.linkMissing).toEqual([]); expect(review.emailMissing).toContain("email"); expect(review.portalMissing).toContain("portal");
    const args = { ...s.owner, proposalId: a.proposalId, expectedRevision: review.revision, reviewDigest: review.digest, operationKey: key(4), reviewed: true as const, method: "link" as const, renew: false };
    const result = await s.t.action(api.proposalDeliveryActions.publishProposal, args);
    expect(await s.t.action(api.proposalDeliveryActions.publishProposal, args)).toEqual(result);
    const publicView = await s.t.action(api.proposalDeliveryActions.getProposalByToken, { token: token(result.url) });
    expect(publicView).toMatchObject({ clientName: "Sam", proposal: { title: "Cleaning offer", status: "sent", oneTimePriceCents: 15000 } });
    expect(await counts(s)).toEqual({ ...before, proposalIssues: before.proposalIssues + 1, transactionalDocumentDeliveryAttempts: before.transactionalDocumentDeliveryAttempts + 1 });
    expect(fetch).not.toHaveBeenCalled();
    await s.t.run(ctx => ctx.db.patch(s.customer, { displayName: "Changed CRM name" }));
    expect((await s.t.action(api.proposalDeliveryActions.getProposalByToken, { token: token(result.url) })).clientName).toBe("Sam");
  });
  it("rejects stale review and cross-company or revoked sales access atomically", async () => {
    const s = await setup(); const a = await ready(s);
    const r = await s.t.query(api.proposalPublishing.review, { ...s.sales, proposalId: a.proposalId });
    const args = { ...s.sales, proposalId: a.proposalId, expectedRevision: r.revision, reviewDigest: r.digest, operationKey: key(4), reviewed: true as const, method: "link" as const, renew: false };
    await s.t.run(ctx => ctx.db.patch(s.customer, { email: "new@example.test" }));
    await expect(s.t.action(api.proposalDeliveryActions.publishProposal, args)).rejects.toThrow("changed");
    await expect(s.t.action(api.proposalDeliveryActions.publishProposal, { ...args, ...s.other })).rejects.toThrow();
    await s.t.run(ctx => ctx.db.patch(s.sales.userId, { canManageSalesAndCommercial: false }));
    await expect(s.t.action(api.proposalDeliveryActions.publishProposal, args)).rejects.toThrow();
    expect((await counts(s)).proposalIssues).toBe(0);
  });
  it("expires, renews, revokes and withdraws links without replacing issue content", async () => {
    const s = await setup(); const a = await ready(s); const first = await publish(s, a.proposalId, 4);
    const original = await s.t.run(ctx => ctx.db.get(first.issueId));
    await s.t.run(ctx => ctx.db.patch(first.issueId, { tokenCreatedAt: Date.now() - 61 * 86400000 }));
    expect(await s.t.action(api.proposalDeliveryActions.getProposalByToken, { token: token(first.url) })).toBeNull();
    await expect(publish(s, a.proposalId, 5)).rejects.toThrow("expired");
    const second = await publish(s, a.proposalId, 6, "link", true); expect(second.issueId).toBe(first.issueId); expect(second.url).not.toBe(first.url);
    expect(await s.t.action(api.proposalDeliveryActions.getProposalByToken, { token: token(first.url) })).toBeNull();
    expect((await s.t.run(ctx => ctx.db.get(second.issueId)))?.content).toEqual(original?.content);
    await s.t.mutation(api.proposalPublishing.revokeLink, { ...s.owner, proposalId: a.proposalId, expectedRevision: second.revision });
    expect(await s.t.action(api.proposalDeliveryActions.getProposalByToken, { token: token(second.url) })).toBeNull();
    const third = await publish(s, a.proposalId, 7);
    await s.t.mutation(api.mutations.proposals.returnProposalToDraft, { ...s.owner, proposalId: a.proposalId, expectedProposalRevision: third.revision });
    expect(await s.t.action(api.proposalDeliveryActions.getProposalByToken, { token: token(third.url) })).toBeNull();
    await expect(s.t.action(api.proposalDeliveryActions.respondToProposal, { token: token(third.url), decision: "accepted" })).rejects.toThrow();
  });
  it("publishes to the portal only explicitly, with authenticated issue-bound decisions", async () => {
    const s = await setup(); const a = await ready(s); const client = await portal(s);
    const link = await publish(s, a.proposalId, 4);
    expect((await s.t.query(api.queries.clientPortal.getClientDocuments, client)).proposals).toEqual([]);
    await expect(s.t.query(api.clientProposals.get, { ...client, proposalId: a.proposalId })).rejects.toThrow();
    const published = await publish(s, a.proposalId, 5, "portal"); expect(published.url).toBeUndefined(); expect(published.issueId).toBe(link.issueId);
    expect((await s.t.query(api.queries.clientPortal.getClientDocuments, client)).proposals).toHaveLength(1);
    const doc = await s.t.query(api.clientProposals.get, { ...client, proposalId: a.proposalId });
    await s.t.mutation(api.clientProposals.respond, { ...client, proposalId: a.proposalId, issueId: doc.issueId, decision: "accepted" });
    await s.t.mutation(api.clientProposals.respond, { ...client, proposalId: a.proposalId, issueId: doc.issueId, decision: "declined" });
    expect((await s.t.query(api.clientProposals.get, { ...client, proposalId: a.proposalId })).status).toBe("accepted");
    await s.t.run(ctx => ctx.db.patch(s.customer, { clientUserId: undefined }));
    await expect(s.t.query(api.clientProposals.get, { ...client, proposalId: a.proposalId })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("records request-optional bearer decisions and requires explicit operational association", async () => {
    const s = await setup(); const a = await ready(s); const link = await publish(s, a.proposalId, 4);
    await s.t.action(api.proposalDeliveryActions.respondToProposal, { token: token(link.url), decision: "accepted" });
    const accepted = await s.t.run(ctx => ctx.db.get(a.proposalId)); expect(accepted?.status).toBe("accepted"); expect(accepted?.clientRequestId).toBeUndefined();
    const before = await counts(s);
    await expect(s.t.mutation(api.mutations.serviceAgreements.createDraftFromAcceptedProposal, { ...s.owner, proposalId: a.proposalId })).rejects.toThrow("Associate");
    expect(await counts(s)).toEqual(before);
    const associated = await s.t.mutation(work.associateOperationalRequest, { ...s.owner, proposalId: a.proposalId, expectedRevision: accepted!.updatedAt, requestId: s.request, operationKey: key(5) });
    expect(associated.status).toBe("saved");
    expect((await s.t.run(ctx => ctx.db.get(a.proposalId)))?.responseIssueId).toBe(link.issueId);
  });
  it("imports only reviewed scope and preserves private metadata and manual scope", async () => {
    const s = await setup(); const a = await ready(s);
    const source = await s.t.run(ctx => ctx.db.insert("walkthroughs", { companyId: s.companyId, title: "Site review", walkthroughType: "residential", status: "completed", editRevision: 1,
      scopeNotes: "Clean entry and floors", proposalReadyScopeText: "Clean entry and floors", accessNotes: "Secret code", staffingNotes: "Private staffing", riskNotes: "Private risk", photos: [{ url: "https://private.example.test/photo", caption: "Private caption", uploadedAt: 1 }], createdAt: 1, updatedAt: 1 }));
    const args = { ...op(s, a, 4), walkthroughId: source, sourceRevision: 1, mode: "append" as const };
    const imported = await s.t.mutation(work.importScope, args);
    expect(await s.t.mutation(work.importScope, args)).toMatchObject({ status: "recovered", revision: imported.revision });
    const row = await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId });
    expect(row?.values.scopeOfWork).toBe("Clean floors\n\nClean entry and floors");
    for (const text of ["Secret code", "Private staffing", "Private risk", "Private caption", "private.example.test"]) expect(JSON.stringify(row?.preview)).not.toContain(text);
    const kept = await s.t.mutation(work.importScope, { ...op(s, imported, 6), walkthroughId: source, sourceRevision: 1, mode: "keep" });
    expect(kept.revision).toBe(imported.revision);
    const repeated = await s.t.mutation(work.importScope, { ...op(s, kept, 7), walkthroughId: source, sourceRevision: 1, mode: "append" });
    expect(repeated.revision).toBe(imported.revision);
    const replaced = await s.t.mutation(work.importScope, { ...op(s, repeated, 8), walkthroughId: source, sourceRevision: 1, mode: "replace" });
    expect((await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }))?.values.scopeOfWork).toBe("Clean entry and floors");
    await s.t.run(ctx => ctx.db.patch(source, { editRevision: 2 }));
    await expect(s.t.mutation(work.importScope, { ...op(s, replaced, 5), walkthroughId: source, sourceRevision: 1, mode: "replace" })).rejects.toThrow("scopeUnavailable");
  });
  it("reuses immutable approval reconciliation, preserves manual lines and rejects edited managed lines", async () => {
    const s = await setup(); const a = await ready(s);
    const bound = await s.t.mutation(work.associate, { ...op(s, a, 4), association: { clientRequestId: s.request }, acknowledgeDifferences: true });
    const manual = { lineItemId: "manual", name: "Manual detail", sourceType: "custom" as const, pricingMethod: "flat" as const, unitPriceCents: 3000, billingCadence: "one_time" as const };
    const row = await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId });
    const withManual = await s.t.mutation(work.save, { ...op(s, bound, 5), values: { ...row!.values, notes: "Keep notes", addOnLineItems: [manual] } });
    const estimateId = await s.t.run(ctx => ctx.db.insert("smartEstimates", { companyId: s.companyId, clientRequestId: s.request, propertyId: s.property, clientRelationshipId: s.customer, draftRevision: 1,
      input: { strategy: "flat", cadence: "one_time", baseCents: 20000 }, serviceContext: { quoteBasis: "one_time" }, addOnSelections: [{ line: { ...manual, lineItemId: "approved", name: "Approved extra", unitPriceCents: 1000 }, chargeBasis: "one_time" }] }));
    const revisionId = await s.t.mutation(api.mutations.smartEstimates.previewApprove, { ...s.owner, estimateId, expectedDraftRevision: 1, snapshotVersion: 2, proposal: { proposalId: a.proposalId, expectedProposalRevision: withManual.revision } });
    const args = { ...s.owner, estimateId, revisionId, proposalId: a.proposalId, expectedProposalRevision: withManual.revision };
    const plan = await s.t.mutation(api.mutations.smartEstimates.previewTransfer, args);
    const applied = await s.t.mutation(api.mutations.smartEstimates.previewApply, { ...args, expectedPreview: plan.digest });
    expect(await s.t.mutation(api.mutations.smartEstimates.previewApply, { ...args, expectedPreview: plan.digest })).toBe(applied);
    const current = (await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }))!;
    expect(current.values.notes).toBe("Keep notes"); expect(current.values.addOnLineItems[0]).toEqual(manual);
    const managedId = current.values.addOnLineItems[1].lineItemId;
    const values = { ...current.values, addOnLineItems: current.values.addOnLineItems.map(line => line.lineItemId === managedId ? { ...line, unitPriceCents: 1500 } : line) };
    await expect(s.t.mutation(work.save, { ...s.owner, proposalId: a.proposalId, expectedRevision: applied, operationKey: key(6), values })).rejects.toThrow("Confirm switching");
    const edited = await s.t.mutation(work.save, { ...s.owner, proposalId: a.proposalId, expectedRevision: applied, operationKey: key(7), values, confirmedEstimateRevisionId: revisionId });
    const conflict = await s.t.mutation(api.mutations.smartEstimates.previewTransfer, { ...args, expectedProposalRevision: edited.revision });
    expect(conflict.conflicts).toBe(1); expect(conflict.changes.find(item => item.selectionId === "approved")?.proposalLineId).toBe(managedId);
  });
  it("retains the exact recurring quote as version two without flattening it or allowing issuance", async () => {
    const s = await setup(); const a = await ready(s);
    const bound = await s.t.mutation(work.associate, { ...op(s, a, 4), association: { clientRequestId: s.request }, acknowledgeDifferences: true });
    const line = (id: string, price: number, basis: "per_service" | "one_time" | "monthly", firstService = false) => ({ line: { lineItemId: id, name: id, sourceType: "custom" as const, pricingMethod: "flat" as const, unitPriceCents: price, billingCadence: basis === "monthly" ? "monthly" as const : "one_time" as const }, chargeBasis: basis, firstService });
    const estimateId = await s.t.run(ctx => ctx.db.insert("smartEstimates", { companyId: s.companyId, clientRequestId: s.request, propertyId: s.property, clientRelationshipId: s.customer, draftRevision: 1,
      input: { strategy: "flat", cadence: "one_time", baseCents: 15000 }, serviceContext: { quoteBasis: "per_service", frequency: "weekly" }, addOnSelections: [line("Recurring", 1500, "per_service"), line("Initial", 5000, "one_time", true), line("Monthly", 2500, "monthly")] }));
    const revisionId = await s.t.mutation(api.mutations.smartEstimates.previewApprove, { ...s.owner, estimateId, expectedDraftRevision: 1, snapshotVersion: 2 });
    await expect(s.t.mutation(api.mutations.smartEstimates.previewTransfer, { ...s.owner, estimateId, revisionId, proposalId: a.proposalId, expectedProposalRevision: bound.revision })).rejects.toThrow("Recurring per-service");
    const kept = await s.t.mutation(work.retainRecurringQuote, { ...op(s, bound, 5), revisionId });
    const row = await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId });
    expect(row?.recurringQuote).toMatchObject({ version: 2, revisionId, quote: { firstService: { first: { knownCents: 21500 }, subsequent: { knownCents: 16500 } }, extras: { monthly: { knownCents: 2500 } } } });
    expect(row?.values.oneTimePriceCents).toBe(15000); expect(row?.values.monthlyPriceCents).toBeUndefined();
    await expect(publish(s, kept.proposalId, 6)).rejects.toThrow("recurring");
    expect((await counts(s)).proposalIssues).toBe(0);
  });
  it("delivers by reviewed preliminary email without a request or portal publication", async () => {
    const s = await setup(); const a = await ready(s); const client = await portal(s);
    vi.stubEnv("RESEND_API_KEY", "test-key"); vi.stubEnv("RESEND_FROM_EMAIL", "sender@example.test");
    const values = (await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }))!.values;
    await s.t.mutation(work.save, { ...op(s, a, 4), values: { ...values, preliminaryEmail: "recipient@example.test" } });
    const review = await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: a.proposalId });
    expect(review.emailMissing).toEqual([]); expect(review.recipient).toBe("recipient@example.test");
    const sent: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: any, init: any) => { sent.push(init.body); return new Response(JSON.stringify({ id: "provider-id" }), { status: 200 }); }));
    await s.t.action(api.proposalDeliveryActions.sendProposal, { ...s.owner, proposalId: a.proposalId, expectedRecipientEmail: review.recipient!, expectedProposalRevision: review.revision, expectedReviewDigest: review.digest });
    expect(sent).toHaveLength(1); expect(sent[0]).toContain("recipient@example.test");
    const row = await s.t.run(ctx => ctx.db.get(a.proposalId)); expect(row?.status).toBe("sent"); expect(row?.clientRequestId).toBeUndefined();
    expect((await s.t.query(api.queries.clientPortal.getClientDocuments, client)).proposals).toEqual([]);
  });
  it("locks unknown email results and recovers the prepared immutable issue on explicit retry", async () => {
    const s = await setup(); const a = await ready(s);
    vi.stubEnv("RESEND_API_KEY", "test-key"); vi.stubEnv("RESEND_FROM_EMAIL", "sender@example.test");
    await s.t.run(ctx => ctx.db.patch(s.customer, { email: "recipient@example.test" }));
    const before = await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: a.proposalId });
    const send = (review: typeof before) => s.t.action(api.proposalDeliveryActions.sendProposal, { ...s.owner, proposalId: a.proposalId, expectedRecipientEmail: review.recipient!, expectedProposalRevision: review.revision, expectedReviewDigest: review.digest });
    vi.stubGlobal("fetch", vi.fn(async () => { throw Error("Lost provider response"); }));
    await expect(send(before)).rejects.toThrow("unknown");
    const frozen = (await s.t.run(ctx => ctx.db.query("proposalIssues").first()))!.content;
    await s.t.run(ctx => ctx.db.patch(s.companyId, { name: "Later branding" }));
    const pending = await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: a.proposalId }); expect(pending.content).toEqual(frozen); expect(pending.pending).toBe(true); expect(pending.canRetryEmail).toBe(true); expect(pending.revision).toBeGreaterThan(before.revision);
    expect((await s.t.run(ctx => ctx.db.query("proposalIssues").collect()))).toHaveLength(1);
    await expect(s.t.mutation(work.save, { ...s.owner, proposalId: a.proposalId, expectedRevision: pending.revision, operationKey: key(4), values: { ...blank, title: "Cannot edit" } })).rejects.toThrow("readOnly");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "provider-id" }), { status: 200 })));
    await send(pending);
    const issues = await s.t.run(ctx => ctx.db.query("proposalIssues").collect()); expect(issues).toHaveLength(1); expect(issues[0].issuedAt).toBeDefined();
    expect((await s.t.query(api.proposalPublishing.review, { ...s.owner, proposalId: a.proposalId })).revision).toBeGreaterThan(pending.revision);
  });
  it("retains sales-work release controls without blocking private proposal preparation", async () => {
    const s = await setup(); const a = await ready(s);
    vi.stubEnv("SCRUB_SMART_ESTIMATES_RELEASE_ENABLED", "false"); vi.stubEnv("SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID", undefined);
    expect((await s.t.query(work.access, s.owner)).salesWorkEnabled).toBe(false);
    await expect(s.t.query(work.salesSources, { ...s.owner, kind: "estimate", paginationOpts: { cursor: null, numItems: 25 } })).rejects.toThrow("disabled");
    expect((await s.t.query(work.get, { ...s.owner, proposalId: a.proposalId }))?.proposalId).toBe(a.proposalId);
  });
  it("does not add portal publication when a request-origin draft is issued by the new link method", async () => {
    const s = await setup(); const client = await portal(s);
    const proposalId = await s.t.mutation(api.mutations.proposals.createProposalFromLead, { ...s.owner, clientRequestId: s.request });
    await publish(s, proposalId, 4);
    expect((await s.t.query(api.queries.clientPortal.getClientDocuments, client)).proposals).toEqual([]);
    await publish(s, proposalId, 5, "portal");
    expect((await s.t.query(api.queries.clientPortal.getClientDocuments, client)).proposals).toHaveLength(1);
  });
});


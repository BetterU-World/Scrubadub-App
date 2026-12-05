import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { createHash } from "node:crypto";
import schema from "../../schema";
import { hashTokenForLookup } from "../tokenHash";
const control = vi.hoisted(() => ({ current: null as any, history: [] as any[], documents: [] as any[] }));
vi.mock("../../../shared/legal/release", () => ({ get approvedLegalRelease() { return control.current; }, previouslyPublishedLegalReleases: control.history }));
vi.mock("../../../shared/legal/documents", () => ({ legalDocumentPayloads: control.documents }));
const modules = import.meta.glob("../../**/*.ts");
const accept = makeFunctionReference<"mutation">("legalDocuments:accept");
const current = makeFunctionReference<"query">("legalDocuments:current");
const version = makeFunctionReference<"query">("legalDocuments:version");
const NOW = Date.parse("2026-12-05T12:00:00Z");
function documents(ver: string) {
  for (const kind of ["terms", "privacy"]) for (const locale of ["en", "es"]) {
    const content = `${kind} final text ${locale} ${ver}`;
    control.documents.push({ kind, locale, version: ver, stage: "final", title: kind, content, sha256: createHash("sha256").update(content).digest("hex"), sourceRef: "synthetic reviewed fixture", sourceSha256: "a".repeat(64), capturedOn: "2026-12-05", subscriptionsHeading: null });
  }
}
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.stubEnv("SCRUB_ENABLE_LEGAL_PUBLICATION", "true"); vi.stubEnv("SCRUB_ENABLE_PROSPECTIVE_LEGAL_ACCEPTANCE", "true");
  control.documents.splice(0); control.history.splice(0); documents("test-v2");
  control.current = { version: "test-v2", recurringTermsVersion: "recurring-test-v2", publishedAt: NOW - 1000, effectiveAt: NOW + 86400000,
    publicationReadiness: { scope: "Synthetic test scope", evidenceRef: "synthetic:founder-disposition", decidedAt: NOW - 2000,
      contact: "email_sufficient_for_scope", mandatoryRequirements: "satisfied", review: "founder_risk_accepted_without_attorney_review", unresolvedMaterialQuestions: [] },
    companyTermsAcceptance: true };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
async function fixture(role: "owner" | "manager" | "cleaner" | "maintenance" | "affiliate" = "owner") {
  const t = convexTest(schema, modules);
  const companyId = await t.run(ctx => ctx.db.insert("companies", { name: "Legal fixture", timezone: "UTC", subscriptionStatus: "canceled" }));
  const foreign = await t.run(ctx => ctx.db.insert("companies", { name: "Other company", timezone: "UTC" }));
  const userId = await t.run(ctx => ctx.db.insert("users", { companyId, role, status: "active", name: "Synthetic", email: "synthetic@example.test", passwordHash: "unused-test-hash" }));
  const sessionId = await t.run(async ctx => ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1, tokenHash: await hashTokenForLookup("legal-test-token"), createdAt: NOW, lastUsedAt: NOW, expiresAt: NOW + 86400000, idleExpiresAt: NOW + 86400000 }));
  const old = await t.run(ctx => ctx.db.insert("subscriptionCheckoutConsents", { stripeCheckoutSessionId: "cs_historical", stripeCustomerId: "cus_historical", stripeSubscriptionId: "sub_historical", termsVersion: "scrub-recurring-2026-11-11-v1", disclosure: "Frozen disclosure", consentText: "Frozen consent", stripeEventId: "evt_historical", completedEventAt: NOW - 100, recordedAt: NOW - 100 }));
  const attempt = await t.run(ctx => ctx.db.insert("subscriptionCheckoutAttempts", { companyId, ownerId: userId, ownerEmail: "synthetic@example.test", plan: "team", priceId: "price_frozen", fingerprint: "frozen_fingerprint", termsVersion: "scrub-recurring-2026-11-11-v1", status: "open", createdAt: NOW - 100, leaseUntil: NOW + 100, leaseToken: "test-lease", disclosure: "old disclosure", consentText: "old terms", trialDays: 0 }));
  const doc = control.documents.find(d => d.kind === "terms" && d.locale === "es")!;
  const args = { companyId, sessionToken: "legal-test-token", version: doc.version, locale: "es", purpose: "company_terms", affirmative: true, payloadSha256: doc.sha256 };
  return { t, companyId, foreign, userId, sessionId, old, attempt, doc, args };
}
it("records explicit prospective acceptance for the authenticated owner, with server time and immutable idempotence", async () => {
  const f = await fixture(); const before = await f.t.run(async ctx => ({ consent: await ctx.db.get(f.old), attempt: await ctx.db.get(f.attempt), company: await ctx.db.get(f.companyId) }));
  const first = await f.t.mutation(accept, f.args); const retry = await f.t.mutation(accept, f.args);
  expect(first).toEqual({ acceptedAt: NOW, alreadyRecorded: false }); expect(retry).toEqual({ acceptedAt: NOW, alreadyRecorded: true });
  const records = await f.t.run(ctx => ctx.db.query("legalAcceptances").collect());
  expect(records).toHaveLength(1); expect(records[0]).toMatchObject({ userId: f.userId, companyId: f.companyId, payloadSha256: f.doc.sha256, locale: "es", acceptedAt: NOW, effectiveAt: NOW + 86400000, purpose: "company_terms", documentPath: "/legal/terms/test-v2/es" });
  expect(await f.t.run(async ctx => ({ consent: await ctx.db.get(f.old), attempt: await ctx.db.get(f.attempt), company: await ctx.db.get(f.companyId) }))).toEqual(before);
});
it.each(["manager", "cleaner", "maintenance", "affiliate"] as const)("rejects %s even with a valid same-company session", async role => {
  const f = await fixture(role); await expect(f.t.mutation(accept, f.args)).rejects.toThrow(/Owner session/);
});
it("rejects foreign tenants, missing/revoked sessions and forged payload/version/affirmation", async () => {
  const f = await fixture();
  for (const patch of [{ companyId: f.foreign }, { sessionToken: "" }, { version: "old" }, { payloadSha256: "b".repeat(64) }, { affirmative: false }, { purpose: "marketing" }]) await expect(f.t.mutation(accept, { ...f.args, ...patch })).rejects.toThrow();
  await f.t.run(ctx => ctx.db.patch(f.sessionId, { revokedAt: NOW }));
  await expect(f.t.mutation(accept, f.args)).rejects.toThrow();
  expect(await f.t.run(ctx => ctx.db.query("legalAcceptances").collect())).toEqual([]);
});
it("rejects a client session and an expired or disabled owner without altering historical consent", async () => {
  const f = await fixture();
  const clientUserId = await f.t.run(ctx => ctx.db.insert("clientUsers", { displayName: "Client", email: "client@example.test", status: "active", createdAt: NOW, updatedAt: NOW }));
  await f.t.run(async ctx => ctx.db.insert("authSessions", { principalType: "client", clientUserId, version: 1, tokenHash: await hashTokenForLookup("client-test"), createdAt: NOW, lastUsedAt: NOW, expiresAt: NOW + 100, idleExpiresAt: NOW + 100 }));
  await expect(f.t.mutation(accept, { ...f.args, sessionToken: "client-test" })).rejects.toThrow();
  await f.t.run(ctx => ctx.db.patch(f.sessionId, { idleExpiresAt: NOW - 1 })); await expect(f.t.mutation(accept, f.args)).rejects.toThrow();
  await f.t.run(async ctx => { await ctx.db.patch(f.sessionId, { idleExpiresAt: NOW + 100 }); await ctx.db.patch(f.userId, { status: "inactive" }); });
  await expect(f.t.mutation(accept, f.args)).rejects.toThrow();
  expect((await f.t.run(ctx => ctx.db.get(f.old)))?.termsVersion).toBe("scrub-recurring-2026-11-11-v1");
});
it("requires both flags, resolved release dispositions, complete bilingual final payloads and the configured acceptance purpose", async () => {
  const f = await fixture();
  for (const flag of ["SCRUB_ENABLE_LEGAL_PUBLICATION", "SCRUB_ENABLE_PROSPECTIVE_LEGAL_ACCEPTANCE"]) {
    vi.stubEnv(flag, "false"); await expect(f.t.mutation(accept, f.args)).rejects.toThrow(/not available/); vi.stubEnv(flag, "true");
  }
  for (const patch of [{ publicationReadiness: null }, { companyTermsAcceptance: false }, { publishedAt: NOW + 1 }]) {
    const old = control.current; control.current = { ...old, ...patch }; await expect(f.t.mutation(accept, f.args)).rejects.toThrow(/not available/); control.current = old;
  }
  for (const patch of [{ contact: "unresolved" }, { mandatoryRequirements: "unresolved" }, { review: "pending" }, { unresolvedMaterialQuestions: ["Required notice applicability unresolved"] }]) {
    const old = control.current; control.current = { ...old, publicationReadiness: { ...old.publicationReadiness, ...patch } };
    expect(await f.t.query(current, { kind: "terms", locale: "es" })).toBeNull();
    await expect(f.t.mutation(accept, f.args)).rejects.toThrow(/not available/); control.current = old;
  }
  control.documents.find(d => d.kind === "privacy" && d.locale === "en").stage = "candidate";
  expect(await f.t.query(current, { kind: "terms", locale: "es" })).toBeNull(); await expect(f.t.mutation(accept, f.args)).rejects.toThrow(/not available/);
});
it("keeps verified older published versions retrievable after alias changes and flags off, without fresh acceptance", async () => {
  const f = await fixture(); documents("test-v1"); control.history.push({ ...control.current, version: "test-v1", companyTermsAcceptance: false });
  const before = await f.t.query(version, { kind: "terms", version: "test-v1", locale: "en" });
  vi.stubEnv("SCRUB_ENABLE_LEGAL_PUBLICATION", "false");
  expect(await f.t.query(version, { kind: "terms", version: "test-v1", locale: "en" })).toEqual(before);
  expect(before.acceptanceAvailable).toBe(false); await expect(f.t.mutation(accept, { ...f.args, version: "test-v1" })).rejects.toThrow();
});



it("freezes prospective legal references on new attempts and signed consent, fencing old attempts without mutation", async () => {
  const { checkoutLegalContext, checkoutFingerprint } = await import("../../../shared/legal/checkout");
  const f = await fixture(); const legal = checkoutLegalContext(control.current, true);
  expect(legal.termsVersion).toBe("recurring-test-v2"); expect(legal.references?.terms.locale).toBe("en");
  expect(legal.references?.privacy.sha256).toBe(control.documents.find(d => d.kind === "privacy" && d.locale === "en").sha256);
  const old = await f.t.run(ctx => ctx.db.get(f.attempt));
  await f.t.run(ctx => ctx.db.patch(f.companyId, { subscriptionCheckoutAttemptId: f.attempt }));
  const reserve = makeFunctionReference<"mutation">("subscriptionRecovery:reserve");
  const args = { ownerId: f.userId, plan: "team", priceId: "price_test", token: "new-test-lease", termsVersion: legal.termsVersion, legalReferences: legal.references,
    fingerprint: await checkoutFingerprint("future frozen billing", legal.references) };
  await expect(f.t.mutation(reserve, args)).rejects.toThrow(/Close the existing Checkout/);
  expect(await f.t.run(ctx => ctx.db.get(f.attempt))).toEqual(old);
  await f.t.run(ctx => ctx.db.patch(f.attempt, { status: "expired" }));
  const fresh = await f.t.mutation(reserve, args);
  expect(fresh.attempt.legalReferences).toEqual(legal.references);
  await f.t.run(ctx => ctx.db.patch(fresh.attempt._id, { customerId: "cus_future", sessionId: "cs_future", disclosure: "exact future disclosure", consentText: "exact future consent" }));
  const record = makeFunctionReference<"mutation">("mutations/billing:recordCheckoutConsent");
  const proof = { checkoutAttemptId: fresh.attempt._id, stripeCheckoutSessionId: "cs_future", stripeCustomerId: "cus_future", stripeSubscriptionId: "sub_future", termsVersion: legal.termsVersion,
    disclosure: "exact future disclosure", consentText: "exact future consent", stripeEventId: "evt_future", completedEventAt: NOW };
  await expect(f.t.mutation(record, { ...proof, stripeCheckoutSessionId: "cs_wrong" })).rejects.toThrow(/Frozen legal consent mismatch/);
  await f.t.mutation(record, proof);
  const evidence = await f.t.run(ctx => ctx.db.query("subscriptionCheckoutConsents").withIndex("by_session", q => q.eq("stripeCheckoutSessionId", "cs_future")).unique());
  expect(evidence?.legalReferences).toEqual(legal.references);
  expect((await f.t.run(ctx => ctx.db.get(f.old)))?.termsVersion).toBe("scrub-recurring-2026-11-11-v1");
});

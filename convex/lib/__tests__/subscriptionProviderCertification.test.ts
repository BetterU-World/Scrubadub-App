import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import type Stripe from "stripe";
import schema from "../../schema";
import { companySubscriptionEligibility } from "../subscriptionGating";
import { subscriptionInvoiceEvidence } from "../subscriptionInvoiceEvidence";
import { subscriptionGuidance } from "../subscriptionGuidance";
import { lifecyclePlans } from "../subscriptionCommunications";
const capture = JSON.parse(readFileSync(new URL("../../../scripts/fixtures/subscription-certification/stripe-first-failure.json", import.meta.url), "utf8"));
const modules = import.meta.glob("../../**/*.ts");
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it("accepts the allowlisted actual Clover invoice shape and first-attempt Event without invented failure time", () => {
  expect(capture.provenance.livemode).toBe(false);
  const failure = subscriptionInvoiceEvidence(capture.invoice as Stripe.Invoice, capture.event);
  expect(failure).toMatchObject({ firstAttempt: true, failedAt: capture.event.created * 1000, failureEventId: capture.event.id, subscriptionId: "sub_certification" });
  expect(failure!.failedAt! + 72 * 3600000).toBe(capture.observedGraceDeadline);
  expect(subscriptionInvoiceEvidence(capture.priorPaidInvoice as Stripe.Invoice)).toMatchObject({ establishesEntitlement: true, paidAt: capture.priorPaidInvoice.status_transitions.paid_at * 1000 });
});
it("replays captured T0 through actual server projections at controlled 48/72-hour boundaries", async () => {
  const t0 = capture.event.created * 1000;
  vi.useFakeTimers({ now: t0 }); vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
  const t = convexTest(schema, modules);
  const companyId = await t.run(ctx => ctx.db.insert("companies", { name: "Captured-provider controlled-clock fixture", timezone: "UTC", subscriptionStatus: "past_due", subscriptionIdentityState: "verified", subscriptionDelinquencyStartedAt: t0 }));
  for (const [offset, state, guidance, allowed] of [
    [48 * 3600000 - 1, "grace", "grace", true],
    [48 * 3600000, "grace", "approaching", true],
    [72 * 3600000 - 1, "grace", "approaching", true],
    [72 * 3600000, "restricted", "restricted", false],
    [72 * 3600000 + 1, "restricted", "restricted", false],
  ] as const) {
    vi.setSystemTime(t0 + offset);
    const result = await t.run(async ctx => { const company = (await ctx.db.get(companyId))!; const eligibility = await companySubscriptionEligibility(ctx, company); return { eligibility, guidance: subscriptionGuidance(company, eligibility) }; });
    expect(result.eligibility).toMatchObject({ state, allowsOperations: allowed, effectiveAllowsOperations: allowed, graceExpiresAt: capture.observedGraceDeadline, serverNow: t0 + offset });
    expect(result.guidance.kind).toBe(guidance);
  }
});
it("uses captured failure T0 for reminder/restriction scheduling without advancing deployed time", () => {
  const t0 = capture.event.created * 1000;
  const plans = lifecyclePlans({ kind: "payment_failed", targetAt: t0, occurredAt: t0, semanticKey: "captured-provider-episode" });
  expect(plans.map(p => ({ kind: p.kind, dueAt: p.dueAt, expiresAt: p.expiresAt }))).toEqual([
    { kind: "payment_failed", dueAt: t0, expiresAt: t0 + 12 * 3600000 },
    { kind: "grace_reminder", dueAt: t0 + 48 * 3600000, expiresAt: t0 + 72 * 3600000 },
    { kind: "restricted", dueAt: t0 + 72 * 3600000, expiresAt: t0 + 96 * 3600000 },
  ]);
});

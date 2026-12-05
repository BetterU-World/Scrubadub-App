import { expect, it } from "vitest";
import { checkoutLegalContext, checkoutFingerprint, LEGACY_RECURRING_TERMS_VERSION } from "../../../shared/legal/checkout";
import { subscriptionDisclosure } from "../subscriptionDisclosure";
it("preserves default legacy disclosure and fingerprint bytes, with no invented prospective references", async () => {
  const context = checkoutLegalContext(null, false);
  expect(context).toEqual({ termsVersion: LEGACY_RECURRING_TERMS_VERSION, references: undefined });
  const old = JSON.stringify({ plan: "team", priceId: "price_test", amount: 6499, currency: "usd", interval: "month", terms: LEGACY_RECURRING_TERMS_VERSION, promotions: "stripe" });
  expect(await checkoutFingerprint(old, context.references)).toBe(old);
  const price = { active: true, type: "recurring", recurring: { interval: "month", interval_count: 1 }, billing_scheme: "per_unit", unit_amount: 6499, currency: "usd" } as any;
  const message = subscriptionDisclosure(price, "team", "https://isolated.example.test", 0).custom_text.terms_of_service_acceptance.message;
  expect(message).toBe("I expressly agree to recurring billing: SCRUB Team automatically renews monthly at $64.99 USD starting with this purchase, with no new standard free trial unless canceled. Any applied promotion changes the charges and duration as shown in the order summary; the regular monthly rate resumes after it expires. [Subscription terms](https://isolated.example.test/terms#subscriptions).");
});
it("binds exact prospective terms/privacy paths and hashes with a short deterministic provider fingerprint", async () => {
  const references = { terms: { version: "future-v2", locale: "en" as const, sha256: "a".repeat(64), path: "/legal/terms/future-v2/en" }, privacy: { version: "future-v2", locale: "en" as const, sha256: "b".repeat(64), path: "/legal/privacy/future-v2/en" } };
  const one = await checkoutFingerprint("new frozen billing", references);
  expect(one.length).toBeLessThan(500); expect(await checkoutFingerprint("new frozen billing", references)).toBe(one);
  expect(await checkoutFingerprint("new frozen billing", { ...references, privacy: { ...references.privacy, sha256: "c".repeat(64) } })).not.toBe(one);
  const price = { active: true, type: "recurring", recurring: { interval: "month", interval_count: 1 }, billing_scheme: "per_unit", unit_amount: 3499, currency: "usd" } as any;
  const text = subscriptionDisclosure(price, "solo", "https://isolated.example.test", 14, references).custom_text.terms_of_service_acceptance.message;
  expect(text).toContain("/legal/terms/future-v2/en#subscriptions"); expect(text).toContain("/legal/privacy/future-v2/en"); expect(text).not.toContain("example.test/terms#subscriptions");
});

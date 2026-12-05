import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPublicCheckoutSession } from "../../actions/publicBilling";
import { getStripeClientOrNull } from "../stripe";
vi.mock("../stripe", () => ({ getStripeClientOrNull: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("APP_URL", "https://scrub.example"); });
afterEach(() => vi.unstubAllEnvs());
it.each(["solo", "team", "pro"])("returns the same neutral %s signup continuation for every unauthenticated email", async plan => {
  const ctx = { runQuery: vi.fn(), runMutation: vi.fn() };
  for (const email of ["new@example.com", "existing@example.com", "not-an-email"]) {
    expect(await (createPublicCheckoutSession as any)._handler(ctx, { plan, email, checkoutAttemptId: "untrusted" })).toBe(`https://scrub.example/signup?plan=${plan}`);
  }
  expect(ctx.runQuery).not.toHaveBeenCalled(); expect(ctx.runMutation).not.toHaveBeenCalled(); expect(getStripeClientOrNull).not.toHaveBeenCalled();
});
// Authenticated Stripe manual promotion entry, actual trial terms and reservation
// behavior are exercised against production actions in subscriptionRecovery.test.ts.

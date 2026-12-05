import { QueryCtx } from "../_generated/server";
import { Id } from "../_generated/dataModel";
import type { Doc } from "../_generated/dataModel";
import { hasComplimentarySubscription } from "./platformEntitlements";
import { storedSubscriptionPeriodEndMs, subscriptionAllowsWrites } from "./stripeSubscriptionCompatibility";
import { nextEligibilityEvaluation, reliabilityEnforced, subscriptionEligibility } from "./subscriptionEligibility";

export async function companySubscriptionEligibility(ctx: Pick<QueryCtx, "db">, company: Doc<"companies">) {
  const now = Date.now();
  const complimentary = await hasComplimentarySubscription(ctx, company._id);
  const facts = { ...company, currentPeriodEnd: storedSubscriptionPeriodEndMs(company.currentPeriodEnd) };
  const eligibility = subscriptionEligibility(facts, complimentary, now);
  const enforced = reliabilityEnforced();
  const compatibilityAllowsWrites = complimentary || subscriptionAllowsWrites(company.subscriptionStatus, company.currentPeriodEnd, now);
  // Preserve the existing route boundary only while V1 is in shadow mode.
  // It is returned by the server, never independently calculated in the browser.
  const legacyWorkspaceAccess = complimentary || ["active", "trialing"].includes(company.subscriptionStatus ?? "") ||
    (company.subscriptionBecameInactiveAt !== undefined && now < company.subscriptionBecameInactiveAt + 72 * 3600000);
  const compatibilityDeadline = !["active", "trialing"].includes(company.subscriptionStatus ?? "") &&
    company.subscriptionBecameInactiveAt !== undefined && legacyWorkspaceAccess
    ? company.subscriptionBecameInactiveAt + 72 * 3600000 : null;
  return { ...eligibility, enforced, effectiveAllowsOperations: enforced ? eligibility.allowsOperations : compatibilityAllowsWrites,
    workspaceAccessAllowed: enforced ? eligibility.allowsOperations : legacyWorkspaceAccess,
    serverNow: now, nextEvaluationAt: enforced ? nextEligibilityEvaluation(eligibility, now, facts) : compatibilityDeadline };
}

export async function companySubscriptionAllowsWrites(ctx: QueryCtx, company: Doc<"companies">) {
  return (await companySubscriptionEligibility(ctx, company)).effectiveAllowsOperations;
}

/**
 * Check if a company's subscription allows write operations.
 *
 * Uses canonical V1 eligibility when explicitly activated. The legacy behavior
 * remains a named release boundary until classification and recovery are ready.
 */
export async function requireActiveSubscription(
  ctx: QueryCtx,
  companyId: Id<"companies">
): Promise<void> {
  const company = await ctx.db.get(companyId);
  if (!company) throw new Error("Company not found");

  if (await companySubscriptionAllowsWrites(ctx, company)) return;

  throw new Error(
    "Your subscription is inactive. Please update your billing to continue creating content."
  );
}

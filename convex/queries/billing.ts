import { query, internalQuery } from "../_generated/server";
import { storedSubscriptionPeriodEndMs } from "../lib/stripeSubscriptionCompatibility";
import { v } from "convex/values";
import { hasComplimentarySubscription } from "../lib/platformEntitlements";
import { tierToScrubPlan, planDisplayName, planPrice, cleanerLimit } from "../lib/plans";
import { requireVerifiedStaffSession } from "../lib/sessionAuth";
import { companySubscriptionEligibility } from "../lib/subscriptionGating";

/** Safe fallback when subscription data cannot be determined yet. */
const EMPTY_SUB = {
  subscriptionStatus: undefined as string | undefined,
  tier: undefined as string | undefined,
  currentPeriodEnd: undefined as number | undefined,
  cancelAtPeriodEnd: undefined as boolean | undefined,
  subscriptionCancelAt: undefined as number | undefined,
  subscriptionBecameInactiveAt: undefined as number | undefined,
  stripeCustomerId: undefined as string | undefined,
  companyBypassed: false,
  planName: "Pro" as string,
  planPrice: "$149.99" as string,
  scrubPlan: "pro" as string,
};

export const getCompanySubscription = query({
  args: { companyId: v.id("companies"), sessionToken: v.string(), refreshKey: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const caller = await requireVerifiedStaffSession(ctx, args.sessionToken);
    if (caller.companyId !== args.companyId) throw new Error("Access denied");

    const company = await ctx.db.get(args.companyId);
    if (!company) return { ...EMPTY_SUB, eligibility: null };

    const companyBypassed = await hasComplimentarySubscription(ctx, args.companyId);

    const scrubPlan = tierToScrubPlan(company.tier);

    return {
      subscriptionStatus: company.subscriptionStatus,
      tier: company.tier,
      currentPeriodEnd: storedSubscriptionPeriodEndMs(company.currentPeriodEnd),
      cancelAtPeriodEnd: company.cancelAtPeriodEnd,
      subscriptionCancelAt: company.subscriptionCancelAt,
      subscriptionBecameInactiveAt: company.subscriptionBecameInactiveAt,
      stripeCustomerId: company.stripeCustomerId,
      companyBypassed,
      eligibility: await companySubscriptionEligibility(ctx, company),
      // Plan metadata for UI
      planName: planDisplayName(scrubPlan),
      planPrice: planPrice(scrubPlan),
      scrubPlan,
    };
  },
});

export const getCompanyForBilling = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    if (!user.companyId) return null;
    const company = await ctx.db.get(user.companyId);
    if (!company) return null;
    return {
      companyId: user.companyId,
      role: user.role,
      email: user.email,
      stripeSubscriptionId: company.stripeSubscriptionId,
      stripeCustomerId: company.stripeCustomerId,
    };
  },
});

/**
 * Internal query used by backend cleaner cap enforcement.
 * Returns active cleaner count, plan limit, and plan name.
 */
export const getCleanerUsage = internalQuery({
  args: { companyId: v.id("companies") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.companyId);
    if (!company) return null;
    const scrubPlan = tierToScrubPlan(company.tier);
    const limit = cleanerLimit(scrubPlan);

    const users = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .collect();
    const activeCleaners = users.filter(
      (u) => u.role === "cleaner" && u.status === "active"
    ).length;

    return {
      activeCleaners,
      limit,
      planName: planDisplayName(scrubPlan),
      scrubPlan,
    };
  },
});

/**
 * Public query for frontend cleaner usage display.
 * Returns active cleaner count and plan limits.
 */
export const getCleanerUsageForUI = query({
  args: { companyId: v.id("companies"), sessionToken: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireVerifiedStaffSession(ctx, args.sessionToken);
    if (caller.companyId !== args.companyId) throw new Error("Access denied");

    const company = await ctx.db.get(args.companyId);
    if (!company) return null;
    const scrubPlan = tierToScrubPlan(company.tier);
    const limit = cleanerLimit(scrubPlan);

    const users = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .collect();
    const activeCleaners = users.filter(
      (u) => u.role === "cleaner" && u.status === "active"
    ).length;

    return {
      activeCleaners,
      limit,
      planName: planDisplayName(scrubPlan),
      scrubPlan,
    };
  },
});

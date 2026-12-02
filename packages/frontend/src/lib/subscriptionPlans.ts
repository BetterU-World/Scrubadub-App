import { cleanerLimit, planDisplayName, planPrice, type ScrubPlan } from "../../../../convex/lib/plans";
export { cleanerLimit, planDisplayName, planPrice, type ScrubPlan };
export const subscriptionPlans: ScrubPlan[] = ["solo", "team", "pro"];
export function standardMonthlyPrice(plan: ScrubPlan) { return Number(planPrice(plan).replace("$", "")); }

import { cleanerLimit, planDisplayName, planPrice, type ScrubPlan } from "../../../../../convex/lib/plans";
export { cleanerLimit, planDisplayName, planPrice, type ScrubPlan };
export const homepagePlans: ScrubPlan[] = ["solo", "team", "pro"];
export function monthlyPrice(plan: ScrubPlan) { return Number(planPrice(plan).replace("$", "")); }
export function calculateTimeValue(hours = 5, hourlyValue = 30, plan: ScrubPlan = "team") {
  const price = monthlyPrice(plan);
  const annual = hours * hourlyValue * 52;
  return { monthly: annual / 12, annual, netMonthly: annual / 12 - price, netAnnual: annual - price * 12, breakEven: Math.ceil(price * 12 / 52 / hourlyValue * 60) };
}

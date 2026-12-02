export const workloadTasks = ["scheduling", "communication", "quality", "invoicing", "organization"] as const;
export type WorkloadTask = (typeof workloadTasks)[number];
export type WeeklyWorkload = Readonly<Record<WorkloadTask, number>>;
export const defaultWorkload: WeeklyWorkload = { scheduling: 3, communication: 2, quality: 2, invoicing: 1, organization: 2 };
export const reductionScenarios = [10, 25, 50] as const;
export type ReductionScenario = (typeof reductionScenarios)[number];

// Hypothetical time recovery only. Preserve unrounded intermediates, including
// the monthly denominator used for subscription cost per potential hour.
export function calculateTimeRecovery(workload: WeeklyWorkload, reduction: ReductionScenario, monthlySubscriptionPrice: number) {
  const weeklyAdministrativeHours = workloadTasks.reduce((total, task) => total + workload[task], 0);
  const weeklyHoursRecovered = weeklyAdministrativeHours * reduction / 100;
  const annualHoursRecovered = weeklyHoursRecovered * 52;
  const monthlyHoursRecovered = annualHoursRecovered / 12;
  return {
    weeklyAdministrativeHours,
    weeklyHoursRecovered,
    remainingWeeklyHours: weeklyAdministrativeHours - weeklyHoursRecovered,
    monthlyHoursRecovered,
    annualHoursRecovered,
    eightHourDaysRecovered: annualHoursRecovered / 8,
    subscriptionCostPerRecoveredHour: monthlyHoursRecovered === 0 ? null : monthlySubscriptionPrice / monthlyHoursRecovered,
  };
}

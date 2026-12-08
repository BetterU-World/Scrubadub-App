/** Civil dates use UTC only as a calendar representation, never as a service instant. */
export function civilDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Invalid civil date");
  const date = new Date(value + "T00:00:00Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    +value.slice(0, 4) < 2000 ||
    +value.slice(0, 4) > 2199
  )
    throw new Error("Invalid civil date");
  return date;
}
export function plusDays(value: string, days: number) {
  const date = civilDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function localToday(timezone: string, now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key)!.value)
    .join("-");
}
export type ResidentialRule = {
  frequency: "weekly" | "monthly";
  intervalWeeks: number;
  daysOfWeek: number[];
  startDate: string;
  endDate?: string;
};
export function residentialDates(
  rule: ResidentialRule,
  start: string,
  end: string,
) {
  const anchor = civilDate(rule.startDate);
  civilDate(start);
  civilDate(end);
  if (end < start || end > plusDays(start, 13))
    throw new Error("Window must contain at most 14 days");
  const result: string[] = [];
  for (let day = start; day <= end; day = plusDays(day, 1)) {
    if (day < rule.startDate || (rule.endDate && day > rule.endDate)) continue;
    const date = civilDate(day);
    const eligible =
      rule.frequency === "monthly"
        ? date.getUTCDate() === anchor.getUTCDate()
        : rule.daysOfWeek.includes(date.getUTCDay()) &&
          Math.floor((date.getTime() - anchor.getTime()) / 604800000) %
            rule.intervalWeeks ===
            0;
    if (eligible) result.push(day);
  }
  return result;
}

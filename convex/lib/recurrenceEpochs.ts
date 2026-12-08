import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { civilDate, plusDays, localToday } from "./residentialDates";
type Rule = Pick<
  Doc<"residentialEpochs">,
  "frequency" | "intervalWeeks" | "daysOfWeek" | "startDate"
>;
export const cadenceKey = (r: Rule & { timezone: string; endDate?: string }) =>
  JSON.stringify([
    r.frequency,
    r.frequency === "weekly" ? r.intervalWeeks : 1,
    r.frequency === "weekly" ? [...r.daysOfWeek].sort() : [],
    r.startDate,
    r.endDate ?? null,
    r.timezone,
  ]);
export function planned(r: Rule, date: string) {
  if (date < r.startDate) return false;
  const d = civilDate(date),
    a = civilDate(r.startDate);
  return r.frequency === "monthly"
    ? d.getUTCDate() === a.getUTCDate()
    : r.daysOfWeek.includes(d.getUTCDay()) &&
        Math.floor((d.getTime() - a.getTime()) / 604800000) %
          r.intervalWeeks ===
          0;
}
export function firstPlanned(r: Rule, from: string) {
  for (let n = 0; n < 370; n++) {
    const date = plusDays(from, n);
    if (planned(r, date)) return date;
  }
  throw Error("periodic.errors.anchor");
}
const leaps = (year: number) =>
  Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400);
function monthlyThrough(date: string, day: number) {
  // Internal prefix may be 1999-12-31 when the supported anchor is 2000-01-01.
  const d = new Date(date + "T00:00:00Z"),
    y = d.getUTCFullYear(),
    m = d.getUTCMonth();
  let total = (y - 2000) * (day <= 28 ? 12 : day <= 30 ? 11 : 7);
  if (day === 29) total += leaps(y - 1) - leaps(1999);
  for (let i = 0; i <= m; i++) {
    const last = new Date(Date.UTC(y, i + 1, 0)).getUTCDate();
    if (last >= day && (i < m || d.getUTCDate() >= day)) total++;
  }
  return total;
}
function through(r: Rule, date: string) {
  if (date < r.startDate) return 0;
  const a = civilDate(r.startDate),
    d = civilDate(date);
  if (r.frequency === "monthly")
    return (
      monthlyThrough(date, a.getUTCDate()) -
      monthlyThrough(plusDays(r.startDate, -1), a.getUTCDate())
    );
  const days = Math.floor((d.getTime() - a.getTime()) / 86400000);
  return r.daysOfWeek.reduce((sum, weekday) => {
    const offset = (weekday - a.getUTCDay() + 7) % 7;
    return (
      sum +
      (days < offset
        ? 0
        : Math.floor((days - offset) / (7 * r.intervalWeeks)) + 1)
    );
  }, 0);
}
export function slotOrdinal(epoch: Rule & { firstDate: string }, date: string) {
  if (date < epoch.firstDate || !planned(epoch, date))
    throw Error("periodic.errors.identity");
  return through(epoch, date) - through(epoch, epoch.firstDate) + 1;
}
export async function newEpoch(
  ctx: MutationCtx,
  schedule: Doc<"residentialSchedules">,
  actor: Id<"users">,
) {
  const last = await ctx.db
    .query("residentialOccurrences")
    .withIndex("by_scheduleId_originalDate", (q) =>
      q.eq("scheduleId", schedule._id),
    )
    .order("desc")
    .first();
  const today = localToday(schedule.timezone);
  const cutoff =
    last && last.originalDate >= today ? plusDays(last.originalDate, 1) : today;
  const firstDate = firstPlanned(
    schedule,
    cutoff > schedule.startDate ? cutoff : schedule.startDate,
  );
  return ctx.db.insert("residentialEpochs", {
    companyId: schedule.companyId,
    scheduleId: schedule._id,
    parentRevision: schedule.revision,
    frequency: schedule.frequency,
    intervalWeeks: schedule.intervalWeeks,
    daysOfWeek: schedule.daysOfWeek,
    startDate: schedule.startDate,
    configuredEndDate: schedule.endDate,
    timezone: schedule.timezone,
    cutoff,
    firstDate,
    createdBy: actor,
    createdAt: Date.now(),
  });
}
export async function ensureEpoch(
  ctx: MutationCtx,
  schedule: Doc<"residentialSchedules">,
  actor: Id<"users">,
) {
  if (schedule.currentEpochId) return schedule.currentEpochId;
  const id = await newEpoch(ctx, schedule, actor);
  await ctx.db.patch(schedule._id, { currentEpochId: id });
  return id;
}

import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import type { FunctionReturnType } from "convex/server";
type Preview = FunctionReturnType<typeof api.upcomingServices.preview>;
function formatDate(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(date + "T12:00:00Z"));
}
function formatTime(value: string | undefined, locale: string) {
  return value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : value
      ? new Intl.DateTimeFormat(locale, {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "UTC",
        }).format(new Date("2000-01-01T" + value + ":00Z"))
      : "";
}
export function UpcomingServicesPanel({
  scheduleId,
}: {
  scheduleId: Id<"residentialSchedules">;
}) {
  const { user } = useAuth(),
    { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (
    !(
      user?.role === "owner" ||
      (user?.role === "manager" && user.canManageSchedule && user.canCreateJobs)
    )
  )
    return null;
  return (
    <details
      className="border-t mt-3 pt-2"
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer py-3 min-h-11 font-medium">
        {t("upcoming.title")}
      </summary>
      {open && (
        <ErrorBoundary>
          <Content scheduleId={scheduleId} />
        </ErrorBoundary>
      )}
    </details>
  );
}
function Content({ scheduleId }: { scheduleId: Id<"residentialSchedules"> }) {
  const { user, sessionToken } = useAuth(),
    { t, i18n } = useTranslation();
  const [offset, setOffset] = useState(0),
    [days, setDays] = useState<1 | 7 | 14>(14),
    [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const timer = setInterval(
      () => setMinute(Math.floor(Date.now() / 60000)),
      60000,
    );
    return () => clearInterval(timer);
  }, []);
  const preview = useQuery(api.upcomingServices.preview, {
    sessionToken,
    userId: user!._id,
    scheduleId,
    offsetDays: offset,
    days,
    refreshMinute: minute,
  });
  return (
    <div className="space-y-3 py-3 min-w-0" aria-busy={!preview}>
      <p className="text-sm text-gray-600">{t("upcoming.help")}</p>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="text-sm w-full sm:w-auto sm:flex-1 min-w-0">
          {t("upcoming.window")}
          <select
            className="input-field w-full mt-1"
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value) as 1 | 7 | 14);
              setOffset(0);
            }}
          >
            {([14, 7, 1] as const).map((n) => (
              <option key={n} value={n}>
                {t("upcoming.days", { count: n })}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn-secondary min-h-11"
          disabled={!preview || !preview.hasEarlier}
          onClick={() => setOffset(Math.max(0, offset - days))}
        >
          {t("upcoming.earlier")}
        </button>
        <button
          type="button"
          className="btn-secondary min-h-11"
          disabled={!preview || !preview.hasLater}
          onClick={() => setOffset(Math.min(89, offset + days))}
        >
          {t("upcoming.later")}
        </button>
      </div>
      {!preview ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          <p className="text-sm font-medium" aria-live="polite">
            {formatDate(preview.startDate, i18n.language)} —{" "}
            {formatDate(preview.endDate, i18n.language)} · {preview.timezone}
          </p>
          {preview.scheduleStatus !== "active" && (
            <p role="status" className="rounded bg-gray-100 p-3 text-sm">
              {t("upcoming." + preview.scheduleStatus)}
            </p>
          )}
          {preview.issues.length > 0 && (
            <div
              role="status"
              className="rounded border border-amber-300 bg-amber-50 p-3 text-sm"
            >
              <p className="font-semibold">{t("upcoming.attention")}</p>
              <ul className="list-disc pl-5">
                {preview.issues.map((issue) => (
                  <li key={issue}>{t("upcoming.issues." + issue)}</li>
                ))}
              </ul>
            </div>
          )}
          {preview.overflow ? (
            <div role="status" className="rounded border p-3 space-y-2">
              <p>{t("upcoming.overflow")}</p>
              <Link
                className="text-primary-700 underline inline-block py-3 min-h-11"
                href="/calendar"
              >
                {t("upcoming.calendar")}
              </Link>
            </div>
          ) : preview.cards.length === 0 ? (
            <p role="status" className="text-sm">
              {t("upcoming.empty")}
            </p>
          ) : (
            preview.cards.map((row) => <ServiceCard key={row.key} row={row} />)
          )}
          {preview.monthlyConsumed.map((row, index) => (
            <p key={index} className="text-sm text-gray-600">
              {t("upcoming.claimed", { name: row.name, month: row.month })}
            </p>
          ))}
          {preview.validationLimited && (
            <p className="text-xs text-gray-600">{t("upcoming.limited")}</p>
          )}
        </>
      )}
    </div>
  );
}
function ServiceCard({ row }: { row: Preview["cards"][number] }) {
  const { t, i18n } = useTranslation();
  const current = row.currentDate ?? row.originalDate;
  const [taskOpen, setTaskOpen] = useState(false),
    [baseOpen, setBaseOpen] = useState(false);
  const total = row.sections.reduce((n, s) => n + s.tasks.length, 0);
  const state = row.cancelled
    ? "cancelled"
    : row.state === "saved" && row.requirements === "unavailable"
      ? "unavailable"
      : row.state;
  const tasks = (sections: typeof row.sections) =>
    sections.map((section, index) => (
      <section key={index} className="space-y-2 min-w-0">
        <h5 className="font-semibold text-sm break-words">
          {t("upcoming.kind." + section.kind)} · {section.label}
        </h5>
        <ul className="space-y-2">
          {section.tasks.map((task, index) => (
            <li key={index} className="rounded border p-2 text-sm break-words">
              <p>{task.label}</p>
              {task.instructions && (
                <p className="mt-1 whitespace-pre-wrap text-gray-600">
                  {task.instructions}
                </p>
              )}
              <p className="mt-1 text-xs text-gray-600">
                {t(
                  task.completionRequired
                    ? "upcoming.required"
                    : "upcoming.optional",
                )}
                {task.photoRequired ? " · " + t("upcoming.photo") : ""}
                {task.hasReference ? " · " + t("upcoming.reference") : ""}
              </p>
            </li>
          ))}
        </ul>
      </section>
    ));
  return (
    <article
      className="rounded-lg border bg-white p-3 sm:p-4 space-y-2 min-w-0"
      data-preview-state={state}
    >
      <h4 className="font-semibold break-words">
        {formatDate(current, i18n.language)}
        {row.startTime
          ? " · " + formatTime(row.startTime, i18n.language)
          : ""}{" "}
        · {t("jobTypes." + row.type)}
      </h4>
      <p className="text-sm break-words">{row.propertyName}</p>
      <p
        className={
          "inline-block rounded px-2 py-1 text-xs font-medium " +
          (state === "saved"
            ? "bg-emerald-50 text-emerald-900"
            : "bg-gray-100 text-gray-800")
        }
      >
        {t("upcoming.state." + state)}
      </p>
      {row.state === "saved" && row.jobStatus && (
        <span className="ml-2 text-xs">
          {t(
            "status." +
              (row.jobStatus === "in_progress"
                ? "inProgress"
                : row.jobStatus === "rework_requested"
                  ? "reworkRequested"
                  : row.jobStatus),
          )}
        </span>
      )}
      {row.currentDate && row.currentDate !== row.originalDate && (
        <p className="text-sm">
          {t("upcoming.moved", {
            original: formatDate(row.originalDate, i18n.language),
            current: formatDate(row.currentDate, i18n.language),
          })}
        </p>
      )}
      {row.state === "saved" && row.requirements !== "unavailable" && (
        <p className="text-xs text-gray-600">
          {t(
            row.requirements === "materialized"
              ? "upcoming.materialized"
              : "upcoming.frozen",
          )}
        </p>
      )}
      {row.state === "projected" && (
        <p className="text-xs text-gray-600">{t("upcoming.projectedHelp")}</p>
      )}
      {(row.state === "saved" || row.state === "projected") &&
        row.requirements !== "unavailable" && (
          <>
            {row.periodic.length > 0 && (
              <div className="text-sm">
                <p className="font-medium">{t("upcoming.periodic")}</p>
                <ul>
                  {row.periodic.map((p, index) => (
                    <li className="break-words" key={index}>
                      {p.name}
                      {p.slot !== p.name ? " · " + p.slot : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {row.addOns.length > 0 && (
              <p className="text-sm break-words">
                {t("upcoming.addOns")}:{" "}
                {row.addOns
                  .map(
                    (a) =>
                      a.name +
                      (a.quantity !== undefined ? " ×" + a.quantity : " ") +
                      (a.unitLabel ? " " + a.unitLabel : ""),
                  )
                  .join(" · ")}
              </p>
            )}
            <p className="text-xs text-gray-600">
              {t("upcoming.base", {
                count: row.baseTasks,
                source: t("upcoming.source." + row.baseSource, {
                  defaultValue: t("upcoming.source.saved"),
                }),
              })}
            </p>
            {total > 0 && (
              <details
                open={taskOpen}
                onToggle={(e) => {
                  if (e.target === e.currentTarget)
                    setTaskOpen(e.currentTarget.open);
                }}
              >
                <summary className="cursor-pointer py-3 min-h-11 text-sm font-medium">
                  {t("upcoming.tasks", { count: total })}
                </summary>
                {taskOpen && (
                  <div className="space-y-3">
                    {tasks(row.sections.filter((s) => s.kind !== "base"))}
                    {row.baseTasks > 0 && (
                      <details
                        open={baseOpen}
                        onToggle={(e) => {
                          if (e.target === e.currentTarget)
                            setBaseOpen(e.currentTarget.open);
                        }}
                      >
                        <summary className="cursor-pointer py-3 min-h-11 text-sm">
                          {t("upcoming.regular", { count: row.baseTasks })}
                        </summary>
                        {baseOpen && (
                          <div className="space-y-3">
                            {tasks(
                              row.sections.filter((s) => s.kind === "base"),
                            )}
                          </div>
                        )}
                      </details>
                    )}
                  </div>
                )}
              </details>
            )}
          </>
        )}
      {row.cancelled && row.hasMonthly && (
        <p className="text-xs text-gray-600">
          {t("upcoming.cancelledMonthly")}
        </p>
      )}
      {row.state === "saved" && row.jobId && (
        <Link
          className="text-primary-700 underline inline-block py-3 min-h-11 text-sm"
          href={"/jobs/" + row.jobId}
        >
          {t("upcoming.openJob")}
        </Link>
      )}
    </article>
  );
}

import { UpcomingServicesPanel } from "./UpcomingServicesPanel";
import { PeriodicRulesPanel } from "@/components/checklists/PeriodicRulesPanel";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { useEffect, useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { AssignmentControls } from "@/components/AssignmentControls";

const jobTypes = [
  "standard",
  "deep_clean",
  "turnover",
  "move_in_out",
  "maintenance",
  "post_construction",
] as const;
type Settings = {
  propertyId: string;
  type: (typeof jobTypes)[number];
  frequency: "weekly" | "monthly";
  intervalWeeks: number;
  daysOfWeek: number[];
  startDate: string;
  endDate: string;
  startTime: string;
  durationMinutes: number;
  cleanerIds: string[];
  assignedTeamId: string;
  assignedManagerId: string;
  notes: string;
  addOns: { addOnId: string; quantity: number }[];
};
const blank = (): Settings => ({
  propertyId: "",
  type: "standard",
  frequency: "weekly",
  intervalWeeks: 1,
  daysOfWeek: [1],
  startDate: "",
  endDate: "",
  startTime: "09:00",
  durationMinutes: 120,
  cleanerIds: [],
  assignedTeamId: "",
  assignedManagerId: "",
  notes: "",
  addOns: [],
});
export function recurrenceSummary(
  rule: Pick<
    Settings,
    "frequency" | "intervalWeeks" | "daysOfWeek" | "startDate" | "startTime"
  >,
  language: string,
  t: (key: string, options?: Record<string, string | number>) => string,
) {
  const locale = language.startsWith("es") ? "es" : "en";
  const days = rule.daysOfWeek
    .map((day) =>
      new Intl.DateTimeFormat(locale, {
        weekday: "long",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(2024, 0, 7 + day))),
    )
    .join(", ");
  const time = rule.startTime
    ? new Intl.DateTimeFormat(locale, {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
      }).format(new Date("2024-01-01T" + rule.startTime + ":00Z"))
    : "";
  return rule.frequency === "monthly"
    ? t("residential.monthlySummary", {
        day: Number(rule.startDate.slice(-2)) || "…",
        time,
      })
    : t("residential.weeklySummary", { count: rule.intervalWeeks, days, time });
}
function Occurrences({
  scheduleId,
}: {
  scheduleId: Id<"residentialSchedules">;
}) {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const { results, status, loadMore } = usePaginatedQuery(
    api.residentialSchedules.occurrences,
    user ? { sessionToken, userId: user._id, scheduleId } : "skip",
    { initialNumItems: 10 },
  );
  return (
    <div className="mt-3 space-y-2" aria-live="polite">
      {status === "LoadingFirstPage" ? (
        <p>{t("common.loading")}</p>
      ) : results.length === 0 ? (
        <p>{t("residential.noJobs")}</p>
      ) : (
        results.map((row) => (
          <div className="rounded border p-3 text-sm break-words" key={row._id}>
            <p>{t("residential.originalDate", { date: row.originalDate })}</p>
            <p>
              {t("residential.currentDate", {
                date: row.scheduledDate ?? row.originalDate,
              })}{" "}
              ·{" "}
              {t(
                "status." +
                  (row.jobStatus === "in_progress"
                    ? "inProgress"
                    : row.jobStatus === "rework_requested"
                      ? "reworkRequested"
                      : row.jobStatus),
                { defaultValue: row.jobStatus },
              )}
            </p>
            {row.status === "cancelled" && <p>{t("residential.consumed")}</p>}
            {row.jobId && (
              <Link
                className="text-primary-700 underline inline-block py-2"
                href={"/jobs/" + row.jobId}
              >
                {t("residential.openJob")}
              </Link>
            )}
          </div>
        ))
      )}
      {status === "CanLoadMore" && (
        <button
          type="button"
          className="btn-secondary"
          onClick={() => loadMore(10)}
        >
          {t("residential.more")}
        </button>
      )}
    </div>
  );
}
export function ResidentialSchedulesPanel() {
  const { user, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const { restricted } = useWorkspaceRestriction();
  const allowed =
    !!user &&
    (user.role === "owner" ||
      (user.role === "manager" &&
        user.canManageSchedule &&
        user.canCreateJobs));
  const canAssign = user?.role === "owner" || user?.canAssignCleaners;
  const [open, setOpen] = useState(
    () =>
      typeof location !== "undefined" &&
      new URLSearchParams(location.search).get("recurring") === "true",
  );
  const [form, setForm] = useState<Settings | null>(null);
  const [editing, setEditing] = useState<{
    id: Id<"residentialSchedules">;
    revision: number;
  } | null>(null);
  const [baseline, setBaseline] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [jobs, setJobs] = useState<string | null>(null);
  const dirty = !!form && JSON.stringify(form) !== baseline;
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const click = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (
        dirty &&
        link &&
        link.target !== "_blank" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        !window.confirm(t("residential.discard"))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, t]);
  const args = allowed && open ? { sessionToken, userId: user!._id } : "skip";
  const schedules = usePaginatedQuery(api.residentialSchedules.list, args, {
    initialNumItems: 10,
  });
  const properties = usePaginatedQuery(
    api.residentialSchedules.properties,
    args !== "skip" && form ? args : "skip",
    { initialNumItems: 20 },
  );
  const addOns = usePaginatedQuery(
    api.residentialSchedules.addOns,
    args !== "skip" && form ? args : "skip",
    { initialNumItems: 20 },
  );
  const assignmentArgs =
    args !== "skip" && form && canAssign
      ? { ...args, companyId: user!.companyId! }
      : "skip";
  const workers = useQuery(
    api.queries.employees.getJobAssignees,
    assignmentArgs,
  );
  const maintenance = useQuery(
    api.queries.employees.getMaintenanceWorkers,
    assignmentArgs,
  );
  const teams = useQuery(
    api.queries.teams.listActiveForAssignment,
    assignmentArgs,
  );
  const managers = useQuery(api.queries.employees.getManagers, assignmentArgs);
  const save = useMutation(api.residentialSchedules.save),
    setStatus = useMutation(api.residentialSchedules.setStatus);
  const discard = () => !dirty || window.confirm(t("residential.discard"));
  const edit = (row?: (typeof schedules.results)[number]) => {
    if (!discard()) return;
    const next: Settings = row
      ? {
          propertyId: row.propertyId,
          type: row.type,
          frequency: row.frequency,
          intervalWeeks: row.intervalWeeks,
          daysOfWeek: row.daysOfWeek,
          startDate: row.startDate,
          endDate: row.endDate ?? "",
          startTime: row.startTime,
          durationMinutes: row.durationMinutes,
          cleanerIds: row.cleanerIds,
          assignedTeamId: row.assignedTeamId ?? "",
          assignedManagerId: row.assignedManagerId ?? "",
          notes: row.notes ?? "",
          addOns: row.addOns,
        }
      : blank();
    setForm(next);
    setBaseline(JSON.stringify(next));
    setEditing(row ? { id: row._id, revision: row.revision } : null);
    setError("");
    setMessage("");
  };
  const patch = (change: Partial<Settings>) =>
    setForm((value) => (value ? { ...value, ...change } : value));
  const showError = (err: unknown) =>
    setError(
      t(
        typeof err === "object" &&
          err !== null &&
          "data" in err &&
          typeof err.data === "string" &&
          err.data.startsWith("residential.errors.")
          ? err.data
          : "residential.errors.save",
      ),
    );
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await save({
        sessionToken,
        userId: user!._id,
        scheduleId: editing?.id,
        expectedRevision: editing?.revision,
        settings: {
          ...form,
          propertyId: form.propertyId as Id<"properties">,
          cleanerIds: form.cleanerIds as Id<"users">[],
          assignedTeamId: form.assignedTeamId
            ? (form.assignedTeamId as Id<"teams">)
            : undefined,
          assignedManagerId: form.assignedManagerId
            ? (form.assignedManagerId as Id<"users">)
            : undefined,
          endDate: form.endDate || undefined,
          notes: form.notes || undefined,
          addOns: form.addOns.map((line) => ({
            ...line,
            addOnId: line.addOnId as Id<"companyAddOns">,
          })),
        },
      });
      setForm(null);
      setEditing(null);
      setMessage(t("residential.saved"));
    } catch (err) {
      showError(err);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const changeStatus = async (
    row: (typeof schedules.results)[number],
    status: "active" | "paused" | "ended",
  ) => {
    if (lock.current) return;
    if (
      !window.confirm(
        t("residential.confirmStatus", {
          action: t("residential.actions." + status),
        }),
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await setStatus({
        sessionToken,
        userId: user!._id,
        scheduleId: row._id,
        expectedRevision: row.revision,
        status,
      });
    } catch (err) {
      showError(err);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (!allowed) return null;
  return (
    <section className="card mb-5 min-w-0" aria-label={t("residential.title")}>
      <button
        type="button"
        className="btn-secondary w-full sm:w-auto"
        aria-expanded={open}
        onClick={() => {
          if (open && !discard()) return;
          setOpen(!open);
          if (open) setForm(null);
        }}
      >
        {t("residential.title")}
      </button>
      {open && (
        <div className="space-y-4 mt-4">
          <p className="text-sm text-gray-600">{t("residential.intro")}</p>
          <Link
            href="/jobs/new"
            className="text-primary-700 underline inline-block py-2"
          >
            {t("residential.oneTime")}
          </Link>
          {error && (
            <p
              role="alert"
              className="rounded border border-red-300 bg-red-50 p-3 text-red-800"
            >
              {error}
            </p>
          )}
          {message && <p role="status">{message}</p>}
          {!form && !restricted && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => edit()}
            >
              {t("residential.create")}
            </button>
          )}
          {form && (
            <form
              onSubmit={submit}
              className="space-y-4 border rounded-lg p-3 sm:p-5"
            >
              <h3 className="font-semibold">
                {t(editing ? "residential.edit" : "residential.create")}
              </h3>
              <p className="text-sm">{t("residential.futureOnly")}</p>
              <p className="text-sm">{t("periodic.cadenceEdit")}</p>
              <label className="block text-sm">
                {t("jobForm.property")}
                <select
                  className="input-field w-full mt-1"
                  required
                  value={form.propertyId}
                  onChange={(e) => patch({ propertyId: e.target.value })}
                >
                  <option value="">{t("residential.chooseProperty")}</option>
                  {form.propertyId &&
                    !properties.results.some(
                      (p) => p._id === form.propertyId,
                    ) && (
                      <option value={form.propertyId}>
                        {schedules.results.find((s) => s._id === editing?.id)
                          ?.propertyName ?? t("residential.selectedProperty")}
                      </option>
                    )}
                  {properties.results.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} — {p.address}
                    </option>
                  ))}
                </select>
              </label>
              {properties.status === "LoadingFirstPage" && (
                <p>{t("common.loading")}</p>
              )}
              {properties.status === "CanLoadMore" && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => properties.loadMore(20)}
                >
                  {t("residential.moreProperties")}
                </button>
              )}
              <label className="block text-sm">
                {t("jobForm.jobType")}
                <select
                  className="input-field w-full mt-1"
                  value={form.type}
                  onChange={(e) =>
                    patch({ type: e.target.value as Settings["type"] })
                  }
                >
                  {jobTypes.map((type) => (
                    <option key={type} value={type}>
                      {t("jobTypes." + type)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-sm">
                  {t("residential.start")}
                  <input
                    className="input-field w-full mt-1"
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => {
                      const date = e.target.value;
                      patch({
                        startDate: date,
                        ...(!editing && date
                          ? {
                              daysOfWeek: [
                                new Date(date + "T00:00:00Z").getUTCDay(),
                              ],
                            }
                          : {}),
                      });
                    }}
                  />
                </label>
                <label className="text-sm">
                  {t("residential.end")}
                  <input
                    className="input-field w-full mt-1"
                    type="date"
                    min={form.startDate}
                    value={form.endDate}
                    onChange={(e) => patch({ endDate: e.target.value })}
                  />
                </label>
              </div>
              <label className="block text-sm">
                {t("residential.frequency")}
                <select
                  className="input-field w-full mt-1"
                  value={
                    form.frequency === "monthly"
                      ? "monthly"
                      : String(form.intervalWeeks)
                  }
                  onChange={(e) =>
                    patch(
                      e.target.value === "monthly"
                        ? { frequency: "monthly" }
                        : {
                            frequency: "weekly",
                            intervalWeeks: Number(e.target.value),
                          },
                    )
                  }
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                    <option value={n} key={n}>
                      {t("residential.everyWeeks", { count: n })}
                    </option>
                  ))}
                  <option value="monthly">{t("residential.monthly")}</option>
                </select>
              </label>
              {form.frequency === "weekly" ? (
                <fieldset>
                  <legend className="text-sm">
                    {t("residential.weekdays")}
                  </legend>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                      <label
                        key={day}
                        className="border rounded p-3 flex gap-2 items-center"
                      >
                        <input
                          type="checkbox"
                          checked={form.daysOfWeek.includes(day)}
                          onChange={(e) =>
                            patch({
                              daysOfWeek: e.target.checked
                                ? [...form.daysOfWeek, day].sort()
                                : form.daysOfWeek.filter((d) => d !== day),
                            })
                          }
                        />
                        {new Intl.DateTimeFormat(i18n.language, {
                          weekday: "short",
                          timeZone: "UTC",
                        }).format(new Date(Date.UTC(2024, 0, 7 + day)))}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : (
                <p className="text-sm">{t("residential.monthlyRule")}</p>
              )}
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-sm">
                  {t("quick.time")}
                  <input
                    className="input-field w-full mt-1"
                    required
                    type="time"
                    value={form.startTime}
                    onChange={(e) => patch({ startTime: e.target.value })}
                  />
                </label>
                <label className="text-sm">
                  {t("jobForm.duration")}
                  <input
                    className="input-field w-full mt-1"
                    required
                    type="number"
                    min={15}
                    max={1440}
                    value={form.durationMinutes}
                    onChange={(e) =>
                      patch({ durationMinutes: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
              <p
                role="status"
                className="rounded-lg bg-primary-50 border border-primary-200 p-3 text-sm break-words"
              >
                {recurrenceSummary(form, i18n.language, t)}
              </p>
              <p className="text-sm text-gray-600">
                {t("residential.timezone")}
              </p>
              {canAssign && (
                <>
                  <AssignmentControls
                    teams={teams ?? []}
                    workers={
                      (form.type === "maintenance" ? maintenance : workers) ??
                      []
                    }
                    selectedWorkerIds={form.cleanerIds}
                    teamId={form.assignedTeamId}
                    onWorkersChange={(cleanerIds) => patch({ cleanerIds })}
                    onTeamChange={(assignedTeamId) => patch({ assignedTeamId })}
                    maintenance={form.type === "maintenance"}
                  />
                  <label className="block text-sm">
                    {t("residential.manager")}
                    <select
                      className="input-field w-full mt-1"
                      value={form.assignedManagerId}
                      onChange={(e) =>
                        patch({ assignedManagerId: e.target.value })
                      }
                    >
                      <option value="">{t("residential.unassigned")}</option>
                      {managers?.map((m) => (
                        <option key={m._id} value={m._id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <details>
                <summary className="cursor-pointer min-h-11 py-3">
                  {t("residential.addOns")}
                </summary>
                <p className="text-sm mb-3">{t("residential.addOnHelp")}</p>
                {form.addOns
                  .filter(
                    (line) =>
                      !addOns.results.some((a) => a._id === line.addOnId),
                  )
                  .map((line) => (
                    <div className="flex gap-2 p-2" key={line.addOnId}>
                      <span>{t("residential.retainedAddOn")}</span>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() =>
                          patch({
                            addOns: form.addOns.filter(
                              (a) => a.addOnId !== line.addOnId,
                            ),
                          })
                        }
                      >
                        {t("common.remove")}
                      </button>
                    </div>
                  ))}
                {addOns.results.map((addOn) => {
                  const selected = form.addOns.find(
                    (a) => a.addOnId === addOn._id,
                  );
                  return (
                    <div
                      className="flex flex-wrap items-center gap-3 border rounded p-3 mb-2"
                      key={addOn._id}
                    >
                      <label className="flex gap-2 items-center flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={!!selected}
                          onChange={(e) =>
                            patch({
                              addOns: e.target.checked
                                ? [
                                    ...form.addOns,
                                    { addOnId: addOn._id, quantity: 1 },
                                  ]
                                : form.addOns.filter(
                                    (a) => a.addOnId !== addOn._id,
                                  ),
                            })
                          }
                        />
                        <span className="break-words">{addOn.name}</span>
                      </label>
                      {selected && (
                        <label className="text-sm">
                          {t("residential.quantity")} {addOn.unitLabel}
                          <input
                            className="input-field w-24 ml-2"
                            type="number"
                            required
                            min={1}
                            max={10000}
                            value={selected.quantity}
                            onChange={(e) =>
                              patch({
                                addOns: form.addOns.map((a) =>
                                  a.addOnId === addOn._id
                                    ? { ...a, quantity: Number(e.target.value) }
                                    : a,
                                ),
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
                {addOns.status === "CanLoadMore" && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => addOns.loadMore(20)}
                  >
                    {t("residential.more")}
                  </button>
                )}
              </details>
              <label className="block text-sm">
                {t("jobs.notesOptional")}
                <textarea
                  className="input-field w-full mt-1"
                  maxLength={2000}
                  value={form.notes}
                  onChange={(e) => patch({ notes: e.target.value })}
                />
              </label>
              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={
                    restricted ||
                    busy ||
                    (canAssign &&
                      (workers === undefined ||
                        teams === undefined ||
                        maintenance === undefined ||
                        managers === undefined))
                  }
                >
                  {t(busy ? "common.saving" : "common.save")}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    if (discard()) {
                      setForm(null);
                      setEditing(null);
                    }
                  }}
                >
                  {t("common.cancel")}
                </button>
              </div>
            </form>
          )}
          {schedules.status === "LoadingFirstPage" ? (
            <p>{t("common.loading")}</p>
          ) : schedules.results.length === 0 ? (
            <p>{t("residential.empty")}</p>
          ) : (
            schedules.results.map((row) => (
              <article
                key={row._id}
                className="border rounded-lg p-3 sm:p-4 space-y-2 min-w-0"
              >
                <h3 className="font-semibold break-words">
                  {row.propertyName}
                </h3>
                <p className="text-sm break-words">
                  {recurrenceSummary(row, i18n.language, t)} · {row.timezone}
                </p>
                <p>{t("residential.status." + row.status)}</p>
                {row.generationError && (
                  <p role="alert" className="text-red-700">
                    {t("residential.errors.generationFailed")}
                  </p>
                )}
                {row.lastGeneratedThrough && (
                  <p className="text-sm">
                    {t("residential.generatedThrough", {
                      date: row.lastGeneratedThrough,
                    })}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {row.status !== "ended" && (
                    <>
                      <button
                        className="btn-secondary"
                        type="button"
                        disabled={busy || restricted}
                        onClick={() => edit(row)}
                      >
                        {t("residential.edit")}
                      </button>
                      <button
                        className="btn-secondary"
                        type="button"
                        disabled={
                          busy || (restricted && row.status !== "active")
                        }
                        onClick={() =>
                          void changeStatus(
                            row,
                            row.status === "active" ? "paused" : "active",
                          )
                        }
                      >
                        {t(
                          "residential.actions." +
                            (row.status === "active" ? "paused" : "active"),
                        )}
                      </button>
                      <button
                        className="btn-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => void changeStatus(row, "ended")}
                      >
                        {t("residential.actions.ended")}
                      </button>
                    </>
                  )}
                  <button
                    className="btn-secondary"
                    type="button"
                    onClick={() => setJobs(jobs === row._id ? null : row._id)}
                    aria-expanded={jobs === row._id}
                  >
                    {t("residential.jobs")}
                  </button>
                </div>
                {jobs === row._id && <Occurrences scheduleId={row._id} />}
              <UpcomingServicesPanel scheduleId={row._id} />
              <PeriodicRulesPanel scheduleId={row._id} jobType={row.type} ended={row.status === "ended"} />
              </article>
            ))
          )}
          {schedules.status === "CanLoadMore" && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => schedules.loadMore(10)}
            >
              {t("residential.more")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

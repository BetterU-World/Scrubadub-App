import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { ChecklistEditor } from "./ChecklistEditor";
import { ChecklistPreview } from "./ChecklistPreview";
type Slot = {
  key: string | null;
  name: string;
  content: ChecklistEdit;
  checklistRevisionId?: Id<"checklistRevisions">;
};
type Draft = {
  ruleId?: Id<"periodicRules">;
  expectedRevisionId: Id<"periodicRuleRevisions"> | null;
  name: string;
  cadence: "nth" | "rotation" | "monthly";
  every: number;
  enabled: boolean;
  slots: Slot[];
};
export function PeriodicRulesPanel({
  scheduleId,
  jobType,
  ended = false,
}: {
  scheduleId: Id<"residentialSchedules">;
  jobType: ChecklistEdit["applicability"]["jobTypes"][number];
  ended?: boolean;
}) {
  const { user } = useAuth();
  if (
    !(
      user?.role === "owner" ||
      (user?.role === "manager" &&
        user.canManageBusinessConfiguration &&
        user.canManageSchedule &&
        user.canCreateJobs)
    )
  )
    return null;
  return <Disclosure scheduleId={scheduleId} jobType={jobType} ended={ended} />;
}
function Disclosure({
  scheduleId,
  jobType,
  ended,
}: {
  scheduleId: Id<"residentialSchedules">;
  jobType: ChecklistEdit["applicability"]["jobTypes"][number];
  ended: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <details
      className="border-t pt-3 mt-3"
      onToggle={(e) => {
        if (e.currentTarget.open) setLoaded(true);
      }}
    >
      <summary className="cursor-pointer py-3 min-h-11 font-medium">
        {" "}
        <span>{/* Optional; no setup required for normal recurrence. */}</span>
        <PanelTitle />
      </summary>
      {loaded && (
        <Content scheduleId={scheduleId} jobType={jobType} ended={ended} />
      )}
    </details>
  );
}
function PanelTitle() {
  const { t } = useTranslation();
  return <>{t("periodic.title")}</>;
}
function Content({
  scheduleId,
  jobType,
  ended,
}: {
  scheduleId: Id<"residentialSchedules">;
  jobType: ChecklistEdit["applicability"]["jobTypes"][number];
  ended: boolean;
}) {
  const { sessionToken } = useAuth(),
    { t } = useTranslation(),
    { restricted } = useWorkspaceRestriction();
  const args = { sessionToken, scheduleId };
  const state = useQuery(api.periodicRules.list, args),
    save = useMutation(api.periodicRules.save);
  const [draft, setDraft] = useState<Draft | null>(null),
    [baseline, setBaseline] = useState("");
  const [task, setTask] = useState<number | null>(null),
    [error, setError] = useState(""),
    [stale, setStale] = useState(false),
    [inspect, setInspect] = useState(false),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const dirty = !!draft && JSON.stringify(draft) !== baseline;
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element)?.closest?.(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (
        dirty &&
        a &&
        a.target !== "_blank" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !e.altKey &&
        !window.confirm(t("periodic.discard"))
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, t]);
  const blank = (): Slot => ({
    key: null,
    name: t("periodic.work"),
    content: {
      name: t("periodic.work"),
      purpose: "add_on",
      applicability: { jobTypes: [jobType], propertyTypes: ["residential"] },
      sections: [
        {
          key: null,
          label: t("periodic.work"),
          tasks: [
            {
              key: null,
              label: "",
              completionRequired: true,
              photoRequired: false,
              notesAllowed: true,
            },
          ],
        },
      ],
    },
  });
  const open = (row?: NonNullable<typeof state>[number], force = false) => {
    if (!force && dirty && !window.confirm(t("periodic.discard"))) return;
    const next: Draft = row
      ? {
          ruleId: row.id,
          expectedRevisionId: row.revisionId,
          name: row.name,
          cadence: row.cadence,
          every: row.every,
          enabled: row.enabled,
          slots: row.slots.map((s) => ({
            ...s,
            content: {
              ...s.content,
              applicability: {
                jobTypes: [jobType],
                propertyTypes: ["residential"],
              },
            },
          })),
        }
      : {
          expectedRevisionId: null,
          name: "",
          cadence: "nth",
          every: 4,
          enabled: true,
          slots: [blank()],
        };
    setDraft(next);
    setBaseline(JSON.stringify(next));
    setTask(null);
    setError("");
    setStale(false);
    setInspect(false);
  };
  const latest = state?.find((r) => r.id === draft?.ruleId);
  const cancel = () => {
    if (!dirty || window.confirm(t("periodic.discard"))) {
      setDraft(null);
      setTask(null);
      setStale(false);
      setError("");
    }
  };
  if (!state) return <p role="status">{t("common.loading")}</p>;
  return (
    <div className="space-y-3 py-3 min-w-0">
      <p className="text-sm text-gray-600">{t("periodic.help")}</p>
      <p className="text-sm text-gray-600">{t("periodic.phase")}</p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {stale && (
        <div className="border border-amber-300 rounded p-3 space-y-2">
          <p>{t("periodic.stale")}</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setInspect(!inspect)}
          >
            {t("periodic.inspect")}
          </button>
          {latest && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                if (window.confirm(t("periodic.discard"))) {
                  open(latest, true);
                }
              }}
            >
              {t("periodic.reload")}
            </button>
          )}
          {inspect &&
            latest &&
            latest.slots.map((slot) => (
              <ChecklistPreview
                key={slot.key}
                sections={slot.content.sections}
                referenceContext={{
                  kind: "configuration",
                  revisionId: slot.checklistRevisionId,
                }}
              />
            ))}
        </div>
      )}
      {!draft && !restricted && !ended && (
        <button type="button" className="btn-secondary" onClick={() => open()}>
          {t("periodic.create")}
        </button>
      )}
      {draft && task !== null ? (
        <ChecklistEditor
          key={String(task) + ":" + draft.expectedRevisionId}
          initial={draft.slots[task].content}
          lockApplicability
          referenceRevisionId={draft.slots[task].checklistRevisionId}
          saveDisabled={restricted || ended}
          allowUnchangedSave
          onCancel={() => setTask(null)}
          onSave={async (content) => {
            setDraft({
              ...draft,
              slots: draft.slots.map((s, i) =>
                i === task ? { ...s, name: content.name, content } : s,
              ),
            });
            setTask(null);
          }}
        />
      ) : (
        draft && (
          <div className="space-y-3 border rounded-lg p-3">
            <label className="block text-sm">
              {t("periodic.name")}
              <input
                className="input-field w-full mt-1"
                maxLength={100}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="block text-sm">
              {t("periodic.cadence")}
              <select
                className="input-field w-full mt-1"
                value={draft.cadence}
                onChange={(e) => {
                  const cadence = e.target.value as Draft["cadence"];
                  setDraft({
                    ...draft,
                    cadence,
                    slots:
                      cadence === "rotation"
                        ? draft.slots.length > 1
                          ? draft.slots
                          : [draft.slots[0], blank()]
                        : [draft.slots[0]],
                  });
                }}
              >
                <option value="nth">{t("periodic.nth")}</option>
                <option value="rotation">{t("periodic.rotation")}</option>
                <option value="monthly">{t("periodic.monthly")}</option>
              </select>
            </label>
            {draft.cadence === "nth" && (
              <label className="block text-sm">
                {t("periodic.every")}
                <input
                  className="input-field w-full mt-1"
                  type="number"
                  min={1}
                  max={52}
                  value={draft.every}
                  onChange={(e) =>
                    setDraft({ ...draft, every: Number(e.target.value) })
                  }
                />
              </label>
            )}
            <p
              role="status"
              className="text-sm rounded bg-primary-50 p-3 break-words"
            >
              {t("periodic.summary." + draft.cadence, { count: draft.every })}
            </p>
            <label className="flex gap-2 items-center min-h-11">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) =>
                  setDraft({ ...draft, enabled: e.target.checked })
                }
              />
              {t("periodic.enabled")}
            </label>
            {draft.slots.map((slot, i) => (
              <div
                key={slot.key ?? i}
                className="border rounded p-3 flex flex-wrap gap-2 items-center"
              >
                <span className="mr-auto break-words">
                  {draft.cadence === "rotation"
                    ? t("periodic.slot", { count: i + 1 }) + " · "
                    : ""}
                  {slot.name}
                </span>
                <button
                  className="btn-secondary"
                  type="button"
                  onClick={() => setTask(i)}
                >
                  {t("periodic.editWork")}
                </button>
                {draft.cadence === "rotation" && draft.slots.length > 2 && (
                  <button
                    className="btn-secondary"
                    type="button"
                    onClick={() => {
                      if (window.confirm(t("periodic.removeSlot")))
                        setDraft({
                          ...draft,
                          slots: draft.slots.filter((_, n) => n !== i),
                        });
                    }}
                  >
                    {t("common.remove")}
                  </button>
                )}
              </div>
            ))}
            {draft.cadence === "rotation" && draft.slots.length < 8 && (
              <button
                className="btn-secondary"
                type="button"
                onClick={() =>
                  setDraft({ ...draft, slots: [...draft.slots, blank()] })
                }
              >
                {t("periodic.addSlot")}
              </button>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-primary"
                type="button"
                disabled={
                  busy || restricted || ended || !draft.name.trim() || stale
                }
                onClick={async () => {
                  if (lock.current) return;
                  lock.current = true;
                  setBusy(true);
                  setError("");
                  try {
                    await save({
                      ...args,
                      ...draft,
                      every: draft.cadence === "nth" ? draft.every : 1,
                      slots: draft.slots.map(({ key, name, content }) => ({
                        key,
                        name,
                        content,
                      })),
                    });
                    setDraft(null);
                  } catch (err) {
                    const code =
                      typeof err === "object" &&
                      err !== null &&
                      "data" in err &&
                      typeof err.data === "string"
                        ? err.data
                        : "periodic.errors.save";
                    setError(t(code));
                    if (code === "periodic.errors.stale") setStale(true);
                  } finally {
                    lock.current = false;
                    setBusy(false);
                  }
                }}
              >
                {t(busy ? "common.saving" : "periodic.publish")}
              </button>
              <button
                className="btn-secondary"
                type="button"
                disabled={busy}
                onClick={cancel}
              >
                {t("common.cancel")}
              </button>
            </div>
          </div>
        )
      )}
      {!draft && state.length === 0 && (
        <p className="text-sm">{t("periodic.empty")}</p>
      )}
      {!draft &&
        state.map((rule) => (
          <div
            key={rule.id}
            className="border rounded-lg p-3 space-y-2 break-words"
          >
            <h4 className="font-semibold">{rule.name}</h4>
            <p className="text-sm">
              {t("periodic.summary." + rule.cadence, { count: rule.every })}
            </p>
            <p className="text-sm">
              {t(rule.enabled ? "periodic.enabled" : "periodic.disabled")} ·{" "}
              {t("periodic.from", { date: rule.effectiveDate })}
            </p>
            {rule.slots.map((slot) => (
              <span className="inline-block mr-2 text-sm" key={slot.key}>
                {slot.name}
              </span>
            ))}
            <button
              className="btn-secondary block"
              type="button"
              disabled={restricted || ended}
              onClick={() => open(rule)}
            >
              {t("periodic.edit")}
            </button>
          </div>
        ))}
    </div>
  );
}

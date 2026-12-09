import { useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { useAuth, getStaffSessionToken } from "@/hooks/useAuth";
import { useAttachmentUpload } from "@/hooks/useAttachmentUpload";
import { ReferencePhotos } from "./ReferencePhotos";

type Formal = NonNullable<Doc<"managerInspections">["formal"]>;
type Task = Doc<"checklistRevisions">["sections"][number]["tasks"][number];
function errorKey(reason: unknown) {
  const message = reason instanceof Error ? reason.message : "";
  return message.match(/quality\.errors\.\w+/)?.[0] ?? "quality.error";
}
export function QualityInspectionPanel({ jobId }: { jobId: Id<"jobs"> }) {
  const { user } = useAuth();
  if (!user || !["owner", "manager"].includes(user.role)) return null;
  return <QualityJob jobId={jobId} />;
}
function QualityJob({ jobId }: { jobId: Id<"jobs"> }) {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const auth = { sessionToken: getStaffSessionToken() };
  const [selected, setSelected] = useState<Id<"managerInspections">>();
  const view = useQuery(api.qualityInspections.jobView, {
    ...auth,
    jobId,
    inspectionId: selected,
  });
  const history = usePaginatedQuery(
    api.qualityInspections.history,
    { ...auth, jobId },
    { initialNumItems: 5 },
  );
  const begin = useMutation(api.qualityInspections.begin),
    finalize = useMutation(api.qualityInspections.finalize),
    withdraw = useMutation(api.qualityInspections.withdraw);
  const reopen = useMutation(api.mutations.inspections.reopenInspection);
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const [events, setEvents] = useState(false),
    [editing, setEditing] = useState<string>();
  const lock = useRef(false);
  async function act(fn: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      await fn();
    } catch (reason) {
      setError(t(errorKey(reason)));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  if (!view)
    return (
      <section className="card">
        <p role="status">{t("checklists.loading")}</p>
      </section>
    );
  const assessment = view.assessment,
    formal = assessment?.formal,
    standard = view.standard;
  const state =
    formal?.state === "finalized" ? formal.outcome! : (formal?.state ?? "none");
  const current = !selected || selected === history.results[0]?.id;
  const canEdit =
    view.canInspect && view.eligible && formal?.state !== "withdrawn";
  return (
    <section className="card space-y-4" data-quality-panel>
      <header>
        <h2 className="text-xl font-bold">{t("quality.title")}</h2>
        <p className="mt-2 text-sm text-gray-600">{t("quality.policy")}</p>
      </header>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {!view.eligible && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm">
          {t("quality.eligibleHelp")}
        </p>
      )}
      <p
        role="status"
        className={`rounded-lg p-3 font-medium ${state === "failed" ? "bg-red-50 text-red-900" : state === "passed" ? "bg-green-50 text-green-900" : "bg-gray-100"}`}
      >
        {t(`quality.${state}`)}
      </p>
      {formal && (
        <div className="text-sm text-gray-600">
          <p>
            {t("quality.by", {
              name: formal.inspectorName,
              date: new Date(assessment!.createdAt).toLocaleString(
                i18n.language,
              ),
            })}
          </p>
          {formal.finalizedAt && (
            <p>
              {t("quality.by", {
                name: formal.finalizedByName,
                date: new Date(formal.finalizedAt).toLocaleString(
                  i18n.language,
                ),
              })}
            </p>
          )}
          {formal.amendedAt && (
            <>
              <p>{t("quality.amended")}</p>
              <p>
                {t("quality.original", {
                  outcome: t(`quality.${formal.originalOutcome}`),
                })}
              </p>
            </>
          )}
        </div>
      )}
      {standard ? (
        <div className="space-y-4">
          <div>
            <h3 className="font-semibold break-words">{standard.name}</h3>
            <p className="text-sm text-gray-500">
              {t("quality.version", { number: standard.number })}
              {formal ? ` · ${t("quality.standardAt")}` : ""}
            </p>
          </div>
          {formal && (
            <>
              <p className="text-sm font-medium">
                {t("quality.progress", {
                  done: formal.results.length,
                  total: standard.sections.reduce(
                    (n, s) => n + s.tasks.length,
                    0,
                  ),
                })}
              </p>
              {formal.results.some((r) => r.outcome === "fail") && (
                <aside className="rounded-lg border border-red-200 p-3">
                  <h4 className="font-semibold text-red-800">
                    {t("quality.failures")}
                  </h4>
                  <ul className="list-disc pl-5">
                    {formal.results
                      .filter((r) => r.outcome === "fail")
                      .map((r) => (
                        <li key={r.criterionKey}>
                          {
                            standard.sections
                              .flatMap((s) => s.tasks)
                              .find((task) => task.key === r.criterionKey)
                              ?.label
                          }
                          : {r.note}
                        </li>
                      ))}
                  </ul>
                </aside>
              )}
              {standard.sections.map((section) => (
                <section key={section.key} className="space-y-3">
                  <h3 className="font-semibold break-words">{section.label}</h3>
                  {section.tasks.map((task) => (
                    <Criterion
                      key={`${assessment!.id}:${task.key}`}
                      task={task}
                      formal={formal}
                      inspectionId={assessment!.id}
                      canEdit={Boolean(
                        canEdit && (!editing || editing === task.key),
                      )}
                      editing={editing === task.key}
                      onEditing={(value) =>
                        setEditing(value ? task.key : undefined)
                      }
                    />
                  ))}
                </section>
              ))}
            </>
          )}
        </div>
      ) : (
        <p>{t("quality.noStandard")}</p>
      )}
      {view.canInspect &&
        view.eligible &&
        view.cycleOpen &&
        Boolean(formal || standard) &&
        formal?.state !== "draft" &&
        current && (
          <button
            className="btn-primary touch-target"
            disabled={pending || Boolean(editing)}
            onClick={() =>
              act(async () => {
                const id = await begin({ ...auth, jobId });
                setSelected(id);
              })
            }
          >
            {t(formal ? "quality.next" : "quality.begin")}
          </button>
        )}
      {view.canInspect &&
        view.eligible &&
        !formal &&
        standard &&
        !view.cycleOpen && <p>{t("quality.errors.closed")}</p>}
      {formal?.state === "draft" && view.canInspect && (
        <div className="flex flex-wrap gap-3">
          <button
            className="btn-primary touch-target"
            disabled={pending || !view.eligible || Boolean(editing)}
            onClick={() => {
              if (window.confirm(t("quality.reviewFirst")))
                void act(() =>
                  finalize({
                    ...auth,
                    inspectionId: assessment!.id,
                    expectedVersion: formal.version,
                    operationId: crypto.randomUUID(),
                  }),
                );
            }}
          >
            {t("quality.finalize")}
          </button>
          <button
            className="btn-secondary touch-target"
            disabled={pending || Boolean(editing)}
            onClick={() => {
              const reason = window.prompt(t("quality.withdrawHelp"));
              if (reason)
                void act(() =>
                  withdraw({
                    ...auth,
                    inspectionId: assessment!.id,
                    expectedVersion: formal.version,
                    operationId: crypto.randomUUID(),
                    reason,
                  }),
                );
            }}
          >
            {t("quality.withdraw")}
          </button>
        </div>
      )}
      {user?.role === "owner" && !view.cycleOpen && !pending && (
        <button
          className="btn-secondary touch-target"
          disabled={Boolean(editing)}
          onClick={() =>
            act(() => reopen({ ...auth, userId: user._id, jobId }))
          }
        >
          {t("quality.reopen")}
        </button>
      )}
      {assessment && (
        <>
          <button
            className="btn-secondary touch-target"
            onClick={() => setEvents(!events)}
          >
            {t("quality.changes")}
          </button>
          {events && <FindingHistory inspectionId={assessment.id} />}
        </>
      )}
      <details>
        <summary className="cursor-pointer py-3 font-semibold">
          {t("quality.history")}
        </summary>
        <div className="space-y-2">
          {history.results.length === 0 && (
            <p className="text-sm">{t("quality.empty")}</p>
          )}
          {history.results.map((row) => (
            <button
              key={row.id}
              disabled={Boolean(editing)}
              className="btn-secondary touch-target w-full text-left whitespace-normal"
              onClick={() => {
                setSelected(row.id);
                setEvents(false);
              }}
            >
              {row.formal.standardName} ·{" "}
              {t(
                `quality.${row.formal.state === "finalized" ? row.formal.outcome : row.formal.state}`,
              )}{" "}
              · {row.formal.inspectorName} ·{" "}
              {new Date(row.createdAt).toLocaleDateString(i18n.language)}
            </button>
          ))}
          {history.status === "CanLoadMore" && (
            <button
              className="btn-secondary touch-target"
              onClick={() => history.loadMore(5)}
            >
              {t("checklists.loadMore")}
            </button>
          )}
        </div>
      </details>
      <p className="text-xs text-gray-500">{t("quality.readiness")}</p>
    </section>
  );
}
function Criterion({
  task,
  formal,
  inspectionId,
  canEdit,
  editing,
  onEditing,
}: {
  task: Task;
  formal: Formal;
  inspectionId: Id<"managerInspections">;
  canEdit: boolean;
  editing: boolean;
  onEditing: (value: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const saved = formal.results.find((r) => r.criterionKey === task.key);
  const [evidence, setEvidence] = useState(false);
  return (
    <article
      className="rounded-lg border border-gray-200 p-3 space-y-3"
      data-criterion={task.key}
    >
      <h4 className="font-medium break-words">{task.label}</h4>
      {task.instructions && (
        <p className="whitespace-pre-wrap text-sm">{task.instructions}</p>
      )}
      <div className="flex flex-wrap gap-2 text-xs text-gray-600">
        {task.completionRequired && <span>{t("quality.required")}</span>}
        {task.photoRequired && <span>{t("quality.photoRequired")}</span>}
      </div>
      {saved && (
        <div className="text-sm space-y-1">
          <p
            className={
              saved.outcome === "fail"
                ? "font-semibold text-red-800"
                : "font-semibold"
            }
          >
            {t(`quality.${saved.outcome}`)}
          </p>
          <p className="whitespace-pre-wrap break-words">{saved.note}</p>
          <p className="text-xs text-gray-500">
            {t("quality.by", {
              name: saved.actorName,
              date: new Date(saved.at).toLocaleString(i18n.language),
            })}
          </p>
        </div>
      )}
      <ReferencePhotos
        assetIds={task.referencePhotoIds}
        taskLabel={task.label}
        context={{ kind: "inspection", inspectionId }}
      />
      {Boolean(saved?.photos.length) && (
        <>
          <button
            className="btn-secondary touch-target"
            onClick={() => setEvidence(!evidence)}
          >
            {t("quality.viewEvidence")} ({saved!.photos.length})
          </button>
          {evidence && (
            <Evidence inspectionId={inspectionId} criterionKey={task.key} />
          )}
        </>
      )}
      {canEdit && !editing && (
        <button
          className="btn-secondary touch-target"
          onClick={() => onEditing(true)}
        >
          {t(saved ? "quality.correction" : "quality.criterion")}
        </button>
      )}
      {editing && (
        <CriterionEditor
          task={task}
          formal={formal}
          inspectionId={inspectionId}
          canEdit={canEdit}
          done={() => onEditing(false)}
        />
      )}
    </article>
  );
}
function CriterionEditor({
  task,
  formal,
  inspectionId,
  canEdit,
  done,
}: {
  task: Task;
  formal: Formal;
  inspectionId: Id<"managerInspections">;
  canEdit: boolean;
  done: () => void;
}) {
  const { t } = useTranslation();
  const upload = useAttachmentUpload();
  const save = useMutation(api.qualityInspections.saveCriterion);
  const saved = formal.results.find((r) => r.criterionKey === task.key);
  const [base, setBase] = useState(() => formal.version);
  const [outcome, setOutcome] = useState<"pass" | "fail" | "not_applicable">(
      saved?.outcome ?? "pass",
    ),
    [note, setNote] = useState(saved?.note ?? ""),
    [reason, setReason] = useState("");
  const [photos, setPhotos] = useState<
    { storageId: Id<"_storage">; intentId: Id<"attachmentUploadIntents"> }[]
  >([]);
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [inspectLatest, setInspectLatest] = useState(false);
  const lock = useRef(false);
  const stale = base !== formal.version;
  async function persist() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      await save({
        sessionToken: getStaffSessionToken(),
        inspectionId,
        criterionKey: task.key,
        expectedVersion: base,
        operationId: crypto.randomUUID(),
        outcome,
        note,
        reason: reason || undefined,
        photos,
      });
      done();
    } catch (e) {
      setError(t(errorKey(e)));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <div className="space-y-3 border-t pt-3">
      {stale && (
        <aside className="rounded-lg bg-amber-50 p-3 space-y-3">
          <p role="alert">{t("quality.conflictHelp")}</p>
          <button
            className="btn-secondary touch-target"
            onClick={() => setInspectLatest(!inspectLatest)}
          >
            {t("quality.inspectLatest")}
          </button>
          {inspectLatest && (
            <p>
              {saved
                ? `${t(`quality.${saved.outcome}`)}: ${saved.note}`
                : t("quality.none")}
            </p>
          )}
          <button
            className="btn-secondary touch-target"
            onClick={() => {
              if (window.confirm(t("quality.reloadWarning"))) {
                setBase(formal.version);
                setOutcome(saved?.outcome ?? "pass");
                setNote(saved?.note ?? "");
                setReason("");
                setPhotos([]);
                setError("");
              }
            }}
          >
            {t("quality.reload")}
          </button>
        </aside>
      )}
      <fieldset disabled={pending || !canEdit} className="space-y-3">
        <legend className="sr-only">{task.label}</legend>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t("quality.criterion")}
        >
          {(
            [
              "pass",
              "fail",
              ...(task.allowNotApplicable ? ["not_applicable"] : []),
            ] as (typeof outcome)[]
          ).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={outcome === value}
              className={
                outcome === value
                  ? "btn-primary touch-target"
                  : "btn-secondary touch-target"
              }
              onClick={() => setOutcome(value)}
            >
              {t(`quality.${value}`)}
            </button>
          ))}
        </div>
        <label className="block text-sm">
          {t("quality.details")}
          <textarea
            className="input-field mt-1 w-full"
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {saved && (
          <label className="block text-sm">
            {t("quality.reason")}
            <textarea
              className="input-field mt-1 w-full"
              rows={2}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        )}
        <label className="block text-sm">
          {t("quality.evidence")} ({photos.length})
          <input
            className="mt-2 block w-full text-sm"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            disabled={photos.length + (saved?.photos.length ?? 0) >= 5}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file || lock.current) return;
              lock.current = true;
              setPending(true);
              try {
                const result = await upload(
                  {
                    kind: "qualityInspectionPhoto",
                    inspectionId,
                    criterionKey: task.key,
                  },
                  file,
                  getStaffSessionToken(),
                );
                setPhotos((p) => [
                  ...p,
                  {
                    storageId: result.storageId,
                    intentId: result.uploadIntentId,
                  },
                ]);
              } catch (e) {
                setError(t(errorKey(e)));
              } finally {
                lock.current = false;
                setPending(false);
              }
            }}
          />
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-primary touch-target"
          disabled={pending || stale || !canEdit}
          onClick={persist}
        >
          {t(pending ? "quality.saving" : "quality.save")}
        </button>
        <button
          className="btn-secondary touch-target"
          disabled={pending}
          onClick={() => {
            if (window.confirm(t("checklists.discardHelp"))) done();
          }}
        >
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}
function Evidence({
  inspectionId,
  criterionKey,
}: {
  inspectionId: Id<"managerInspections">;
  criterionKey: string;
}) {
  const { t } = useTranslation();
  const photos = useQuery(api.qualityInspections.evidenceUrls, {
    sessionToken: getStaffSessionToken(),
    inspectionId,
    criterionKey,
  });
  return (
    <div className="grid grid-cols-2 gap-2">
      {photos?.map(
        (p) =>
          p.url && (
            <a
              key={p.storageId}
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <img
                className="h-32 w-full rounded object-contain"
                src={p.url}
                alt={t("quality.viewEvidence")}
              />
            </a>
          ),
      )}
    </div>
  );
}
function FindingHistory({
  inspectionId,
}: {
  inspectionId: Id<"managerInspections">;
}) {
  const { t, i18n } = useTranslation();
  const { results, status, loadMore } = usePaginatedQuery(
    api.qualityInspections.events,
    { sessionToken: getStaffSessionToken(), inspectionId },
    { initialNumItems: 10 },
  );
  return (
    <div className="space-y-2 text-sm">
      {results.map((row) => (
        <div key={row.version} className="rounded border p-3">
          <p>
            {t("quality.by", {
              name: row.actorName,
              date: new Date(row.at).toLocaleString(i18n.language),
            })}
          </p>
          {row.before && (
            <p>
              {t(`quality.${row.before.outcome}`)}: {row.before.note}
            </p>
          )}
          {row.after && (
            <p>
              → {t(`quality.${row.after.outcome}`)}: {row.after.note}
            </p>
          )}
          {row.reason && <p>{row.reason}</p>}
        </div>
      ))}
      {status === "CanLoadMore" && (
        <button
          className="btn-secondary touch-target"
          onClick={() => loadMore(10)}
        >
          {t("checklists.loadMore")}
        </button>
      )}
    </div>
  );
}

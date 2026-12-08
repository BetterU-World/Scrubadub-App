import { useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { useAttachmentUpload } from "@/hooks/useAttachmentUpload";
export type ExceptionData = FunctionReturnType<typeof api.taskExceptions.get>;
export function exceptionMessage(error: unknown, t: (key: string) => string) {
  const message = error instanceof Error ? error.message : String(error);
  const key =
    message.match(/exceptions\.errors\.[A-Za-z]+/)?.[0] ??
    (message.includes("collaboration.errors.conflict")
      ? "exceptions.errors.conflict"
      : undefined);
  return t(key ?? "exceptions.errors.generic");
}
export function useTaskExceptions(jobId: Id<"jobs">, enabled = true) {
  return useQuery(
    api.taskExceptions.get,
    enabled ? { sessionToken: getStaffSessionToken(), jobId } : "skip",
  );
}
export function TaskExceptionItem({
  data,
  itemId,
}: {
  data: ExceptionData | undefined;
  itemId: Id<"formItems">;
}) {
  const { t } = useTranslation(),
    { user } = useAuth(),
    report = useMutation(api.taskExceptions.report),
    change = useMutation(api.taskExceptions.change),
    upload = useAttachmentUpload();
  const [draft, setDraft] = useState<null | {
    id?: Id<"taskExceptions">;
    revision: number;
    action:
      | "report"
      | "amend"
      | "withdraw"
      | "acknowledge"
      | "followup"
      | "resolve"
      | "complete";
    reason:
      | "no_access"
      | "supplies"
      | "unsafe"
      | "equipment"
      | "client_restriction"
      | "other";
    note: string;
    details: string;
    completionRevision: number;
  }>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    file = useRef<File | null>(null),
    staged = useRef<{
      storageId: Id<"_storage">;
      uploadIntentId: Id<"attachmentUploadIntents">;
    } | null>(null),
    request = useRef({ fingerprint: "", id: "" });
  if (!data) return null;
  const task = data.tasks.find((i) => i.id === itemId);
  if (!task) return null;
  const reports = data.reports.filter((r) => r.itemId === itemId);
  const open = (
    action: NonNullable<typeof draft>["action"],
    r?: ExceptionData["reports"][number],
  ) => {
    if (lock.current) return;
    if (draft && !window.confirm(t("exceptions.discard"))) return;
    setError("");
    file.current = null;
    staged.current = null;
    setDraft({
      id: r?.id,
      revision: r?.revision ?? 0,
      action,
      reason: r?.reason ?? "no_access",
      note: r?.note ?? "",
      details: "",
      completionRevision: task.completionRevision,
    });
  };
  const submit = async () => {
    if (!draft || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (file.current && !staged.current)
        staged.current = await upload(
          { kind: "taskExceptionPhoto", itemId },
          file.current,
          getStaffSessionToken(),
        );
      const attachment = staged.current
        ? {
            photoStorageId: staged.current.storageId,
            uploadIntentId: staged.current.uploadIntentId,
          }
        : {};
      const payload = { ...draft, ...attachment };
      const fingerprint = JSON.stringify(payload);
      if (request.current.fingerprint !== fingerprint)
        request.current = { fingerprint, id: crypto.randomUUID() };
      if (draft.action === "report")
        await report({
          sessionToken: getStaffSessionToken(),
          operationId: request.current.id,
          itemId,
          reason: draft.reason,
          note: draft.note,
          ...attachment,
        });
      else
        await change({
          sessionToken: getStaffSessionToken(),
          operationId: request.current.id,
          exceptionId: draft.id!,
          expectedRevision: draft.revision,
          action: draft.action,
          details: draft.details,
          ...(draft.action === "amend"
            ? { note: draft.note, reason: draft.reason }
            : {}),
          expectedCompletionRevision: draft.completionRevision,
          ...attachment,
        });
      setDraft(null);
      file.current = null;
      staged.current = null;
    } catch (e) {
      setError(exceptionMessage(e, t));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <div
      className="mt-2 min-w-0 space-y-2 text-sm"
      data-testid={`exception-item-${itemId}`}
    >
      {data.canReport &&
        !task.completed &&
        !reports.some((r) => r.active && r.reporterId === user?._id) && (
          <button
            className="btn-secondary min-h-11"
            onClick={() => open("report")}
          >
            {t("exceptions.unable")}
          </button>
        )}
      {reports.map((r) => (
        <div
          key={r.id}
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 break-words"
        >
          <p className="font-semibold">
            {t(`exceptions.states.${r.state}`)} ·{" "}
            {t(`exceptions.reasons.${r.reason}`)}
          </p>
          <p className="whitespace-pre-wrap">{r.note}</p>
          <p>
            {t("exceptions.reportedBy", { name: r.reporterName })} ·{" "}
            {new Date(r.createdAt).toLocaleString()}
          </p>
          {r.evidenceCount > 0 && (
            <ExceptionEvidence id={r.id} count={r.evidenceCount} />
          )}
          <p>{t("exceptions.notCompletion")}</p>
          {r.active && (
            <div className="flex flex-wrap gap-2">
              {((data.canReport && r.reporterId === user?._id) ||
                (data.reviewer &&
                  ["in_progress", "exception_review"].includes(
                    data.status,
                  ))) && (
                <>
                  <button
                    className="btn-secondary min-h-11"
                    onClick={() => open("amend", r)}
                  >
                    {t("exceptions.amend")}
                  </button>
                  <button
                    className="btn-secondary min-h-11"
                    onClick={() => open("withdraw", r)}
                  >
                    {t("exceptions.withdraw")}
                  </button>
                </>
              )}
              {data.canReport && !data.remediationPaused && !task.completed && (
                <button
                  className="btn-secondary min-h-11"
                  onClick={() => open("complete", r)}
                >
                  {t("exceptions.complete")}
                </button>
              )}
              {data.reviewer &&
                ["in_progress", "exception_review"].includes(data.status) && (
                  <>
                    {(["acknowledge", "followup", "resolve"] as const).map(
                      (action) => (
                        <button
                          key={action}
                          className="btn-secondary min-h-11"
                          onClick={() => open(action, r)}
                        >
                          {t(`exceptions.${action}`)}
                        </button>
                      ),
                    )}
                  </>
                )}
            </div>
          )}
        </div>
      ))}
      {draft && (
        <form
          className="rounded-lg border border-gray-400 p-3 space-y-3"
          aria-label={t(
            `exceptions.${draft.action === "report" ? "unable" : draft.action}`,
          )}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="font-semibold">
            {t(
              `exceptions.${draft.action === "report" ? "unable" : draft.action}`,
            )}
          </p>
          {["report", "amend"].includes(draft.action) && (
            <>
              <label className="block">
                {t("exceptions.reason")}
                <select
                  className="input w-full"
                  value={draft.reason}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      reason: e.target.value as typeof draft.reason,
                    })
                  }
                >
                  {[
                    "no_access",
                    "supplies",
                    "unsafe",
                    "equipment",
                    "client_restriction",
                    "other",
                  ].map((r) => (
                    <option key={r} value={r}>
                      {t(`exceptions.reasons.${r}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                {t("exceptions.note")}
                <textarea
                  className="input w-full"
                  maxLength={1000}
                  required={draft.reason === "other"}
                  minLength={draft.reason === "other" ? 5 : undefined}
                  value={draft.note}
                  disabled={busy}
                  onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                />
              </label>
              {data.canReport && (
                <label className="block">
                  {t("exceptions.evidence")}
                  <input
                    className="block w-full"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    disabled={busy}
                    onChange={(e) => {
                      file.current = e.target.files?.[0] ?? null;
                      staged.current = null;
                    }}
                  />
                </label>
              )}
            </>
          )}
          {draft.action !== "report" && (
            <label className="block">
              {t("exceptions.details")}
              <textarea
                className="input w-full"
                required
                minLength={5}
                maxLength={1000}
                disabled={busy}
                value={draft.details}
                onChange={(e) =>
                  setDraft({ ...draft, details: e.target.value })
                }
              />
            </label>
          )}
          {draft.action === "complete" && (
            <p>{t("exceptions.completeWarning")}</p>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error} {t("exceptions.draftKept")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary min-h-11" disabled={busy}>
              {t("exceptions.save")}
            </button>
            <button
              type="button"
              className="btn-secondary min-h-11"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t("exceptions.discard"))) setDraft(null);
              }}
            >
              {t("exceptions.cancel")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
function ExceptionEvidence({
  id,
  count,
}: {
  id: Id<"taskExceptions">;
  count: number;
}) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  const photos = useQuery(
    api.taskExceptions.evidence,
    open ? { sessionToken: getStaffSessionToken(), exceptionId: id } : "skip",
  );
  return (
    <div>
      <button className="min-h-11 underline" onClick={() => setOpen(!open)}>
        {t("exceptions.viewEvidence", { count })}
      </button>
      {open &&
        photos?.map((p, i) => (
          <div key={i}>
            {p.url && (
              <img
                className="max-h-64 max-w-full rounded"
                src={p.url}
                alt={t("exceptions.supportingPhoto")}
                loading="lazy"
              />
            )}
            <p>{new Date(p.at).toLocaleString()}</p>
          </div>
        ))}
    </div>
  );
}
export function TaskExceptionsPanel({
  jobId,
  data: provided,
}: {
  jobId: Id<"jobs">;
  data?: ExceptionData;
}) {
  const own = useTaskExceptions(jobId, !provided),
    data = provided ?? own,
    { t } = useTranslation();
  const handoff = useMutation(api.taskExceptions.handoff),
    review = useMutation(api.taskExceptions.review),
    resume = useMutation(api.mutations.jobs.resumeJob);
  const [action, setAction] = useState<
      null | "handoff" | "acknowledge" | "followup" | "reopen"
    >(null),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [history, setHistory] = useState(false),
    [token, setToken] = useState("");
  const lock = useRef(false),
    request = useRef({ fingerprint: "", id: "" });
  if (!data) return null;
  if (!data.reports.length && !data.endedAt) return null;
  const begin = (next: NonNullable<typeof action>) => {
    if (lock.current) return;
    if (action && !window.confirm(t("exceptions.discard"))) return;
    setAction(next);
    setToken(data.token);
    setReason("");
    setError("");
  };
  const submit = async () => {
    if (!action || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const payload = {
      sessionToken: getStaffSessionToken(),
      jobId,
      expectedState: token,
      reason,
    };
    const fingerprint = JSON.stringify({ ...payload, action });
    if (request.current.fingerprint !== fingerprint)
      request.current = { fingerprint, id: crypto.randomUUID() };
    try {
      if (action === "handoff")
        await handoff({ ...payload, operationId: request.current.id });
      else
        await review({ ...payload, operationId: request.current.id, action });
      setAction(null);
    } catch (e) {
      setError(exceptionMessage(e, t));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  return (
    <section
      className="card space-y-3 min-w-0 break-words"
      aria-label={t("exceptions.title")}
    >
      <h2 className="font-semibold">{t("exceptions.title")}</h2>
      <p>{t("exceptions.notCompletion")}</p>
      {data.remediationPaused && data.canReport && (
        <div className="space-y-2">
          <p>{t("exceptions.resumeWarning")}</p>
          <button
            className="btn-primary min-h-11"
            disabled={busy}
            onClick={async () => {
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              setError("");
              try {
                await resume({ sessionToken: getStaffSessionToken(), jobId });
              } catch (e) {
                setError(exceptionMessage(e, t));
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            {t("exceptions.resume")}
          </button>
        </div>
      )}
      {error && !action && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {data.status === "exception_review" && (
        <p className="font-semibold" role="status">
          {t("exceptions.visitEnded")} ·{" "}
          {t(`exceptions.dispositions.${data.disposition ?? "pending"}`)}
        </p>
      )}
      {data.endedAt && (
        <p>
          {t("exceptions.endedBy", {
            name: data.endedBy ?? "",
            time: new Date(data.endedAt).toLocaleString(),
          })}
        </p>
      )}
      {data.status === "exception_review" && (
        <div>
          <h3 className="font-medium">{t("exceptions.incomplete")}</h3>
          {data.tasks
            .filter((i) => i.completionRequired && !i.completed)
            .map((i) => (
              <p key={i.id}>○ {i.name}</p>
            ))}
        </div>
      )}
      {data.canHandoff && data.reports.some((r) => r.active) && (
        <button
          className="btn-primary min-h-11"
          onClick={() => begin("handoff")}
        >
          {t("exceptions.handoff")}
        </button>
      )}
      {data.reviewer && data.status === "exception_review" && (
        <div className="flex flex-wrap gap-2">
          {(["acknowledge", "followup", "reopen"] as const)
            .filter((a) => a !== "reopen" || data.canReopen)
            .map((a) => (
              <button
                className="btn-secondary min-h-11"
                key={a}
                onClick={() => begin(a)}
              >
                {t(`exceptions.${a}`)}
              </button>
            ))}
        </div>
      )}
      {action && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p>
            {t(
              action === "handoff"
                ? "exceptions.handoffWarning"
                : action === "reopen"
                  ? "exceptions.reopenWarning"
                  : "exceptions.notCompletion",
            )}
          </p>
          <label className="block">
            {t("exceptions.details")}
            <textarea
              className="input w-full"
              value={reason}
              minLength={5}
              maxLength={1000}
              required
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {error && (
            <p className="text-red-700" role="alert">
              {error} {t("exceptions.draftKept")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary min-h-11" disabled={busy}>
              {t("exceptions.confirm")}
            </button>
            <button
              type="button"
              className="btn-secondary min-h-11"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t("exceptions.discard"))) setAction(null);
              }}
            >
              {t("exceptions.cancel")}
            </button>
          </div>
        </form>
      )}
      <button
        className="min-h-11 underline"
        onClick={() => setHistory(!history)}
      >
        {t("exceptions.history")}
      </button>
      {history && <ExceptionHistory jobId={jobId} />}
    </section>
  );
}
function ExceptionHistory({ jobId }: { jobId: Id<"jobs"> }) {
  const { t } = useTranslation();
  const { results, status, loadMore } = usePaginatedQuery(
    api.taskExceptions.history,
    { sessionToken: getStaffSessionToken(), jobId },
    { initialNumItems: 10 },
  );
  return (
    <div className="space-y-3">
      {results.map((e) => (
        <div key={e.id} className="border-l-2 border-amber-400 pl-3">
          <p>
            {t(`exceptions.events.${e.action}`)} · {e.actorName} ·{" "}
            {new Date(e.at).toLocaleString()}
          </p>
          <p className="whitespace-pre-wrap break-words">{e.reason}</p>
          {[e.before, e.after].map((raw, i) => {
            if (!raw) return null;
            const value = JSON.parse(raw) as { note: string; state: string };
            return (
              <p key={i} className="whitespace-pre-wrap break-words">
                {t(i ? "exceptions.after" : "exceptions.before")}:{" "}
                {t(`exceptions.states.${value.state}`)} · {value.note}
              </p>
            );
          })}
        </div>
      ))}
      {status === "CanLoadMore" && (
        <button className="btn-secondary min-h-11" onClick={() => loadMore(10)}>
          {t("exceptions.more")}
        </button>
      )}
    </div>
  );
}
export function JobTaskExceptions({ jobId }: { jobId: Id<"jobs"> }) {
  const data = useTaskExceptions(jobId);
  return (
    <>
      <TaskExceptionsPanel jobId={jobId} data={data} />
      {data?.tasks
        .filter((i) => data.reports.some((r) => r.itemId === i.id))
        .map((i) => (
          <section key={i.id} className="card">
            <h3 className="font-medium">
              {i.completed ? "✓" : "○"} {i.name}
            </h3>
            <TaskExceptionItem data={data} itemId={i.id} />
          </section>
        ))}
    </>
  );
}

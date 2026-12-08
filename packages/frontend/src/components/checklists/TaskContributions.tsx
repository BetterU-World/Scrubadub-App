import { useEffect, useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { useAuth, getStaffSessionToken } from "@/hooks/useAuth";
import { useAttachmentUpload } from "@/hooks/useAttachmentUpload";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { collaborationMessage } from "@/lib/collaborationError";
import type { FunctionReturnType } from "convex/server";
type Entry = FunctionReturnType<
  typeof api.collaborativeExecution.list
>["entries"][number];
type Draft = {
  kind: "note" | "photo" | "legacyNote" | "legacyPhoto" | "completion";
  id?: Id<"taskContributions">;
  revision: number;
  note: string;
  completed?: boolean;
  reviewer: boolean;
  reason: string;
  operationId: string;
};
export function TaskContributions({ item }: { item: Doc<"formItems"> }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="min-w-0 mt-2 text-sm">
      {item.note && (
        <p className="text-xs whitespace-pre-wrap break-words text-gray-600">
          {t(
            item.primaryNoteContributionId
              ? "collaboration.savedNote"
              : "collaboration.legacy",
          )}
          : {item.note}
        </p>
      )}
      {item.completed && (
        <p className="text-xs text-gray-600">
          {t("collaboration.completedBy", {
            name:
              item.completionConfirmation?.confirmedByName ??
              t("collaboration.earlierContributor"),
          })}
        </p>
      )}
      {item.lastContribution && (
        <p className="text-xs text-gray-500" aria-live="polite">
          {t("collaboration.updatedBy", { name: item.lastContribution.name })}
        </p>
      )}
      <details
        onToggle={(e) => {
          if (e.target === e.currentTarget)
            if (e.currentTarget.open) setLoaded(true);
        }}
      >
        <summary className="min-h-11 cursor-pointer py-3 text-primary-700">
          {t("collaboration.details", { count: item.contributionCount ?? 0 })}
        </summary>
        {loaded && (
          <ErrorBoundary
            fallback={<p role="status">{t("collaboration.unavailable")}</p>}
          >
            <Content item={item} />
          </ErrorBoundary>
        )}
      </details>
    </div>
  );
}
function Content({ item }: { item: Doc<"formItems"> }) {
  const { sessionToken } = useAuth(),
    { t } = useTranslation();
  const data = useQuery(api.collaborativeExecution.list, {
    sessionToken,
    itemId: item._id,
  });
  const add = useMutation(api.collaborativeExecution.add),
    correct = useMutation(api.collaborativeExecution.correct),
    upload = useAttachmentUpload();
  const [draft, setDraft] = useState<Draft | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [history, setHistory] = useState(false);
  const lock = useRef(false),
    file = useRef<File | null>(null),
    staged = useRef<{
      storageId: Id<"_storage">;
      uploadIntentId: Id<"attachmentUploadIntents">;
    } | null>(null);
  useEffect(() => {
    if (!draft) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft]);
  const begin = (kind: Draft["kind"], reviewer = false, entry?: Entry) => {
    if (draft && !window.confirm(t("collaboration.discard"))) return;
    setError("");
    file.current = null;
    staged.current = null;
    setDraft({
      kind,
      reviewer,
      id: entry?.id,
      revision:
        entry?.revision ??
        (kind === "completion"
          ? (item.completionRevision ?? 0)
          : kind === "legacyNote"
            ? (item.noteRevision ?? 0)
            : (item.photoRevision ?? 0)),
      note: entry?.note ?? (kind === "legacyNote" ? (item.note ?? "") : ""),
      completed: !item.completed,
      reason: "",
      operationId: crypto.randomUUID(),
    });
  };
  const cancel = () => {
    if (busy || !window.confirm(t("collaboration.discard"))) return;
    setDraft(null);
    file.current = null;
    staged.current = null;
    setError("");
  };
  async function save() {
    if (!draft || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      let photo = staged.current;
      if (draft.kind === "photo" || draft.kind === "legacyPhoto") {
        if (!photo) {
          if (!file.current) throw Error("file");
          photo = await upload(
            {
              kind: draft.reviewer
                ? "formItemCorrectionPhoto"
                : "formItemPhoto",
              itemId: item._id,
            },
            file.current,
            getStaffSessionToken(),
          );
          staged.current = photo;
        }
      }
      const value = {
        sessionToken: getStaffSessionToken(),
        itemId: item._id,
        operationId: draft.operationId,
        expectedRevision: draft.revision,
        ...(draft.id ? { contributionId: draft.id } : {}),
        ...(draft.kind === "completion"
          ? { completed: draft.completed }
          : draft.kind === "note" || draft.kind === "legacyNote"
            ? { note: draft.note }
            : photo
              ? {
                  photoStorageId: photo.storageId,
                  uploadIntentId: photo.uploadIntentId,
                }
              : {}),
      };
      if (draft.reviewer)
        await correct({ ...value, kind: draft.kind, reason: draft.reason });
      else if (draft.kind === "note" || draft.kind === "photo")
        await add({ ...value, kind: draft.kind });
      setDraft(null);
      file.current = null;
      staged.current = null;
    } catch (e) {
      setError(collaborationMessage(e, t));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!data) return <p role="status">{t("common.loading")}</p>;
  return (
    <div className="space-y-3 rounded border p-3 min-w-0">
      {!item.primaryNoteContributionId && item.note && (
        <p className="whitespace-pre-wrap break-words">
          {t("collaboration.legacy")}: {item.note}
        </p>
      )}
      {data.entries.map((entry) => (
        <article
          key={entry.id}
          className="border rounded p-2 space-y-2 min-w-0"
        >
          <p className="text-xs font-medium break-words">{entry.authorName}</p>
          {entry.editedByName&&<p className="text-xs text-gray-600 break-words">{t("collaboration.correctedBy",{name:entry.editedByName})}</p>}
          {entry.note && (
            <p className="whitespace-pre-wrap break-words">{entry.note}</p>
          )}
          {entry.photoUrl && (
            <a href={entry.photoUrl} target="_blank" rel="noreferrer">
              <img
                alt={t("collaboration.executionPhoto")}
                loading="lazy"
                src={entry.photoUrl}
                className="h-24 w-32 object-cover rounded border"
              />
            </a>
          )}
          {((entry.own && data.canWrite) || data.canCorrect) && (
            <button
              type="button"
              disabled={busy}
              className="min-h-11 underline text-primary-700"
              onClick={() =>
                begin(entry.kind, !(entry.own && data.canWrite), entry)
              }
            >
              {t(
                entry.own && data.canWrite
                  ? "collaboration.editOwn"
                  : "collaboration.correct",
              )}
            </button>
          )}
        </article>
      ))}
      {data.canWrite && (
        <div className="flex flex-wrap gap-2">
          {item.notesAllowed !== false && (
            <button
              type="button"
              disabled={busy}
              className="btn-secondary min-h-11"
              onClick={() => begin("note")}
            >
              {t("collaboration.addNote")}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            className="btn-secondary min-h-11"
            onClick={() => begin("photo")}
          >
            {t("collaboration.addPhoto")}
          </button>
        </div>
      )}
      {data.canCorrect && (
        <details>
          <summary className="cursor-pointer min-h-11 py-3">
            {t("collaboration.reviewer")}
          </summary>
          <p className="text-xs">{t("collaboration.correctionHelp")}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              className="btn-secondary min-h-11"
              onClick={() => begin("completion", true)}
            >
              {t("collaboration.correctCompletion")}
            </button>
            {item.note && !item.primaryNoteContributionId && (
              <button
                type="button"
                disabled={busy}
                className="btn-secondary min-h-11"
                onClick={() => begin("legacyNote", true)}
              >
                {t("collaboration.correctLegacyNote")}
              </button>
            )}
            {item.photoStorageId && !item.primaryPhotoContributionId && (
              <button
                type="button"
                disabled={busy}
                className="btn-secondary min-h-11"
                onClick={() => begin("legacyPhoto", true)}
              >
                {t("collaboration.correctLegacyPhoto")}
              </button>
            )}
          </div>
        </details>
      )}
      {draft && (
        <form
          className="space-y-3 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <p className="font-medium">
            {t(
              draft.reviewer
                ? "collaboration.correct"
                : "collaboration.editOwn",
            )}
          </p>
          {draft.kind === "note" || draft.kind === "legacyNote" ? (
            <label className="block">
              {t("collaboration.note")}
              <textarea
                className="input-field w-full mt-1"
                value={draft.note}
                maxLength={2000}
                required
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
              />
            </label>
          ) : draft.kind === "completion" ? (
            <label className="flex gap-2 py-3">
              <input
                type="checkbox"
                checked={draft.completed}
                disabled={busy}
                onChange={(e) =>
                  setDraft({ ...draft, completed: e.target.checked })
                }
              />
              {t("collaboration.completed")}
            </label>
          ) : (
            <label className="block">
              {t("collaboration.executionPhoto")}
              <input
                aria-label={t("collaboration.executionPhoto")}
                type="file"
                className="block w-full mt-2"
                accept="image/jpeg,image/png,image/webp,image/gif"
                disabled={busy}
                onChange={(e) => {
                  file.current = e.target.files?.[0] ?? null;
                  staged.current = null;
                }}
              />
            </label>
          )}
          {draft.reviewer && (
            <label className="block">
              {t("collaboration.reason")}
              <textarea
                className="input-field w-full mt-1"
                required
                minLength={5}
                maxLength={1000}
                value={draft.reason}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
              />
            </label>
          )}
          {error && (
            <div role="alert" className="text-red-700">
              <p>{error}</p>
              <p>{t("collaboration.draftKept")}</p>
              <button
                type="button"
                className="underline min-h-11"
                disabled={busy}
                onClick={cancel}
              >
                {t("collaboration.reload")}
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="btn-primary min-h-11"
              disabled={busy}
            >
              {t(busy ? "common.loading" : "common.save")}
            </button>
            <button
              type="button"
              className="btn-secondary min-h-11"
              disabled={busy}
              onClick={cancel}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}
      <button
        type="button"
        className="underline min-h-11"
        aria-expanded={history}
        onClick={() => setHistory(!history)}
      >
        {t("collaboration.history")}
      </button>
      {history && <History itemId={item._id} />}
    </div>
  );
}
function History({ itemId }: { itemId: Id<"formItems"> }) {
  const { sessionToken } = useAuth(),
    { t, i18n } = useTranslation();
  const { results, status, loadMore } = usePaginatedQuery(
    api.collaborativeExecution.history,
    { sessionToken, itemId },
    { initialNumItems: 10 },
  );
  return (
    <div className="space-y-3 text-xs">
      {results.map((row) => (
        <article
          key={row.id}
          className="rounded border p-2 space-y-1 break-words"
        >
          <p>
            {row.actorName} ·{" "}
            {new Intl.DateTimeFormat(i18n.language, {
              dateStyle: "short",
              timeStyle: "short",
            }).format(row.at)}
          </p>
          {row.reason && (
            <p>
              {t("collaboration.reason")}: {row.reason}
            </p>
          )}
          <p>
            {t("collaboration.before")}:{" "}
            {row.before.note ??
              (row.before.completed === undefined
                ? "—"
                : t(
                    row.before.completed
                      ? "collaboration.completed"
                      : "collaboration.incomplete",
                  ))}
          </p>
          <p>
            {t("collaboration.after")}:{" "}
            {row.after.note ??
              (row.after.completed === undefined
                ? "—"
                : t(
                    row.after.completed
                      ? "collaboration.completed"
                      : "collaboration.incomplete",
                  ))}
          </p>
          {row.beforePhotoUrl && (
            <a
              className="underline inline-block min-h-11 py-3 mr-3"
              href={row.beforePhotoUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t("collaboration.previousPhoto")}
            </a>
          )}
          {row.afterPhotoUrl && (
            <a
              className="underline inline-block min-h-11 py-3"
              href={row.afterPhotoUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t("collaboration.executionPhoto")}
            </a>
          )}
        </article>
      ))}
      {status === "CanLoadMore" && (
        <button
          type="button"
          className="min-h-11 underline"
          onClick={() => loadMore(10)}
        >
          {t("collaboration.more")}
        </button>
      )}
    </div>
  );
}

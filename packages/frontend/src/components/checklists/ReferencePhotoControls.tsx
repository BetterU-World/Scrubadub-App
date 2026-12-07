import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { REFERENCE_LIMITS, REFERENCE_MIME_TYPES } from "../../../../../convex/lib/referencePhotoModel";
import { useAuth } from "@/hooks/useAuth";
import { ReferencePhotos } from "./ReferencePhotos";

type Props = {
  referenceRevisionId?: Id<"checklistRevisions"> | null; ids?: Id<"referencePhotoAssets">[]; label: string; total: number; onChange: (ids: Id<"referencePhotoAssets">[]) => void; onPendingChange: (pending: boolean) => void;
};
export function ReferencePhotoControls(props: Props) {
  const { t } = useTranslation(); const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary className="cursor-pointer min-h-11 py-3 text-sm font-medium">{t("referencePhotos.optional")}{props.ids?.length ? ` (${props.ids.length})` : ""}</summary>
    {open && <ReferencePhotoUpload {...props} />}
  </details>;
}
function ReferencePhotoUpload({ referenceRevisionId, ids = [], label, total, onChange, onPendingChange }: Props) {
  const { t } = useTranslation(); const { sessionToken } = useAuth();
  const begin = useMutation(api.referencePhotos.begin), finish = useMutation(api.referencePhotos.finish);
  const [pending, setPending] = useState(false); const [error, setError] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const controller = useRef<AbortController | null>(null); const active = useRef(false);
  const pendingCallback = useRef(onPendingChange); pendingCallback.current = onPendingChange;
  const changeCallback = useRef(onChange); changeCallback.current = onChange;
  const idsRef = useRef(ids); idsRef.current = ids;
  function mark(value: boolean) { if (active.current !== value) { active.current = value; pendingCallback.current(value); } }
  useEffect(() => () => { controller.current?.abort(); controller.current = null; mark(false); }, []);
  async function upload(file: File) {
    if (controller.current) return;
    if (!REFERENCE_MIME_TYPES.some(type => type === file.type) || file.size <= 0 || file.size > REFERENCE_LIMITS.bytes) { setError(t("referencePhotos.invalid")); return; }
    if (ids.length >= REFERENCE_LIMITS.perTask || total >= REFERENCE_LIMITS.perChecklist) { setError(t("referencePhotos.limit")); return; }
    const request = new AbortController(); controller.current = request; mark(true); setPending(true); setError("");
    try {
      const issued = await begin({ sessionToken, mimeType: file.type });
      if (request.signal.aborted) return;
      const response = await fetch(issued.uploadUrl, { method: "POST", signal: request.signal, headers: { "Content-Type": issued.contentType }, body: file });
      if (!response.ok) throw Error("upload");
      const data = await response.json() as { storageId: Id<"_storage"> };
      if (request.signal.aborted) return;
      const assetId = await finish({ sessionToken, assetId: issued.assetId, intentId: issued.intentId, storageId: data.storageId });
      if (!request.signal.aborted) { changeCallback.current([...idsRef.current, assetId]); setShowPreview(true); }
    } catch { if (!request.signal.aborted) setError(t("referencePhotos.uploadFailed")); }
    finally { if (controller.current === request) { controller.current = null; mark(false); setPending(false); } }
  }
  return <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-3">
    <p className="text-sm font-medium">{t("referencePhotos.optional")}</p><p className="text-xs text-gray-500">{t("referencePhotos.help")}</p>
    <ReferencePhotos assetIds={ids} taskLabel={label} expanded={showPreview} context={{ kind: "configuration", revisionId: referenceRevisionId ?? undefined }} />
    {ids.map((id, index) => <div key={id} className="flex flex-wrap items-center gap-2 text-sm"><span>{t("referencePhotos.number", { number: index + 1 })}</span>
      <button type="button" className="btn-secondary touch-target" disabled={index === 0} onClick={() => { const next = [...ids]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; onChange(next); }}>{t("referencePhotos.moveEarlier")}</button>
      <button type="button" className="btn-secondary touch-target" disabled={index === ids.length - 1} onClick={() => { const next = [...ids]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; onChange(next); }}>{t("referencePhotos.moveLater")}</button>
      <button type="button" className="btn-secondary touch-target text-red-700" onClick={() => onChange(ids.filter(value => value !== id))}>{t("referencePhotos.remove")}</button>
    </div>)}
    <label className={`btn-secondary inline-flex min-h-11 items-center ${pending || ids.length >= REFERENCE_LIMITS.perTask || total >= REFERENCE_LIMITS.perChecklist ? "opacity-50" : "cursor-pointer"}`}>
      {t("referencePhotos.add")}<input className="sr-only" type="file" accept={REFERENCE_MIME_TYPES.join(",")} disabled={pending || ids.length >= REFERENCE_LIMITS.perTask || total >= REFERENCE_LIMITS.perChecklist} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
    </label>
    <p className="text-xs text-gray-500">{t("referencePhotos.limits")}</p>
    {pending && <div role="status"><p className="text-sm">{t("referencePhotos.uploading")}</p><progress aria-label={t("referencePhotos.uploading")} className="w-full" /><button type="button" className="btn-secondary touch-target" onClick={() => { controller.current?.abort(); controller.current = null; mark(false); setPending(false); }}>{t("referencePhotos.cancelUpload")}</button></div>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}

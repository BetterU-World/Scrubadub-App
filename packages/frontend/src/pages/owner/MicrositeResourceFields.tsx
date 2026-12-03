import { useId, useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { PDF_LIMITS, type ResourceEntry } from "../../../../../convex/lib/micrositeResourcesModel";
import { useCanonicalResourceUpload } from "@/components/documents/useCanonicalResourceUpload";
import { resourceSiteUrl } from "@/components/documents/resourceModel";
import { fetchResourceBlob } from "@/components/documents/resourceTransfer";
import { OrderButtons } from "./MiniSiteSectionEditor";
import { LEGACY_PUBLIC_PDF_BYTES, PDF_POLICY_V2, PDF_POLICY_V3 } from "@/lib/micrositePdfContract";
import type { PdfReason } from "@/lib/micrositePdfDiagnostics";

const MiB = 1024 * 1024;
const errorKey = {
  PDF_VERSION_UNAVAILABLE: "versionUnavailable",
  PDF_SIZE_UNAVAILABLE: "tooLarge",
  PDF_RETRY_LIMIT: "retryLimit",
  PDF_CHECK_CAPACITY: "capacity",
  PDF_V2_UNAVAILABLE: "v2Unavailable",
  PDF_V3_UNAVAILABLE: "v3Unavailable",
} as const;

export type PickerResource = {
  id: Id<"companyResources">; title: string; filename: string; bytes: number; mime: string;
  eligible: boolean; canRetry: boolean; designated: boolean; version?: string; approval?: string;
  state: "unchecked" | "checking" | "passed" | "rejected" | "unavailable";
  reason?: PdfReason;
  inspectionPolicy?: string; canReinspect?: boolean; reinspectionPolicy?: typeof PDF_POLICY_V2 | typeof PDF_POLICY_V3;
};

export function MicrositeResourceFields({ sessionToken, entries, rows, published, uploadLimit = LEGACY_PUBLIC_PDF_BYTES, onChange }: {
  sessionToken: string; entries: ResourceEntry[]; rows: PickerResource[] | undefined; published: ResourceEntry[];
  uploadLimit?: number;
  onChange: (update: (entries: ResourceEntry[]) => ResourceEntry[]) => void;
}) {
  const { t, i18n } = useTranslation();
  const fileHelp = useId();
  const [mode, setMode] = useState<"choose" | "upload" | null>(null);
  const [search, setSearch] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [acknowledged, setAcknowledged] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [transfer, setTransfer] = useState<number | "preparing" | "validating" | null>(null);
  const [uploaded, setUploaded] = useState(false);
  const limit = uploadLimit / MiB;
  const sizeLabel = (bytes: number) => {
    const unit = bytes >= MiB ? "MiB" : "KiB";
    const amount = new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 }).format(bytes / (unit === "MiB" ? MiB : 1024));
    return `${amount} ${unit}`;
  };
  const tooLargeToCheck = (row: PickerResource) => row.bytes > uploadLimit && !["passed", "checking", "rejected"].includes(row.state);
  const request = useMutation(api.micrositeResources.requestInspection);
  const approve = useMutation(api.micrositeResources.approve);
  const upload = useCanonicalResourceUpload();
  const byId = new Map(rows?.map((row) => [row.id, row]));
  const selected = new Set(entries.map(({ resourceId }) => resourceId));
  const filtered = rows?.filter((row) => `${row.title} ${row.filename}`.toLowerCase().includes(search.trim().toLowerCase()));
  const full = entries.length >= PDF_LIMITS.entries;
  const change = (id: string, values: Partial<ResourceEntry>) =>
    onChange((items) => items.map((item) => item.id === id ? { ...item, ...values } : item));

  const add = (id: Id<"companyResources">, name: string) => {
    // Reuse only the server's approval for this currently checked file version.
    // Selecting an unchecked/private PDF must never grant public approval.
    const row = byId.get(id);
    const approval = row?.eligible && row.state === "passed" && row.version ? row.approval : undefined;
    onChange((items) => items.length >= PDF_LIMITS.entries || items.some(({ resourceId }) => resourceId === id) ? items
      : [...items, { id: crypto.randomUUID(), resourceId: id, enabled: true, title: Array.from(name).slice(0, PDF_LIMITS.title).join(""), description: "", ...(approval ? { approval } : {}) }]);
    setMode(null);
  };

  const perform = async (operation: () => Promise<unknown>) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try { await operation(); }
    catch (failure) {
      const code = failure instanceof ConvexError ? failure.data : undefined;
      setError(typeof code === "string" && Object.prototype.hasOwnProperty.call(errorKey, code)
        ? errorKey[code as keyof typeof errorKey] : "actionFailed");
    }
    finally { setBusy(false); }
  };

  const uploadFile = () => perform(async () => {
    if (!title.trim()) { setError("titleRequired"); return; }
    if (!file || !/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) { setError("pdfRequired"); return; }
    if (file.size < 1) { setError("invalidUpload"); return; }
    if (file.size > uploadLimit) { setError("tooLarge"); return; }
    const name = title.trim();
    let validating = false;
    setUploaded(false);
    setTransfer("preparing");
    try {
      const id = await upload({
        sessionToken, requestId: crypto.randomUUID(), file, title: name,
        signal: AbortSignal.timeout(90_000), progress: (fraction) => setTransfer(fraction),
        validating: () => { validating = true; setTransfer("validating"); },
      });
      add(id as Id<"companyResources">, name);
      setFile(null);
      setTitle("");
      setUploaded(true);
    } catch {
      setError(validating ? "invalidUpload" : "interrupted");
    } finally {
      setTransfer(null);
    }
  });

  const downloadPrivate = (row: PickerResource) => perform(async () => {
    const site = resourceSiteUrl(import.meta.env.VITE_CONVEX_URL, import.meta.env.VITE_CONVEX_SITE_URL);
    const blob = await fetchResourceBlob({ site, route: "staff", resourceId: row.id, sessionToken, onProgress: () => {} });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = row.filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });

  return <div className="min-w-0 space-y-3">
    <p className="text-sm text-gray-600">{t("miniSiteResources.help")}</p>
    <ol className="list-inside list-decimal space-y-1 rounded-lg bg-gray-50 p-3 text-sm text-gray-800">
      {(["stepSelect", "stepCheck", "stepApprove", "stepSave"] as const).map((step) => <li key={step}>{t(`miniSiteResources.${step}`)}</li>)}
    </ol>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-secondary touch-target" disabled={full || busy}
        onClick={() => setMode(mode === "choose" ? null : "choose")}>{t("miniSiteResources.choose")}</button>
      <button type="button" className="btn-secondary touch-target" disabled={full || busy}
        onClick={() => setMode(mode === "upload" ? null : "upload")}>{t("miniSiteResources.upload")}</button>
    </div>
    {error && <p role="alert" className="break-words text-sm text-red-700">{t(`miniSiteResources.${error}`, { limit })}</p>}
    {uploaded && !busy && !error && <p role="status" className="text-sm text-gray-600">{t("miniSiteResources.uploadSaved")}</p>}
    {busy && <p role="status" className="text-sm text-gray-600">{t(transfer === "validating" ? "resourcesHub.validating"
      : transfer !== null ? "miniSiteResources.uploading" : "miniSiteResources.working")}</p>}
    {typeof transfer === "number" && <progress className="w-full" aria-label={t("miniSiteResources.uploading")} max={1} value={transfer} />}
    {mode === "choose" && <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <label className="block text-sm">{t("miniSiteResources.search")}<input className="input-field" value={search}
        onChange={(event) => setSearch(event.target.value)} /></label>
      {!rows ? <p role="status">{t("miniSiteResources.working")}</p>
        : !filtered?.length ? <p className="text-sm">{t("miniSiteResources.noDocuments")}</p>
        : <ul className="max-h-72 space-y-2 overflow-auto">{filtered.map((row) => <li key={row.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
          <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-medium">{row.title}</p><p className="text-xs text-gray-600">
            {row.filename} · {row.mime === "application/pdf" ? "PDF" : row.mime} · {sizeLabel(row.bytes)}
          </p></div>
          {row.mime === "application/pdf" && (tooLargeToCheck(row) || row.bytes > PDF_LIMITS.bytes) &&
            <p className="w-full text-xs text-gray-600">{t("miniSiteResources.privateTooLarge", { limit })}</p>}
          <button type="button" className="btn-secondary touch-target" disabled={full || selected.has(row.id) || !row.eligible || tooLargeToCheck(row)}
            onClick={() => add(row.id, row.title)}>{t(selected.has(row.id) ? "miniSiteResources.selected"
              : row.eligible && !tooLargeToCheck(row) ? "miniSiteResources.select" : "miniSiteResources.ineligible")}</button>
        </li>)}</ul>}
    </div>}
    {mode === "upload" && <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <p className="text-sm text-gray-600">{t("miniSiteResources.canonicalHelp")}</p>
      <label className="block text-sm">{t("miniSiteResources.title")}<input className="input-field" disabled={busy}
        maxLength={PDF_LIMITS.title} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <p id={fileHelp} className="text-sm text-gray-600">{t("miniSiteResources.choosePdf", { limit })}</p>
      <label className="block min-w-0 text-sm">{t("miniSiteResources.file")}<input className="block min-h-11 w-full min-w-0 max-w-full" disabled={busy}
        type="file" accept="application/pdf,.pdf" aria-describedby={fileHelp} onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          setError("");
        }} /></label>
      {file && <p className="text-sm [overflow-wrap:anywhere]">{file.name} · {sizeLabel(file.size)}</p>}
      <button type="button" className="btn-primary touch-target" disabled={busy} onClick={() => void uploadFile()}>
        {t("miniSiteResources.upload")}
      </button>
    </div>}
    {entries.map((entry, index) => {
      const row = byId.get(entry.resourceId);
      const approved = !!entry.approval && entry.approval === row?.approval && row.state === "passed";
      const isLive = approved && published.some((item) => item.id === entry.id && item.enabled && item.approval === entry.approval);
      const status = !rows ? "working" : !row?.eligible ? "missing" : !entry.enabled ? "hidden" : isLive ? "published"
        : approved ? "approved" : entry.approval && row.state === "unchecked" ? "reapproval" : row.state;
      return <fieldset key={entry.id} className="min-w-0 space-y-2 rounded-lg border border-gray-200 p-3">
        <legend className="max-w-full break-words px-1 font-semibold">{row?.title ?? entry.title}</legend>
        {row && <p className="text-xs text-gray-600 [overflow-wrap:anywhere]">{row.filename} · {sizeLabel(row.bytes)}</p>}
        <p className={`rounded-lg p-3 text-sm ${approved ? "bg-green-50 text-green-900" : "bg-amber-50 text-amber-950"}`} aria-live="polite">{t(`miniSiteResources.${status}`)}</p>
        {row && (row.state === "rejected" || row.state === "unavailable") && <p className="text-sm text-gray-700" role="status">
          {t(row.inspectionPolicy === PDF_POLICY_V2 && row.reason === "UNSAFE_REFERENCE" ? "miniSiteResources.v2UnsafeReference"
            : `miniSiteResources.reasons.${row.reason ?? (row.state === "rejected" ? "LEGACY_REJECTION" : "CHECK_UNAVAILABLE")}`)}
        </p>}
        {row?.inspectionPolicy === PDF_POLICY_V3 && <p className="text-xs text-gray-600">{t("miniSiteResources.policyV3")}</p>}
        {row?.inspectionPolicy === PDF_POLICY_V2 && <p className="text-xs text-gray-600">{t("miniSiteResources.policyV2")}</p>}
        {row && tooLargeToCheck(row) && <p className="text-sm text-gray-600">{t("miniSiteResources.privateTooLarge", { limit })}</p>}
        {row?.state === "unavailable" && !row.canRetry && <p className="text-sm text-gray-600">{t("miniSiteResources.retryLimit")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={entry.enabled}
            onChange={(event) => change(entry.id, { enabled: event.target.checked })} />{t("miniSiteMedia.showEntry")}</label>
          <OrderButtons label={entry.title} index={index} count={entries.length} onMove={(offset) => onChange((items) => {
            const reordered = [...items];
            [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
            return reordered;
          })} />
          <button type="button" className="btn-secondary touch-target"
            onClick={() => onChange((items) => items.filter(({ id }) => id !== entry.id))}>{t("common.delete")}</button>
        </div>
        <label className="block text-sm">{t("miniSiteResources.title")}<input className="input-field"
          value={entry.title} maxLength={PDF_LIMITS.title} onChange={(event) => change(entry.id, { title: event.target.value })} /></label>
        <label className="block text-sm">{t("miniSiteResources.description")}<textarea className="input-field" rows={2}
          value={entry.description} maxLength={PDF_LIMITS.description}
          onChange={(event) => change(entry.id, { description: event.target.value })} /></label>
        {row && <button type="button" className="btn-secondary touch-target" disabled={busy}
          onClick={() => void downloadPrivate(row)}>{t("miniSiteResources.privateDownload")}</button>}
        {row?.eligible && row.canReinspect && !tooLargeToCheck(row) && <div className="space-y-2">
          <p className="text-sm text-gray-600">{t("miniSiteResources.reinspectHelp")}</p>
          <button type="button" className="btn-secondary touch-target" disabled={busy}
            onClick={() => void perform(() => request({ sessionToken, resourceId: row.id, designate: true, policy: row.reinspectionPolicy ?? PDF_POLICY_V2 }))}>
            {t("miniSiteResources.reinspect")}
          </button>
        </div>}
        {row?.eligible && !tooLargeToCheck(row) && (row.state === "unchecked" || (row.state === "unavailable" && row.canRetry)) &&
          <button type="button" className="btn-secondary touch-target" disabled={busy}
            onClick={() => void perform(() => request({ sessionToken, resourceId: row.id, designate: true,
              ...(row.inspectionPolicy === PDF_POLICY_V3 ? { policy: PDF_POLICY_V3 } : row.inspectionPolicy === PDF_POLICY_V2 ? { policy: PDF_POLICY_V2 } : {}) }))}>
            {t(row.state === "unavailable" ? "miniSiteResources.retryCheck" : "miniSiteResources.check")}
          </button>}
        {row?.eligible && row.version && !approved && <div className="space-y-2">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox"
            checked={acknowledged[entry.id] === row.version} onChange={(event) => setAcknowledged((current) =>
              ({ ...current, [entry.id]: event.target.checked ? row.version! : "" }))} />{t("miniSiteResources.acknowledge")}</label>
          <button type="button" className="btn-secondary touch-target" disabled={busy || acknowledged[entry.id] !== row.version}
            onClick={() => void perform(async () => {
              const approval = await approve({ sessionToken, resourceId: row.id, expectedVersion: row.version!, acknowledged: true,
                ...(row.inspectionPolicy === PDF_POLICY_V3 ? { policy: PDF_POLICY_V3 } : row.inspectionPolicy === PDF_POLICY_V2 ? { policy: PDF_POLICY_V2 } : {}) });
              change(entry.id, { approval });
            })}>{t("miniSiteResources.approve")}</button>
        </div>}
      </fieldset>;
    })}
  </div>;
}

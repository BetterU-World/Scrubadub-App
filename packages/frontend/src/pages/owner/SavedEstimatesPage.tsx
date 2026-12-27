import { EstimatingWorkspace } from "@/components/owner/EstimatingWorkspace";
import { SavedWorkList } from "@/components/owner/SavedWorkList";
import { useEffect, useRef, useState } from "react";
import { Link, useRoute } from "wouter";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Infer } from "convex/values";
import type { draftResult } from "../../../../../convex/lib/estimateDraftModel";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { PageHeader } from "@/components/ui/PageHeader";
import { SmartEstimateFields } from "@/components/owner/SmartEstimateFields";
import { EstimatePriceAdjustment, EstimateProfileSelect, applyEstimateProfile, estimatePreview } from "@/components/owner/EstimateControls";
import type { EstimateAuth } from "@/components/owner/SmartEstimateBuilder";

type Draft = NonNullable<FunctionReturnType<typeof api.queries.smartEstimatePreview.savedDraft>>;
type Outcome = Infer<typeof draftResult>;
function draftFingerprint(value: unknown) {
  return JSON.stringify(value, (_key, entry) => entry && typeof entry === "object" && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : entry);
}
export function SavedEstimatesPage() {
  const { user, sessionToken } = useAuth(); const { t } = useTranslation();
  const auth = user && sessionToken ? { userId: user._id, sessionToken } : null;
  const allowed = useQuery(api.queries.smartEstimatePreview.quickAccess, auth ?? "skip");
  if (!auth || allowed === undefined) return <PageLoader />;
  if (!allowed) return <section className="card" role="status"><h1>{t("quickEstimate.unavailable")}</h1><Link href="/">{t("quickEstimate.back")}</Link></section>;
  return <SavedEstimateRoutes auth={auth} />;
}
function SavedEstimateRoutes({ auth }: { auth: EstimateAuth }) {
  const [, params] = useRoute("/estimates/saved/:estimateId");
  return params ? <EstimatingWorkspace estimateId={params.estimateId as Id<"smartEstimates">} /> : <SavedWorkList auth={auth} />;
}
function LegacySavedEstimateRoutes({ auth }: { auth: EstimateAuth }) {
  const [, params] = useRoute("/estimates/saved/:estimateId");
  return params ? <SavedEstimateDetail auth={auth} estimateId={params.estimateId as Id<"smartEstimates">} /> : <SavedEstimateList auth={auth} />;
}
function SavedEstimateList({ auth }: { auth: EstimateAuth }) {
  const { t } = useTranslation(); const [archived, setArchived] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(api.queries.smartEstimatePreview.savedList, { ...auth, archived }, { initialNumItems: 25 });
  return <div className="mx-auto max-w-3xl space-y-4">
    <PageHeader title={t("estimateDrafts.title")} back={{ href: "/requests", label: t("navigation.backToRequests") }} />
    <Link href="/estimates/quick" className="btn-primary inline-flex min-h-11 items-center">{t("estimateDrafts.new")}</Link>
    <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />{t("estimateDrafts.showArchived")}</label>
    {status === "LoadingFirstPage" ? <PageLoader /> : results.length === 0 ? <p>{t("estimateDrafts.empty")}</p> : <ul className="space-y-3">{results.map(row => <li key={row.id}>
      <Link href={`/estimates/saved/${row.id}`} className="card block min-h-11 break-words hover:border-primary-500">
        <span className="font-semibold">{row.displayName || t("estimateDrafts.untitled")}</span>
        {row.prospect?.address && <p>{row.prospect.address}</p>}
        <p className="text-sm text-gray-600">{t(row.archived ? "estimateDrafts.archived" : row.clientRequestId ? "estimateDrafts.linked" : "estimateDrafts.private")}</p>
      </Link>
    </li>)}</ul>}
    {status === "CanLoadMore" && <button className="btn-secondary min-h-11" onClick={() => loadMore(25)}>{t("estimateDrafts.more")}</button>}
    {status === "LoadingMore" && <p role="status">{t("common.loading")}</p>}
  </div>;
}
function SavedEstimateDetail({ auth, estimateId }: { auth: EstimateAuth; estimateId: Id<"smartEstimates"> }) {
  const row = useQuery(api.queries.smartEstimatePreview.savedDraft, { ...auth, estimateId }); const { t } = useTranslation();
  if (row === undefined) return <PageLoader />;
  if (!row) return <p role="status">{t("estimateDrafts.notFound")}</p>;
  return <SavedEstimateEditor key={row.id} auth={auth} row={row} />;
}
export function SavedEstimateEditor({ auth, row }: { auth: EstimateAuth; row: Draft }) {
  const { t, i18n } = useTranslation(); const { restricted } = useWorkspaceRestriction();
  const [input, setInput] = useState(row.input); const [override, setOverride] = useState(row.override);
  const [profileRevisionId, setProfile] = useState(row.profileRevisionId);
  const [prospect, setProspect] = useState(row.prospect ?? {});
  const [revision, setRevision] = useState(row.draftRevision);
  const fingerprint = () => draftFingerprint({ input, override, profileRevisionId, prospect });
  const [saved, setSaved] = useState(fingerprint);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const [linking, setLinking] = useState(false); const [request, setRequest] = useState("new");
  const operation = useRef<{ action: string; key: string; revision: number }>(); const inFlight = useRef(false);
  const notice = useRef<HTMLElement>(null);
  const profiles = useQuery(api.queries.smartEstimatePreview.profiles, auth);
  const save = useMutation(api.mutations.smartEstimates.savePrivate);
  const archive = useMutation(api.mutations.smartEstimates.archivePrivate);
  const restore = useMutation(api.mutations.smartEstimates.restorePrivate);
  const associate = useMutation(api.mutations.smartEstimates.associatePrivate);
  const requests = usePaginatedQuery(api.queries.smartEstimatePreview.associationRequests, linking ? auth : "skip", { initialNumItems: 25 });
  const preview = estimatePreview(input, [], override);
  const dirty = fingerprint() !== saved;
  const blocked = !!outcome && outcome.status !== "saved";
  useEffect(() => { if (outcome || error) notice.current?.focus(); }, [outcome, error]);
  function useSavedVersion() {
    setInput(row.input); setOverride(row.override); setProfile(row.profileRevisionId); setProspect(row.prospect ?? {});
    setRevision(row.draftRevision); setSaved(draftFingerprint({ input: row.input, override: row.override, profileRevisionId: row.profileRevisionId, prospect: row.prospect ?? {} }));
    operation.current = undefined; setOutcome(undefined); setError(false); setLinking(false);
  }
  const canContinue = outcome?.status === "recovered" && operation.current?.action === "save" &&
    !row.archived && !row.clientRequestId;
  function continueWithEntries() {
    if (!canContinue || row.draftRevision !== outcome?.draftRevision || restricted || busy) return;
    // Explicitly keep local edits against the recovered canonical revision. Do not
    // issue a write or adopt a newer revision that has not been reviewed.
    setRevision(outcome.draftRevision);
    setSaved(draftFingerprint({ input: row.input, override: row.override, profileRevisionId: row.profileRevisionId, prospect: row.prospect ?? {} }));
    operation.current = undefined; setOutcome(undefined); setError(false); setLinking(false);
  }
  async function submit(action: "save" | "archive" | "restore" | "associate") {
    if (inFlight.current || blocked || restricted) return;
    inFlight.current = true; setBusy(true); setError(false);
    operation.current ??= { action, key: crypto.randomUUID(), revision };
    // An uncertain operation must be recovered before a different action can be issued.
    if (operation.current.action !== action) { setBusy(false); inFlight.current = false; return; }
    const args = { ...auth, estimateId: row.id, expectedDraftRevision: operation.current.revision, operationKey: operation.current.key };
    try {
      const result = action === "save" ? await save({ ...args, input, override, profileRevisionId, prospect })
        : action === "archive" ? await archive(args) : action === "restore" ? await restore(args)
          : await associate({ ...args, target: request === "new" ? { kind: "new", customer: { kind: "prospect", name: prospect.name ?? "", email: prospect.email ?? "" }, leadType: prospect.leadType ?? "residential", address: prospect.address }
            : { kind: "existing", requestId: request as Id<"clientRequests"> } });
      setOutcome(result);
      if (result.status === "saved") { setRevision(result.draftRevision); setSaved(fingerprint()); operation.current = undefined; setLinking(false); }
    } catch { setError(true); } finally { inFlight.current = false; setBusy(false); }
  }
  const locked = busy || row.archived || !!row.clientRequestId || restricted;
  return <div className="mx-auto min-w-0 max-w-3xl space-y-5">
    <PageHeader title={t("estimateDrafts.untitled")} back={{ href: "/estimates/saved", label: t("estimateDrafts.title") }} />
    <p role="status">{t(row.archived ? "estimateDrafts.archived" : row.clientRequestId ? "estimateDrafts.linked" : dirty ? "estimateDrafts.unsaved" : "estimateDrafts.saved")}</p>
    {row.draftRevision > revision && !outcome && <p role="status">{t("estimateDrafts.newer")}</p>}
    {(outcome || error) && <section ref={notice} tabIndex={-1} role={error ? "alert" : "status"} className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <p>{t(error ? "estimateDrafts.failed" : `estimateDrafts.${outcome!.status}`)}</p>
      {error && operation.current && <button className="btn-secondary min-h-11" disabled={busy || restricted} onClick={() => void submit(operation.current!.action as "save" | "archive" | "restore" | "associate")}>{t("estimateDrafts.retry")}</button>}
      {blocked && <><p>{t("estimateDrafts.retained")}</p><Link href={outcome?.occupiedEstimateId ? `/estimates/saved/${outcome.occupiedEstimateId}` : `/estimates/saved/${row.id}`} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex min-h-11 items-center">{t("estimateDrafts.review")}</Link>
        <button className="btn-secondary min-h-11" onClick={useSavedVersion}>{t("estimateDrafts.useSaved")}</button>
        {canContinue && <><p>{t("estimateDrafts.continueHelp")}</p><button className="btn-primary min-h-11" disabled={busy || restricted || row.draftRevision !== outcome.draftRevision} onClick={continueWithEntries}>{t("estimateDrafts.continueEditing")}</button></>}
      </>}
    </section>}
    {row.clientRequestId && <Link href={`/requests/${row.clientRequestId}?estimate=1`} className="btn-primary inline-flex min-h-11 items-center">{t("quickEstimate.openEstimate")}</Link>}
    <div className="card space-y-5">
      <fieldset disabled={locked} className="min-w-0 space-y-5">
        <SmartEstimateFields input={input} onChange={setInput} />
        <EstimateProfileSelect profiles={profiles ?? []} value={profileRevisionId} onChange={id => { const p = profiles?.find(p => p.revisionId === id); setProfile(p?.revisionId); if (p) setInput(previous => applyEstimateProfile(previous, p.defaults)); }} />
        <EstimatePriceAdjustment value={override?.baseCents} reason={override?.reason ?? ""} onChange={(baseCents, reason) => setOverride(baseCents === undefined ? undefined : { baseCents, reason: reason || undefined })} />
        <details><summary className="min-h-11 cursor-pointer py-3">{t("estimateDrafts.optional")}</summary><div className="space-y-4 pt-3">
          {(["name", "email", "address"] as const).map(field => <label className="block text-sm font-medium" key={field}>{t(`estimateDrafts.${field}`)}
            <input className="input-field mt-1" inputMode={field === "email" ? "email" : "text"} value={prospect[field] ?? ""} maxLength={field === "address" ? 500 : 200} onChange={e => { const value = e.target.value; setProspect(p => ({ ...p, [field]: value })); }} />
          </label>)}
          <label className="block text-sm font-medium">{t("quickEstimate.locationType")}<select className="input-field mt-1" value={prospect.leadType ?? ""} onChange={e => { const value = e.target.value; setProspect(p => ({ ...p, leadType: value as typeof p.leadType || undefined })); }}>
            <option value="">{t("estimateDrafts.unspecified")}</option>{(["residential", "str_airbnb", "commercial"] as const).map(type => <option key={type} value={type}>{t(`leadTypes.${type}`)}</option>)}
          </select></label>
        </div></details>
      </fieldset>
      <output className="block break-words text-3xl font-bold" aria-live="polite">{preview.calculation ? new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD" }).format(preview.calculation.approvedBaseCents / 100) : "—"}</output>
      <p className="text-sm text-gray-600">{t("quickEstimate.addOnsNotIncluded")}</p>
      {!blocked && !row.clientRequestId && <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {!row.archived && <button className="btn-primary min-h-11" disabled={busy || restricted || (!!operation.current && operation.current.action !== "save")} onClick={() => void submit("save")}>{t("estimateDrafts.save")}</button>}
        <button className="btn-secondary min-h-11" disabled={busy || (dirty && !operation.current) || restricted || (!!operation.current && !["archive", "restore"].includes(operation.current.action))} onClick={() => void submit(row.archived ? "restore" : "archive")}>{t(row.archived ? "estimateDrafts.restore" : "estimateDrafts.archive")}</button>
        {!row.archived && <button className="btn-secondary min-h-11" disabled={busy || dirty || restricted || !!operation.current} onClick={() => setLinking(!linking)}>{t("estimateDrafts.connect")}</button>}
      </div>}
      {linking && !blocked && !row.clientRequestId && <section className="space-y-4 border-t pt-4">
        <h2 className="text-lg font-semibold">{t("estimateDrafts.connect")}</h2><p>{t("estimateDrafts.connectHelp")}</p>
        <label className="block text-sm font-medium">{t("estimateDrafts.request")}<select className="input-field mt-1" disabled={busy || !!operation.current} value={request} onChange={e => setRequest(e.target.value)}>
          <option value="new">{t("estimateDrafts.newRequest")}</option>{requests.results.map(r => <option key={r.id} value={r.id} disabled={r.archived}>{r.name}</option>)}
        </select></label>
        {requests.status === "CanLoadMore" && <button className="btn-secondary min-h-11" onClick={() => requests.loadMore(25)}>{t("estimateDrafts.more")}</button>}
        <button className="btn-primary min-h-11" disabled={busy || (dirty && operation.current?.action !== "associate") || restricted || (request === "new" && (!prospect.name?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(prospect.email ?? "")))} onClick={() => void submit("associate")}>{t("estimateDrafts.confirmConnect")}</button>
      </section>}
    </div>
  </div>;
}

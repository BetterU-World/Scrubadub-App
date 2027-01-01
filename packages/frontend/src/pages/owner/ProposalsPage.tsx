import { ProposalDeliveryPanel } from "@/components/owner/ProposalDeliveryPanel";
import { ProposalActivationPanel } from "@/components/owner/ProposalActivationPanel";
import { focusProposalField } from "@/components/owner/proposalFieldNavigation";
import { ProposalSalesWork } from "@/components/owner/ProposalSalesWork";
import { ProposalRecurringQuote } from "@/components/owner/ProposalRecurringQuote";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import type { Infer } from "convex/values";
import type { workspaceResult } from "../../../../../convex/lib/proposalWorkspaceModel";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { PageHeader } from "@/components/ui/PageHeader";
import { DialogShell } from "@/components/ui/DialogShell";
import { ProposalEditor } from "@/components/owner/ProposalEditor";
import { ProposalContentView } from "@/components/ProposalContentView";
import { EMPTY_PROPOSAL_FORM, proposalFormFromRecord } from "@/components/owner/proposalEditorModel";
import { canContinueRecovered, workspaceContent, workspaceFingerprint } from "@/components/owner/proposalWorkspaceState";
import { normalizeProposalAddOnLine, validateProposalAddOnLines } from "../../../../../convex/lib/proposalAddOnLineItems";

const workspace = api.proposalWorkspace;
type Auth = { userId: Id<"users">; sessionToken: string };
type Detail = NonNullable<FunctionReturnType<typeof workspace.get>>;
type Access = FunctionReturnType<typeof workspace.access>;
type Result = Infer<typeof workspaceResult>;
type AssociationArgs = Omit<FunctionArgs<typeof workspace.associate>, keyof Auth | "proposalId" | "expectedRevision" | "operationKey">;

export function ProposalsPage() {
  const { user, sessionToken } = useAuth(); const { t } = useTranslation();
  const [, params] = useRoute("/proposals/:id");
  if (!user || !sessionToken) return <PageLoader />;
  if (user.role !== "owner" && !user.canManageSalesAndCommercial) return <p role="status">{t("proposalWorkspace.unavailable")}</p>;
  return <ProposalRoutes auth={{ userId: user._id, sessionToken }} id={params?.id} />;
}
function ProposalRoutes({ auth, id }: { auth: Auth; id?: string }) {
  const access = useQuery(workspace.access, auth);
  const row = useQuery(workspace.get, id && id !== "new" ? { ...auth, proposalId: id as Id<"proposals"> } : "skip");
  const { t } = useTranslation();
  if (!access || (id && id !== "new" && row === undefined)) return <PageLoader />;
  if (!id) return <ProposalList auth={auth} />;
  if (id !== "new" && !row) return <p role="status">{t("proposalWorkspace.unavailable")}</p>;
  return <ProposalWorkspace key={id} auth={auth} initial={row ?? null} access={access} />;
}
function ProposalList({ auth }: { auth: Auth }) {
  const { t, i18n } = useTranslation(); const [view, setView] = useState("draft"); const [search, setSearch] = useState("");
  const { results, status, loadMore } = usePaginatedQuery(workspace.list, { ...auth,
    status: (view === "archived" ? "draft" : view) as "draft" | "sent" | "accepted" | "declined", archived: view === "archived", search }, { initialNumItems: 25 });
  const { restricted } = useWorkspaceRestriction();
  const money = (amount: number) => new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD" }).format(amount / 100);
  return <div className="mx-auto max-w-5xl space-y-4 pb-6">
    <PageHeader title={t("proposalWorkspace.title")} back={{ href: "/requests", label: t("navigation.backToRequests") }}
      action={!restricted && <Link href="/proposals/new" className="btn-primary inline-flex min-h-11 items-center">{t("proposals.create")}</Link>} />
    <div className="grid gap-3 sm:grid-cols-2"><label>{t("proposalWorkspace.view")}<select className="input-field mt-1 w-full" value={view} onChange={e => setView(e.target.value)}>{["draft", "sent", "accepted", "declined", "archived"].map(value => <option key={value} value={value}>{t(`proposalWorkspace.views.${value}`)}</option>)}</select></label>
      <label>{t("proposalWorkspace.search")}<input className="input-field mt-1 w-full" type="search" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} /></label></div>
    {status === "LoadingFirstPage" ? <PageLoader /> : results.length === 0 ? <p>{t("proposalWorkspace.empty")}</p> : <ul className="space-y-3">{results.map(row => <li key={row.proposalId}><Link className="card block min-h-11 space-y-1 break-words hover:border-primary-500" href={`/proposals/${row.proposalId}`}>
      <span className="font-semibold">{row.title || t("proposalWorkspace.untitled")}</span><p>{row.clientName || t("proposalWorkspace.customerUnknown")}</p>
      <p className="text-sm text-gray-600">{t(row.archived ? "proposalWorkspace.views.archived" : `proposalWorkspace.views.${row.status}`)} · {t(row.associated ? "proposalWorkspace.associated" : "proposalWorkspace.private")}</p>
      <p className="text-sm">{row.oneTime !== undefined && `${money(row.oneTime)} · ${t("proposals.addOns.oneTime")} `}{row.monthly !== undefined && `${money(row.monthly)} · ${t("proposals.addOns.monthly")}`}{row.incomplete && ` · ${t("proposalWorkspace.incomplete")}`}</p>
      <time className="text-xs text-gray-500" dateTime={new Date(row.updatedAt).toISOString()}>{new Date(row.updatedAt).toLocaleString(i18n.language)}</time>
    </Link></li>)}</ul>}
    {status === "CanLoadMore" && <button className="btn-secondary min-h-11" onClick={() => loadMore(25)}>{t("estimateDrafts.more")}</button>}
    {status === "LoadingMore" && <p role="status">{t("common.loading")}</p>}
  </div>;
}

export function ProposalWorkspace({ auth, initial, access }: { auth: Auth; initial: Detail | null; access: Access }) {
  const { t, i18n } = useTranslation(); const [, navigate] = useLocation(); const { restricted } = useWorkspaceRestriction();
  const [id, setId] = useState(initial?.proposalId);
  const canonical = useQuery(workspace.get, id ? { ...auth, proposalId: id } : "skip");
  const row = canonical === undefined ? initial : canonical;
  const readiness = useQuery(api.proposalPublishing.review, row ? { ...auth, proposalId: row.proposalId } : "skip");
  const [revision, setRevision] = useState(initial?.revision);
  const [form, setForm] = useState(() => initial ? proposalFormFromRecord(initial.values) : { ...EMPTY_PROPOSAL_FORM, documentLocale: i18n.language.startsWith("es") ? "es" : "en" });
  const [lines, setLines] = useState<any[]>(initial?.values.addOnLineItems ?? []);
  const [saved, setSaved] = useState(() => workspaceFingerprint(form, lines));
  const [lineEdits, setLineEdits] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string>();
  const [outcome, setOutcome] = useState<Result>(); const [previewOpen, setPreviewOpen] = useState(false);
  const [associationOpen, setAssociationOpen] = useState(false);
  const [associationSeed, setAssociationSeed] = useState<Id<"clientRequests">>();
  const [adoptRevision, setAdoptRevision] = useState<number>();
  const [manualConfirmed, setManualConfirmed] = useState(false);
  const [clearRecurringQuote, setClearRecurringQuote] = useState(false);
  const pending = useRef<{ action: "save" | "archive" | "associate"; args: any; fingerprint: string }>();
  const inFlight = useRef(false); const notice = useRef<HTMLDivElement>(null);
  const save = useMutation(workspace.save); const archive = useMutation(workspace.archive); const associate = useMutation(workspace.associate);
  const dirty = workspaceFingerprint(form, lines) !== saved || clearRecurringQuote;
  const readonly = !!row && (!row.independent || row.status !== "draft" || row.archived);
  const blocked = restricted || readonly || busy || !!outcome || !!row?.pending;
  useEffect(() => { if (error || outcome) notice.current?.focus(); }, [error, outcome]);
  useEffect(() => {
    if (!dirty && !pending.current) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", prevent); return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty, error]);
  let content: ReturnType<typeof workspaceContent> | undefined;
  try { content = workspaceContent(form, lines, access.branded); validateProposalAddOnLines(lines); } catch { /* Save reports localized validation. */ }
  const preview = useQuery(workspace.preview, previewOpen && content && (!row || (row.independent && row.status === "draft")) ? { ...auth, values: content, proposalId: row?.proposalId } : "skip");
  function displayError(err: any) {
    const code = typeof err?.data === "string" ? err.data : err?.message;
    return typeof code === "string" && code.startsWith("proposalWorkspace.errors.") ? t(code) : t("proposalWorkspace.errors.failed");
  }
  function loadSaved() {
    if (!row) return;
    setForm(proposalFormFromRecord(row.values)); setLines(row.values.addOnLineItems); setLineEdits([]);
    setRevision(row.revision); setSaved(workspaceFingerprint(proposalFormFromRecord(row.values), row.values.addOnLineItems));
    pending.current = undefined; setOutcome(undefined); setError(undefined);
    if (!initial) navigate(`/proposals/${row.proposalId}`, { replace: true });
  }
  useEffect(() => {
    if (adoptRevision === undefined || !canonical) return;
    if (canonical.revision === adoptRevision) { loadSaved(); setAdoptRevision(undefined); }
    else if (canonical.revision > adoptRevision) { setOutcome({ proposalId: canonical.proposalId, revision: canonical.revision, status: "conflict" }); setAdoptRevision(undefined); }
  }, [adoptRevision, canonical]);
  async function persist(action: "save" | "archive" | "associate", extra?: any) {
    if (inFlight.current || restricted || outcome || lineEdits.length || (pending.current && pending.current.action !== action)) return false;
    if (!pending.current) {
      if (action === "save" && !validateContent()) return false;
      pending.current = { action, fingerprint: workspaceFingerprint(form, lines), args: { ...auth, proposalId: id, expectedRevision: revision,
        operationKey: crypto.randomUUID(), ...(action === "save" ? { values: content, confirmedEstimateRevisionId: manualConfirmed ? row?.appliedEstimateRevisionId : undefined, clearRecurringQuote } : extra) } };
    }
    inFlight.current = true; setBusy(true); setError(undefined);
    try {
      const op = pending.current;
      const result = action === "save" ? await save(op.args) : action === "archive" ? await archive(op.args) : await associate(op.args);
      setId(result.proposalId);
      if (result.status !== "saved") { setOutcome(result); return false; }
      setRevision(result.revision);
      if (action === "save") { setSaved(op.fingerprint); setManualConfirmed(false); setClearRecurringQuote(false); }
      pending.current = undefined; setOutcome(undefined); setAssociationOpen(false);
      if (!id && action === "save") navigate(`/proposals/${result.proposalId}`, { replace: true });
      return true;
    } catch (err: any) { if (typeof err?.data === "string" && err.data.startsWith("proposalWorkspace.errors.")) pending.current = undefined; setError(displayError(err)); return false; }
    finally { setBusy(false); inFlight.current = false; }
  }
  function validateContent() {
    try { workspaceContent(form, lines, access.branded); validateProposalAddOnLines(lines); return true; }
    catch { setError(t("proposalWorkspace.errors.invalidContent")); return false; }
  }
  function openPreview() {
    if (lineEdits.length) { setError(t("proposalWorkspace.extraHelp")); return; }
    if (validateContent()) setPreviewOpen(true);
  }
  const stage = (next: any[]) => { validateProposalAddOnLines(next); setLines(next); };
  const previewContent = row && (!row.independent || row.status !== "draft") ? row.preview : preview;
  if (id && canonical === null) return <p role="status">{t("proposalWorkspace.unavailable")}</p>;
  return <div className="mx-auto min-w-0 max-w-5xl space-y-4 [&_button]:min-h-11 [&_select]:min-h-11 [&_input:not([type=checkbox])]:min-h-11 [&_summary]:min-h-11 pb-[calc(1rem+env(safe-area-inset-bottom))]">
    <PageHeader title={form.title || t(id ? "proposals.editProposal" : "proposals.create")} back={{ href: "/proposals", label: t("proposalWorkspace.title") }} />
    <div className="flex flex-wrap items-center gap-2">{!readonly && <button className="btn-primary min-h-11" disabled={busy || restricted || !!outcome || !!lineEdits.length || (!!id && !dirty && !pending.current)} onClick={() => void persist("save")}>{t("proposals.save")}</button>}<span className="badge">{t(row?.archived ? "proposalWorkspace.views.archived" : row && row.status !== "draft" ? `proposalWorkspace.views.${row.status}` : "proposalWorkspace.private")}</span>
      {!row?.archived && <button className="btn-secondary min-h-11" onClick={openPreview}>{t("proposalWorkspace.preview")}</button>}
      {row?.independent && row.status === "draft" && !restricted && <button className="btn-secondary min-h-11" disabled={busy || dirty || !!pending.current || !!outcome || !!lineEdits.length} onClick={() => void persist("archive", { archived: !row.archived })}>{t(row.archived ? "proposalWorkspace.restore" : "proposalWorkspace.archive")}</button>}
    </div>
    {(error || outcome) && <div ref={notice} tabIndex={-1} role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
      <p>{error || t(`proposalWorkspace.${outcome?.status}`)}</p><p>{t("proposalWorkspace.retained")}</p>
      <div className="flex flex-wrap gap-2">
        {error && pending.current && <button className="btn-secondary min-h-11" disabled={busy} onClick={() => void persist(pending.current!.action)}>{t("estimateDrafts.retry")}</button>}
        {row && <button className="btn-secondary min-h-11" disabled={busy || (!!pending.current && !outcome)} onClick={loadSaved}>{t("proposalWorkspace.loadSaved")}</button>}
        {canContinueRecovered(outcome, canonical) && <button className="btn-secondary min-h-11" onClick={() => {
          setRevision(outcome!.revision); setSaved(workspaceFingerprint(proposalFormFromRecord(canonical!.values), canonical!.values.addOnLineItems));
          pending.current = undefined; setOutcome(undefined); setError(undefined);
        }}>{t("proposalWorkspace.keepEntries")}</button>}
        {outcome?.occupiedProposalId && <Link className="btn-secondary min-h-11" href={`/proposals/${outcome.occupiedProposalId}`}>{t("proposals.open")}</Link>}
      </div>
    </div>}
    {row && <ProposalDeliveryPanel restricted={restricted} auth={auth} proposalId={row.proposalId} dirty={dirty || !!lineEdits.length || !!pending.current || !!outcome} knownRevision={Math.max(revision ?? row.revision, row.revision)} onChanged={setAdoptRevision} onResolve={row.independent && row.status === "draft" ? focusProposalField : undefined} activationAvailable={row.status === "accepted"} />}
    {row?.status === "accepted" && !row.archived && <ProposalActivationPanel auth={auth} proposalId={row.proposalId} restricted={restricted} />}
    {row?.independent && row.status === "draft" && !restricted && access.salesWorkEnabled && <ProposalSalesWork auth={auth} proposalId={row.proposalId} revision={revision ?? row.revision} requestId={row.association.clientRequestId} scope={row.values.scopeOfWork} dirty={dirty || !!lineEdits.length || !!pending.current || !!outcome || !!row.pending} onChanged={setAdoptRevision} onAssociate={requestId => { setAssociationSeed(requestId); setAssociationOpen(true); }} />}
    {row && !row.independent ? <><p>{t("proposalWorkspace.existingHelp")}</p>{row.association.clientRequestId && <Link className="btn-primary inline-flex min-h-11 items-center" href={`/requests/${row.association.clientRequestId}#request-proposal`}>{t("proposals.open")}</Link>}<ProposalContentView content={row.preview} /></> : <>
      <p className="text-sm text-gray-600">{t(!row || row.status === "draft" ? "proposalDelivery.authoringHelp" : "proposalDelivery.issuedHelp")}</p>
      {row?.appliedEstimateRevisionId && row.status === "draft" && !row.archived && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" disabled={blocked} checked={manualConfirmed} onChange={e => setManualConfirmed(e.target.checked)} />{t("proposalDelivery.manualConfirm")}</label>}
      {row?.recurringQuote && <><ProposalRecurringQuote quote={row.recurringQuote} />
        {row.recurringQuote.basis === "per_service" && <button type="button" className="btn-secondary min-h-11 whitespace-normal" disabled={blocked} onClick={() => {
          const quote = row.recurringQuote!;
          setLines(quote.selections.map(x => x.line));
          setForm(current => ({ ...current, billingIntention: JSON.stringify({ version: 1, basis: "per_service", baseCents: quote.quote.baseCents,
            extras: quote.selections.filter(x => x.chargeBasis !== "one_time" || x.firstService).map(x => ({ lineId: x.line.lineItemId, period: x.firstService ? "initial" : x.chargeBasis })) }) }));
        }}>{t("recurringBilling.useQuote")}</button>}<label className="flex min-h-11 items-center gap-2"><input type="checkbox" disabled={blocked} checked={clearRecurringQuote} onChange={e => setClearRecurringQuote(e.target.checked)} />{t("proposalDelivery.clearQuote")}</label></>}
      <fieldset disabled={blocked} className="min-w-0">
        <ProposalEditor privateWorkspace customerLabel={row?.customerLabel || undefined} customerMissing={readiness?.linkMissing?.includes("customer") ?? true}
          serviceAddressSummary={row?.preview.proposal.propertyAddress ?? undefined} locationMissing={(readiness?.linkMissing?.includes("location") ?? !row?.preview.proposal.propertyAddress?.trim()) && !form.propertyAddress.trim()}
          proposal={{ ...row?.values, addOnLineItems: lines, updatedAt: revision, appliedEstimateRevisionId: row?.appliedEstimateRevisionId, brandedAuthoringEnabled: access.branded }}
          form={form} dirty={dirty || !id || clearRecurringQuote} saving={busy} revision={false} onChange={(field, value) => setForm(previous => ({ ...previous, [field]: value }))}
          onSave={() => void persist("save")} onCancel={openPreview} onFeedback={(_message, type) => { if (type === "error") setError(t("proposalWorkspace.errors.invalidContent")); }}
          onLineEditingChange={(lineId, editing) => setLineEdits(previous => editing ? [...new Set([...previous, lineId])] : previous.filter(item => item !== lineId))}
          onAddCatalog={async (_catalogId, item) => { if (!item) return false;
            stage([...lines, normalizeProposalAddOnLine({ lineItemId: crypto.randomUUID(), sourceType: "catalog", sourceCompanyAddOnId: item._id, name: item.name,
              pricingMethod: item.pricingMethod, unitPriceCents: item.priceCents, unitLabel: item.unitLabel, quantity: item.pricingMethod === "per_unit" ? 1 : undefined, billingCadence: "one_time" })]); }}
          onAddCustom={async (name, unitPriceCents) => { stage([...lines, normalizeProposalAddOnLine({ lineItemId: crypto.randomUUID(), sourceType: "custom", name, unitPriceCents, pricingMethod: "flat", billingCadence: "one_time" })]); }}
          onUpdateLine={async (lineId, changes) => { stage(lines.map(line => line.lineItemId === lineId ? normalizeProposalAddOnLine({ ...line, unitLabel: undefined, quantity: undefined, finalizedPriceCents: undefined, ...changes }) : line)); }}
          onRemoveLine={async lineId => { stage(lines.filter(line => line.lineItemId !== lineId)); setLineEdits(previous => previous.filter(item => item !== lineId)); }}
          associationContent={<div className="mb-4 space-y-2"><p className="text-sm">{row?.customerLabel || t("proposalWorkspace.customerUnknown")}{row?.propertyLabel ? ` · ${row.propertyLabel}` : ""}</p><button data-proposal-field="customer" className="btn-secondary min-h-11 scroll-mt-28" type="button" disabled={!id || !!pending.current} onClick={() => setAssociationOpen(true)}>{t(row?.association.clientRelationshipId ? "proposalWorkspace.associate" : "proposalActivation.selectCustomer")}</button>{!id && <p className="text-sm text-gray-600">{t("proposalWorkspace.saveBeforeAssociate")}</p>}</div>} />
      </fieldset>
      {lineEdits.length > 0 && <p role="status">{t("proposalWorkspace.extraHelp")}</p>}
      {row && <AssociationDialog auth={auth} open={associationOpen} onClose={() => { setAssociationOpen(false); setAssociationSeed(undefined); if (outcome?.status === "occupied") { pending.current = undefined; setOutcome(undefined); setError(undefined); } }} current={associationSeed ? { ...row.association, clientRequestId: associationSeed } : row.association} canManageClients={access.canManageClients} serviceType={form.serviceType}
        busy={busy} error={error} onSubmit={async values => { if (await persist("associate", values)) { setAssociationSeed(undefined); return true; } return false; }} />}
    </>}
    <DialogShell open={previewOpen} onOpenChange={setPreviewOpen} title={t("proposalWorkspace.preview")} className="max-w-4xl" description={t("proposalWorkspace.previewHelp")}>
      {previewContent ? <ProposalContentView issueNumber={row?.issueNumber} draft={!row || row.status === "draft"} content={{ ...previewContent, recurringQuote: row?.recurringQuote, proposal: { ...previewContent.proposal, title: previewContent.proposal.title || t("proposalWorkspace.untitled") } }} /> : <PageLoader />}
    </DialogShell>
  </div>;
}

function AssociationDialog({ auth, open, onClose, current, canManageClients, busy, error, serviceType, onSubmit }: {
  auth: Auth; open: boolean; onClose: () => void; current: Detail["association"]; canManageClients: boolean; busy: boolean; error?: string; serviceType: string; onSubmit: (args: AssociationArgs) => Promise<boolean>;
}) {
  const { t } = useTranslation(); const [selection, setSelection] = useState(current);
  const [customerMode, setCustomerMode] = useState("existing"); const [propertyMode, setPropertyMode] = useState("existing");
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [address, setAddress] = useState(""); const [propertyName, setPropertyName] = useState("");
  const [type, setType] = useState<"residential" | "commercial" | "vacation_rental" | "office">(serviceType === "commercial" ? "commercial" : serviceType === "str" ? "vacation_rental" : "residential");
  const [acknowledge, setAcknowledge] = useState(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setSelection(current); setCustomerMode("existing"); setPropertyMode("existing");
      setName(""); setEmail(""); setAddress(""); setPropertyName(""); setAcknowledge(false);
      setType(serviceType === "commercial" ? "commercial" : serviceType === "str" ? "vacation_rental" : "residential");
    }
    wasOpen.current = open;
  }, [open, current, serviceType]);
  const customers = usePaginatedQuery(workspace.options, open ? { ...auth, kind: "customers" } : "skip", { initialNumItems: 25 });
  const properties = usePaginatedQuery(workspace.options, open ? { ...auth, kind: "properties" } : "skip", { initialNumItems: 25 });
  const requests = usePaginatedQuery(workspace.options, open ? { ...auth, kind: "requests" } : "skip", { initialNumItems: 25 });
  const picker = (key: keyof typeof selection, label: string, page: { results: { id: string; label: string; relationshipId?: Id<"clientRelationships">; propertyId?: Id<"properties"> }[]; status: string; loadMore: (count: number) => void }) => <label className="block space-y-1">{label}<select className="input-field w-full" value={selection[key] ?? ""} onChange={event => {
    const id = event.target.value; const option = page.results.find(item => item.id === id);
    setSelection(previous => ({ ...previous, [key]: id || undefined,
      ...(key === "clientRequestId" && option ? { clientRelationshipId: option.relationshipId ?? previous.clientRelationshipId, propertyId: option.propertyId ?? previous.propertyId } : {}) }));
  }}><option value="">{t("proposalWorkspace.none")}</option>{selection[key] && !page.results.some(item => item.id === selection[key]) && <option value={selection[key]}>{t("proposalWorkspace.currentSelection")}</option>}{page.results.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select>{page.status === "CanLoadMore" && <button type="button" className="btn-secondary min-h-11" onClick={() => page.loadMore(25)}>{t("estimateDrafts.more")}</button>}</label>;
  return <DialogShell open={open} onOpenChange={value => { if (!value) onClose(); }} title={t("proposalWorkspace.associate")} description={t("proposalWorkspace.associationHelp")} pending={busy} bodyClassName="[&_select]:min-h-11 [&_input:not([type=checkbox])]:min-h-11"
    footer={<button className="btn-primary min-h-11" disabled={busy || (customerMode === "new" && !name.trim()) || (propertyMode === "new" && (!propertyName.trim() || !address.trim()))} onClick={async () => {
      await onSubmit({ association: { ...selection, ...(customerMode === "new" ? { clientRelationshipId: undefined } : {}), ...(propertyMode === "new" ? { propertyId: undefined } : {}) }, acknowledgeDifferences: acknowledge,
        ...(customerMode === "new" ? { newCustomer: { displayName: name, email: email || undefined, clientType: type === "commercial" || type === "office" ? "commercial" : type === "vacation_rental" ? "str" : "residential", status: "active" } } : {}),
        ...(propertyMode === "new" ? { newProperty: { name: propertyName, address, type } } : {}) });
    }}>{t("proposalWorkspace.confirmAssociation")}</button>}>
    <div className="space-y-4">{error && <p role="alert" className="text-red-700">{error}</p>}<p className="text-sm">{t("proposalWorkspace.authoringPreserved")}</p>
      {canManageClients && <label className="block">{t("proposalWorkspace.customer")}<select className="input-field w-full" value={customerMode} onChange={e => setCustomerMode(e.target.value)}><option value="existing">{t("proposalWorkspace.selectExisting")}</option><option value="new">{t("proposalWorkspace.createCustomer")}</option></select></label>}
      {customerMode === "existing" ? picker("clientRelationshipId", t("proposalWorkspace.customer"), customers) : <><label className="block">{t("common.name")}<input className="input-field w-full" maxLength={200} value={name} onChange={e => setName(e.target.value)} /></label><label className="block">{t("common.email")}<input className="input-field w-full" type="email" value={email} maxLength={200} onChange={e => setEmail(e.target.value)} /></label></>}
      {canManageClients && <label className="block">{t("common.address")}<select className="input-field w-full" value={propertyMode} onChange={e => setPropertyMode(e.target.value)}><option value="existing">{t("proposalWorkspace.selectExisting")}</option><option value="new">{t("proposalWorkspace.createProperty")}</option></select></label>}
      {propertyMode === "existing" ? picker("propertyId", t("common.address"), properties) : <><label className="block">{t("common.name")}<input className="input-field w-full" maxLength={200} value={propertyName} onChange={e => setPropertyName(e.target.value)} /></label><label className="block">{t("common.address")}<input className="input-field w-full" maxLength={500} value={address} onChange={e => setAddress(e.target.value)} /></label></>}
      {(customerMode === "new" || propertyMode === "new") && <label className="block">{t("proposalWorkspace.serviceType")}<select className="input-field w-full" value={type} onChange={e => setType(e.target.value as typeof type)}>{["residential", "commercial", "vacation_rental", "office"].map(value => <option key={value} value={value}>{t(`proposalWorkspace.types.${value}`)}</option>)}</select></label>}
      {picker("clientRequestId", t("proposalWorkspace.request"), requests)}
      <label className="flex min-h-11 items-start gap-2"><input className="mt-1" type="checkbox" checked={acknowledge} onChange={e => setAcknowledge(e.target.checked)} /><span>{t("proposalWorkspace.reviewDifferences")}</span></label>
    </div>
  </DialogShell>;
}

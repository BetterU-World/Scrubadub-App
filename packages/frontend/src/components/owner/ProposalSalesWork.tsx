import { ProposalRecurringQuote } from "./ProposalRecurringQuote";
import { useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { TransferView, TransferResolution } from "../../../../../convex/lib/estimateProposalTransfer";
import { DialogShell } from "../ui/DialogShell";

export function ProposalSalesWork({ auth, proposalId, revision, requestId, scope, dirty, onChanged, onAssociate }: {
  auth: { userId: Id<"users">; sessionToken: string }; proposalId: Id<"proposals">; revision: number; requestId?: Id<"clientRequests">; scope?: string;
  dirty: boolean; onChanged: (revision: number) => void; onAssociate: (requestId: Id<"clientRequests">) => void;
}) {
  const { t, i18n } = useTranslation(); const [open, setOpen] = useState(false), [kind, setKind] = useState<"estimate" | "walkthrough">("estimate"), [selected, setSelected] = useState("");
  const sources = usePaginatedQuery(api.proposalWorkspace.salesSources, open ? { ...auth, kind } : "skip", { initialNumItems: 25 });
  const preview = useMutation(api.mutations.smartEstimates.previewTransfer), apply = useMutation(api.mutations.smartEstimates.previewApply), importScope = useMutation(api.proposalWorkspace.importScope), retain = useMutation(api.proposalWorkspace.retainRecurringQuote);
  const [plan, setPlan] = useState<{ view: TransferView; args: any }>(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [mode, setMode] = useState<"append" | "replace" | "keep">("keep"), [confirmed, setConfirmed] = useState(false);
  const op = useRef<{ action: "scope" | "recurring"; args: any }>();
  const latest = useQuery(api.proposalWorkspace.get, error ? { ...auth, proposalId } : "skip");
  const source = sources.results.find(item => item.id === selected);
  const money = (n?: number) => n === undefined ? "—" : new Intl.NumberFormat(i18n.language, { style: "currency", currency: "USD" }).format(n / 100);
  async function review(choices: TransferResolution[] = []) {
    if (!source?.approvalId || dirty || busy) return;
    setBusy(true); setError("");
    try {
      const args = { ...auth, estimateId: source.id as Id<"smartEstimates">, proposalId, revisionId: source.approvalId, expectedProposalRevision: revision, resolutions: choices };
      const view = await preview(args); setPlan({ view, args }); setConfirmed(false);
    } catch { setError(t("proposalDelivery.importFailed")); } finally { setBusy(false); }
  }
  async function commit() {
    if (busy || dirty || !confirmed || !source) return;
    setBusy(true); setError("");
    try {
      let resultRevision: number;
      if (kind === "estimate" && !source.recurring) {
        if (!plan || plan.view.conflicts) return;
        resultRevision = await apply({ ...plan.args, expectedPreview: plan.view.digest });
      } else {
        op.current ??= { action: kind === "walkthrough" ? "scope" : "recurring", args: { ...auth, proposalId, expectedRevision: revision, operationKey: crypto.randomUUID(),
          ...(kind === "walkthrough" ? { walkthroughId: source.id, sourceRevision: source.revision, mode } : { revisionId: source.approvalId }) } };
        const result = op.current.action === "scope" ? await importScope(op.current.args) : await retain(op.current.args);
        if (result.status !== "saved" && result.status !== "recovered") throw Error();
        resultRevision = result.revision; op.current = undefined;
      }
      onChanged(resultRevision); setOpen(false); setPlan(undefined);
    } catch { setError(t("proposalDelivery.importFailed")); } finally { setBusy(false); }
  }
  const changeSource = (id: string) => { setSelected(id); setPlan(undefined); setConfirmed(false); setError(""); };
  return <section className="card space-y-3"><button className="btn-secondary min-h-11" disabled={dirty} onClick={() => setOpen(true)}>{t("proposalDelivery.bringWork")}</button>
    {dirty && <p>{t("proposalDelivery.saveFirst")}</p>}
    <DialogShell open={open} onOpenChange={value => { if (!busy) setOpen(value); }} pending={busy} title={t("proposalDelivery.bringWork")} className="max-w-3xl" bodyClassName="[&_button]:min-h-11 [&_select]:min-h-11">
      <div className="space-y-4"><p>{t("proposalDelivery.importHelp")}</p>
        <label className="block">{t("proposalDelivery.source")}<select className="input-field w-full" disabled={!!op.current} value={kind} onChange={e => { setKind(e.target.value as typeof kind); changeSource(""); }}><option value="estimate">{t("proposalDelivery.estimate")}</option><option value="walkthrough">{t("proposalDelivery.walkthrough")}</option></select></label>
        <select aria-label={t("proposalDelivery.source")} className="input-field w-full" disabled={!!op.current} value={selected} onChange={e => changeSource(e.target.value)}><option value="">{t("common.select")}</option>{sources.results.map(item => <option key={item.id} value={item.id}>{item.title || t("proposalWorkspace.untitled")}</option>)}</select>
        {sources.status === "CanLoadMore" && <button className="btn-secondary" onClick={() => sources.loadMore(25)}>{t("estimateDrafts.more")}</button>}
        {source && <>
          <Link className="block underline" href={kind === "estimate" ? `/estimates/saved/${source.id}` : `/walkthroughs/${source.id}`}>{t("proposalDelivery.openSource")}</Link>
          {source.requestId && source.requestId !== requestId && <button className="btn-secondary" onClick={() => { setOpen(false); onAssociate(source.requestId!); }}>{t("proposalDelivery.reviewAssociation")}</button>}
          {kind === "estimate" && !source.requestId && <p>{t("proposalDelivery.sourceAssociation")}</p>}
          {kind === "estimate" && !source.approvalId && <p>{t("proposalDelivery.approvalRequired")}</p>}
          {kind === "estimate" && source.approvalId && !source.recurring && <button className="btn-secondary" disabled={busy || dirty || source.requestId !== requestId} onClick={() => void review()}>{t("proposalDelivery.reviewPrices")}</button>}
          {kind === "estimate" && source.recurring && source.quote && <ProposalRecurringQuote quote={source.quote} />}
          {kind === "estimate" && source.recurring && <p>{t("proposalDelivery.missing.recurring")}</p>}
          {plan && <div className="space-y-3 border-t pt-3"><p>{t("proposalDelivery.baseChanges")}: {money(plan.view.beforeBase.oneTimePriceCents)} → {money(plan.view.afterBase.oneTimePriceCents)} · {t("proposals.addOns.oneTime")}</p>
            <p>{t("proposalDelivery.baseChanges")}: {money(plan.view.beforeBase.monthlyPriceCents)} → {money(plan.view.afterBase.monthlyPriceCents)} · {t("proposals.addOns.monthly")}</p>
            {plan.view.changes.map(change => <div key={change.selectionId} className="rounded-lg border p-3"><p>{change.before?.name || change.after?.name} · {t(change.action === "conflict" ? "proposalDelivery.conflict" : "proposalDelivery.priceChange")}</p>
              {change.before && <p>{t("proposalDelivery.before")}: {money(change.before.unitPriceCents)} · {change.before.quantity ?? 1} · {t(`workspace.basis.${change.before.billingCadence}`)}</p>}
              {change.after && <p>{t("proposalDelivery.after")}: {money(change.after.unitPriceCents)} · {change.after.quantity ?? 1} · {t(`workspace.basis.${change.after.billingCadence}`)}</p>}
              {change.action === "conflict" && <div className="flex flex-wrap gap-2">{(change.after ? change.reason === "request_match" ? ["adopt"] : ["restore"] : ["remove", "keep_manual"]).map(action => <button className="btn-secondary" key={action} disabled={busy} onClick={() => void review([...plan.args.resolutions.filter((item: any) => item.selectionId !== change.selectionId), { selectionId: change.selectionId, action, ...(action === "adopt" ? { proposalLineId: change.proposalLineId } : {}) }])}>{t(`proposalDelivery.resolutions.${action}`)}</button>)}</div>}
            </div>)}
          </div>}
          {kind === "walkthrough" && <><div className="rounded-lg border p-3 whitespace-pre-wrap"><p className="font-medium">{t("proposalDelivery.before")}</p>{scope || "—"}</div>
            <div className="rounded-lg border p-3 whitespace-pre-wrap"><p className="font-medium">{t("proposalDelivery.selectedScope")}</p>{source.scope || t("proposalDelivery.scopeUnavailable")}</div>
            <label className="block">{t("proposalDelivery.scopeChoice")}<select className="input-field w-full" disabled={!!op.current} value={mode} onChange={e => { setMode(e.target.value as typeof mode); setConfirmed(false); }}>{["keep", "append", "replace"].map(choice => <option key={choice} value={choice}>{t(`proposalDelivery.scopeModes.${choice}`)}</option>)}</select></label></>}
          <label className="flex min-h-11 gap-2 items-center"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{t("proposalDelivery.confirmImport")}</label>
          <button className="btn-primary" disabled={busy || !confirmed || dirty || (kind === "estimate" ? !source.approvalId || !source.requestId || source.requestId !== requestId || (!source.recurring && (!plan || !!plan.view.conflicts)) : !source.scope)} onClick={() => void commit()}>{t(source.recurring ? "proposalDelivery.keepQuote" : "proposalDelivery.apply")}</button>
        </>}
        {error && <div role="alert"><p>{error}</p>{latest && <button className="btn-secondary" onClick={() => { op.current = undefined; setPlan(undefined); setConfirmed(false); setOpen(false); onChanged(latest.revision); }}>{t("proposalDelivery.reviewResult")}</button>}</div>}
      </div>
    </DialogShell>
  </section>;
}

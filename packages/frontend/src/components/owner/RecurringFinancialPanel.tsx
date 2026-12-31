import { useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FunctionArgs } from "convex/server";
export function RecurringFinancialPanel({ auth, contextId }: { auth: { userId: Id<"users">; sessionToken: string }; contextId: Id<"recurringServiceContexts"> }) {
  const { user } = useAuth(), { t } = useTranslation();
  const allowed = user?.role === "owner" || user?.canManageInvoices;
  const data = useQuery(api.recurringFinancialOperations.workspace, allowed ? { ...auth, contextId } : "skip");
  const perform = useMutation(api.recurringFinancialOperations.perform);
  const [action, setAction] = useState<FunctionArgs<typeof api.recurringFinancialOperations.perform>["action"]>("draft_service");
  const [job, setJob] = useState(""), [invoice, setInvoice] = useState(""), [month, setMonth] = useState(""), [proposal, setProposal] = useState(""), [date, setDate] = useState("");
  const [note, setNote] = useState(""), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const pending = useRef<FunctionArgs<typeof api.recurringFinancialOperations.perform>>();
  const recovered = useQuery(api.recurringFinancialOperations.operationStatus, allowed && pending.current ? { ...auth, contextId, operationKey: pending.current.operationKey } : "skip");
  if (!allowed) return null;
  if (!data) return <p role="status">{t("common.loading")}</p>;
  const canSchedule = user?.role === "owner" || user?.canManageSchedule;
  const canReview = user?.role === "owner" || user?.canApproveForms;
  const choices = ["draft_service", "draft_month", "void_rebill", "hold", ...(canSchedule ? ["reconcile_lifecycle", "rebind_job", "amend", ...(canReview ? ["restore_claims", "retry_approval"] : [])] : [])];
  async function submit() {
    if (busy || !confirmed || !note.trim()) return;
    pending.current ??= { ...auth, contextId, action, expectedDigest: data!.digest, operationKey: crypto.randomUUID(), confirmed: true, note,
      jobId: job ? job as Id<"jobs"> : undefined, invoiceId: invoice ? invoice as Id<"invoices"> : undefined, monthStart: month ? `${month}-01` : undefined,
      proposalId: proposal ? proposal as Id<"proposals"> : undefined, effectiveDate: date || undefined };
    setBusy(true); setMessage("");
    try { const result = await perform(pending.current); pending.current = undefined; setConfirmed(false); setMessage(t(result.status === "hold" ? "recurringOperations.holdNext" : "recurringOperations.completed")); }
    catch { setMessage(t("recurringOperations.uncertain")); }
    finally { setBusy(false); }
  }
  return <section className="min-w-0 space-y-3 rounded-xl border border-gray-300 p-4">
    <h3 className="font-semibold">{t("recurringOperations.title")}</h3><p role="status">{t(data.state === "review_required" ? "recurringOperations.holdNext" : "recurringOperations.ready")}</p>
    {data.reason && <p className="break-words text-sm">{data.reason}</p>}
    {data.lifecycle.length > 0 && <div><p>{t("recurringOperations.recordedLifecycle")}</p><ul>{data.lifecycle.map((f, i) => <li key={i}>{f.date} · {t(`recurringOperations.lifecycleStates.${f.state}`)}</li>)}</ul></div>}
    <ul className="space-y-2">{data.obligations.map(o => <li className="break-words" key={o.id}>{o.name} · {(o.cents / 100).toFixed(2)} USD · {t(`recurringOperations.claimStates.${o.state}`)}
      {o.invoiceId && <Link className="ml-2 underline" href={`/invoices/${o.invoiceId}`}>{t("recurringOperations.openInvoice")}</Link>}</li>)}</ul>
    {data.limited && <p>{t("recurringOperations.limited")}</p>}
    <fieldset disabled={busy || !!pending.current} className="min-w-0 space-y-3">
      <label className="block">{t("recurringOperations.action")}<select className="input-field min-h-11 w-full" value={action} onChange={e => { setAction(e.target.value as typeof action); setConfirmed(false); }}>{choices.map(key => <option key={key} value={key}>{t(`recurringOperations.actions.${key}`)}</option>)}</select></label>
      {["draft_service", "retry_approval", "restore_claims", "rebind_job"].includes(action) && <label className="block">{t("recurringOperations.job")}<select className="input-field min-h-11 w-full" value={job} onChange={e => { setJob(e.target.value); setConfirmed(false); }}><option value="">{t("common.select")}</option>{data.jobs.map(j => <option key={j.id} value={j.id}>{j.date} · {t(`status.${j.state}`)}</option>)}</select></label>}
      {action === "draft_month" && <label className="block">{t("recurringOperations.month")}<input className="input-field min-h-11 w-full" type="month" value={month} onChange={e => { setMonth(e.target.value); setConfirmed(false); }} /></label>}
      {action === "void_rebill" && <label className="block">{t("recurringOperations.invoice")}<select className="input-field min-h-11 w-full" value={invoice} onChange={e => { setInvoice(e.target.value); setConfirmed(false); }}><option value="">{t("common.select")}</option>{data.invoices.map(i => <option key={i.id} value={i.id}>{i.number} · {(i.cents / 100).toFixed(2)} USD · {t(`invoices.statuses.${i.state}`)}</option>)}</select></label>}
      {action === "amend" && <><label className="block">{t("recurringOperations.acceptedProposal")}<select className="input-field w-full" value={proposal} onChange={e => { setProposal(e.target.value); setConfirmed(false); }}><option value="">{t("common.select")}</option>{data.amendments.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label><label className="block">{t("recurringOperations.effective")}<input className="input-field w-full" type="date" value={date} onChange={e => { setDate(e.target.value); setConfirmed(false); }} /></label></>}
      <label className="block">{t("recurringOperations.note")}<textarea className="input-field w-full" maxLength={1000} value={note} onChange={e => { setNote(e.target.value); setConfirmed(false); }} /></label>
      <label className="flex min-h-11 items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{t("recurringOperations.confirm")}</label>
    </fieldset>
    <button type="button" className="btn-primary min-h-11 whitespace-normal" disabled={busy || !confirmed || !note.trim()} onClick={() => void submit()}>{t(pending.current ? "estimateDrafts.retry" : "recurringOperations.apply")}</button>
    {pending.current && recovered !== undefined && <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={() => { pending.current = undefined; setConfirmed(false); setMessage(t(recovered ? "recurringOperations.completed" : "recurringOperations.reviewAgain")); }}>{t("recurringOperations.reviewAgain")}</button>}
    {message && <p role="status">{message}</p>}
    <ul>{data.history.map((h, i) => <li key={i} className="break-words text-sm">{t(`recurringOperations.actions.${h.action}`)} · {h.note}</li>)}</ul>
  </section>;
}

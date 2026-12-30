import { useId, useRef, useState } from "react";
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { DialogShell } from "../ui/DialogShell";
import { ProposalContentView } from "../ProposalContentView";

export function ProposalDeliveryPanel({ auth, proposalId, dirty, onChanged, restricted = false, knownRevision, onResolve, activationAvailable = false }: {
  auth: { userId: Id<"users">; sessionToken: string }; proposalId: Id<"proposals">; dirty: boolean; restricted?: boolean; knownRevision?: number; onChanged: (revision: number) => void;
  onResolve?: (code: string) => boolean;
  activationAvailable?: boolean;
}) {
  const { t } = useTranslation(); const review = useQuery(api.proposalPublishing.review, { ...auth, proposalId });
  const publish = useAction(api.proposalDeliveryActions.publishProposal), email = useAction(api.proposalDeliveryActions.sendProposal);
  const revoke = useMutation(api.proposalPublishing.revokeLink), withdraw = useMutation(api.mutations.proposals.returnProposalToDraft);
  const associate = useMutation(api.proposalWorkspace.associateOperationalRequest);
  const [open, setOpen] = useState(false), [method, setMethod] = useState<"link" | "email" | "portal">("link");
  const [confirmedReview, setConfirmedReview] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [url, setUrl] = useState(""), [done, setDone] = useState(false), [renew, setRenew] = useState(false), [request, setRequest] = useState("");
  const pending = useRef<{ method: string; args: any }>();
  const inFlight = useRef(false); const explanationId = useId();
  const resolution = useRef<string>();
  const requests = usePaginatedQuery(api.proposalWorkspace.options, review?.operationalRequestRequired && !activationAvailable ? { ...auth, kind: "requests" } : "skip", { initialNumItems: 25 });
  if (!review) return null;
  const waiting = !pending.current && knownRevision !== undefined && review.revision < knownRevision;
  const reviewKey = JSON.stringify([review.revision, review.digest, method]);
  const confirmed = confirmedReview === reviewKey && !dirty && !waiting;
  const missing = method === "link" ? review.linkMissing : method === "email" ? review.emailMissing : review.portalMissing;
  const canRetryEmail = method === "email" && review.canRetryEmail;
  const missingMessages = [...new Set(missing)].map(code => {
    const key = `proposalDelivery.missing.${code}`, message = t(key);
    return message === key ? t("proposalDelivery.resolveDetails") : message;
  });
  const blockers = [
    ...(busy ? [t("proposalDelivery.issuing")] : []),
    ...(dirty ? [t("proposalDelivery.saveBeforeIssuing")] : []),
    ...(restricted ? [t("proposalDelivery.workspaceRestricted")] : []),
    ...(waiting ? [t("proposalDelivery.updatingReview")] : []),
    ...(!pending.current ? [
      ...(review.pending && !canRetryEmail ? [t("proposalDelivery.pending")] : []), ...missingMessages,
      ...(!confirmed ? [t("proposalDelivery.confirmBeforeIssuing")] : []),
    ] : []),
  ];
  const issueDisabled = busy || dirty || restricted || (!pending.current && (waiting || !confirmed || !!missing.length || (review.pending && !canRetryEmail)));
  const resolveCode = (message: string) => onResolve && !pending.current ? missing.find(code => ["customer", "location", "email"].includes(code) && t(`proposalDelivery.missing.${code}`) === message) : undefined;
  function resolve(code: string) { resolution.current = code; setConfirmedReview(null); setOpen(false); }
  const explain = (e: any) => typeof e?.data === "string" && e.data.startsWith("proposalDelivery.") ? t(e.data) : t("proposalDelivery.failed");
  async function deliver() {
    if (inFlight.current || issueDisabled) return;
    pending.current ??= { method, args: method === "email" ? { ...auth, proposalId, expectedProposalRevision: review!.revision, expectedRecipientEmail: review!.recipient ?? undefined, expectedReviewDigest: review!.digest }
      : { ...auth, proposalId, expectedRevision: review!.revision, reviewDigest: review!.digest, operationKey: crypto.randomUUID(), reviewed: true, method, renew } };
    inFlight.current = true; setBusy(true); setError("");
    try {
      const op = pending.current;
      if (op.method === "email") await email(op.args);
      else { const result = await publish(op.args); setUrl(result.url ?? ""); onChanged(result.revision); }
      pending.current = undefined; setDone(true); setConfirmedReview(null);
    } catch (e: any) { if (typeof e?.data === "string" && e.data.startsWith("proposalDelivery.")) pending.current = undefined; setError(explain(e)); } finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="card min-w-0 space-y-3">
    <h2 className="font-semibold">{t("proposalDelivery.title")}</h2>
    {dirty && <p>{t("proposalDelivery.saveFirst")}</p>}
    <button className="btn-primary min-h-11" disabled={dirty || busy} onClick={() => { setOpen(true); setConfirmedReview(null); setDone(false); }}>{t("proposalDelivery.review")}</button>
    {review.status === "sent" && <button className="btn-secondary min-h-11 ml-2" disabled={busy || dirty || review.pending || restricted} onClick={async () => {
      setBusy(true); try { const revision = await withdraw({ ...auth, proposalId, expectedProposalRevision: review.revision }); onChanged(revision); setUrl(""); } catch (e) { setError(explain(e)); } finally { setBusy(false); }
    }}>{t("proposals.addOns.returnToDraft")}</button>}
    {review.operationalRequestRequired && !activationAvailable && <div className="space-y-2 border-t pt-3"><p>{t("proposalDelivery.operationalHelp")}</p>
      <label className="block">{t("proposalWorkspace.request")}<select className="input-field w-full min-h-11" value={request} onChange={e => setRequest(e.target.value)}><option value="">{t("common.select")}</option>{requests.results.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {requests.status === "CanLoadMore" && <button className="btn-secondary min-h-11" onClick={() => requests.loadMore(25)}>{t("estimateDrafts.more")}</button>}
      <button className="btn-secondary min-h-11" disabled={!request || busy || restricted} onClick={async () => { setBusy(true); try {
        const result = await associate({ ...auth, proposalId, requestId: request as Id<"clientRequests">, expectedRevision: review.revision, operationKey: crypto.randomUUID() }); onChanged(result.revision);
      } catch (e) { setError(explain(e)); } finally { setBusy(false); } }}>{t("proposalDelivery.associateOperation")}</button>
      <Link className="block underline min-h-11" href="/requests">{t("proposalDelivery.openRequests")}</Link>
    </div>}
    {!open && error && <p role="alert">{error}</p>}
    <DialogShell open={open} onOpenChange={value => { if (!busy) setOpen(value); }} pending={busy} title={t("proposalDelivery.review")} className="max-w-4xl"
      onCloseFocus={() => { const code = resolution.current; resolution.current = undefined; return !!code && !!onResolve?.(code); }}
      description={t("proposalDelivery.reviewHelp")} bodyClassName="[&_button]:min-h-11 [&_select]:min-h-11 [&_input:not([type=checkbox])]:min-h-11"
      footer={!["accepted", "declined"].includes(review.status) && <div className="min-w-0 flex-1 space-y-2">
        <div id={explanationId} role="status" aria-live="polite" className="max-h-[20dvh] space-y-1 overflow-y-auto overscroll-contain text-sm">
          {blockers.length > 0 ? <><p className="font-medium">{t("proposalDelivery.beforeIssuing")}</p><ul className="list-disc space-y-1 pl-5">{blockers.map(message => <li key={message}>{resolveCode(message) ? <button className="min-h-11 whitespace-normal text-left underline" disabled={busy} onClick={() => resolve(resolveCode(message)!)}>{message}</button> : message}</li>)}</ul></>
            : <p>{t(pending.current ? "proposalDelivery.retrySameAction" : "proposalDelivery.readyToIssue")}</p>}
        </div>
        <label className="flex min-h-11 cursor-pointer items-start gap-2 py-2"><input className="mt-0.5 h-5 w-5 shrink-0" type="checkbox" checked={confirmed}
          disabled={busy || dirty || restricted || waiting || !!pending.current} onChange={e => setConfirmedReview(e.target.checked ? reviewKey : null)} /><span className="text-sm">{t("proposalDelivery.confirmReview")}</span></label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button className="btn-primary min-h-11" aria-describedby={explanationId} disabled={issueDisabled} onClick={() => void deliver()}>{t(pending.current ? "estimateDrafts.retry" : "proposalDelivery.issue")}</button>
          <button className="btn-secondary min-h-11" disabled={busy} onClick={() => setOpen(false)}>{t("proposalDelivery.backToProposal")}</button>
        </div>
      </div>}>
      <div className="space-y-4">
        <ProposalContentView content={{ ...review.content, recurringQuote: review.recurringQuote }} draft={review.status === "draft"} issueNumber={review.issueNumber ?? undefined} />
        {!["accepted", "declined"].includes(review.status) && <>
          <label className="block font-medium">{t("proposalDelivery.method")}<select className="input-field w-full" disabled={!!pending.current} value={method} onChange={e => { setMethod(e.target.value as typeof method); setConfirmedReview(null); setDone(false); }}>
            {(["link", "email", "portal"] as const).map(item => <option key={item} value={item}>{t(`proposalDelivery.methods.${item}`)}</option>)}</select></label>
          {method === "email" && <p className="break-words">{t("proposalDelivery.recipient")}: {review.recipient || t("proposalWorkspace.customerUnknown")}</p>}
          {method === "link" && <><p>{t("proposalDelivery.linkWarning")}</p><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={renew} disabled={!!pending.current} onChange={e => setRenew(e.target.checked)} />{t("proposalDelivery.renew")}</label></>}
          {review.pending && <p role="status">{t("proposalDelivery.pending")}</p>}
          {canRetryEmail && <p>{t("proposalDelivery.unknownEmail")}</p>}
        </>}
        {error && <div role="alert"><p>{error}</p>{pending.current?.method === "email" && <button className="btn-secondary" onClick={() => { pending.current = undefined; setError(""); setConfirmedReview(null); }}>{t("proposalDelivery.reviewResult")}</button>}</div>}
        {done && <p role="status">{t("proposalDelivery.completed")}</p>}
        {url && <div className="space-y-2"><label className="block">{t("proposalDelivery.link")}<input className="input-field w-full" readOnly value={url} onFocus={e => e.target.select()} /></label>
          <button className="btn-secondary" onClick={async () => { try { await navigator.clipboard.writeText(url); } catch { setError(t("proposalDelivery.copyManually")); } }}>{t("proposalDelivery.copy")}</button>
        </div>}
        {review.linkExists && <button className="btn-secondary" disabled={busy} onClick={async () => { setBusy(true); try { await revoke({ ...auth, proposalId, expectedRevision: review.revision }); setUrl(""); } catch (e) { setError(explain(e)); } finally { setBusy(false); } }}>{t("proposalDelivery.revoke")}</button>}
      </div>
    </DialogShell>
  </section>;
}

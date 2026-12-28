import { useEffect, useRef, useState } from "react";
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { DialogShell } from "../ui/DialogShell";
import { ProposalContentView } from "../ProposalContentView";

export function ProposalDeliveryPanel({ auth, proposalId, dirty, onChanged, restricted = false }: {
  auth: { userId: Id<"users">; sessionToken: string }; proposalId: Id<"proposals">; dirty: boolean; restricted?: boolean; onChanged: (revision: number) => void;
}) {
  const { t } = useTranslation(); const review = useQuery(api.proposalPublishing.review, { ...auth, proposalId });
  const publish = useAction(api.proposalDeliveryActions.publishProposal), email = useAction(api.proposalDeliveryActions.sendProposal);
  const revoke = useMutation(api.proposalPublishing.revokeLink), withdraw = useMutation(api.mutations.proposals.returnProposalToDraft);
  const associate = useMutation(api.proposalWorkspace.associateOperationalRequest);
  const [open, setOpen] = useState(false), [method, setMethod] = useState<"link" | "email" | "portal">("link");
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [url, setUrl] = useState(""), [done, setDone] = useState(false), [renew, setRenew] = useState(false), [request, setRequest] = useState("");
  const pending = useRef<{ method: string; args: any }>();
  const requests = usePaginatedQuery(api.proposalWorkspace.options, review?.operationalRequestRequired ? { ...auth, kind: "requests" } : "skip", { initialNumItems: 25 });
  useEffect(() => { setConfirmed(false); }, [review?.revision, review?.digest]);
  if (!review) return null;
  const missing = method === "link" ? review.linkMissing : method === "email" ? review.emailMissing : review.portalMissing;
  const canRetryEmail = method === "email" && review.canRetryEmail;
  const explain = (e: any) => typeof e?.data === "string" && e.data.startsWith("proposalDelivery.") ? t(e.data) : t("proposalDelivery.failed");
  async function deliver() {
    if (busy || dirty || restricted || (!pending.current && (!confirmed || missing.length || (review!.pending && !canRetryEmail)))) return;
    pending.current ??= { method, args: method === "email" ? { ...auth, proposalId, expectedProposalRevision: review!.revision, expectedRecipientEmail: review!.recipient ?? undefined, expectedReviewDigest: review!.digest }
      : { ...auth, proposalId, expectedRevision: review!.revision, reviewDigest: review!.digest, operationKey: crypto.randomUUID(), reviewed: true, method, renew } };
    setBusy(true); setError("");
    try {
      const op = pending.current;
      if (op.method === "email") await email(op.args);
      else { const result = await publish(op.args); setUrl(result.url ?? ""); onChanged(result.revision); }
      pending.current = undefined; setDone(true); setConfirmed(false);
    } catch (e: any) { if (typeof e?.data === "string" && e.data.startsWith("proposalDelivery.")) pending.current = undefined; setError(explain(e)); } finally { setBusy(false); }
  }
  return <section className="card min-w-0 space-y-3">
    <h2 className="font-semibold">{t("proposalDelivery.title")}</h2>
    {dirty && <p>{t("proposalDelivery.saveFirst")}</p>}
    <button className="btn-primary min-h-11" disabled={dirty || busy} onClick={() => { setOpen(true); setConfirmed(false); setDone(false); }}>{t("proposalDelivery.review")}</button>
    {review.status === "sent" && <button className="btn-secondary min-h-11 ml-2" disabled={busy || dirty || review.pending || restricted} onClick={async () => {
      setBusy(true); try { const revision = await withdraw({ ...auth, proposalId, expectedProposalRevision: review.revision }); onChanged(revision); setUrl(""); } catch (e) { setError(explain(e)); } finally { setBusy(false); }
    }}>{t("proposals.addOns.returnToDraft")}</button>}
    {review.operationalRequestRequired && <div className="space-y-2 border-t pt-3"><p>{t("proposalDelivery.operationalHelp")}</p>
      <label className="block">{t("proposalWorkspace.request")}<select className="input-field w-full min-h-11" value={request} onChange={e => setRequest(e.target.value)}><option value="">{t("common.select")}</option>{requests.results.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {requests.status === "CanLoadMore" && <button className="btn-secondary min-h-11" onClick={() => requests.loadMore(25)}>{t("estimateDrafts.more")}</button>}
      <button className="btn-secondary min-h-11" disabled={!request || busy || restricted} onClick={async () => { setBusy(true); try {
        const result = await associate({ ...auth, proposalId, requestId: request as Id<"clientRequests">, expectedRevision: review.revision, operationKey: crypto.randomUUID() }); onChanged(result.revision);
      } catch (e) { setError(explain(e)); } finally { setBusy(false); } }}>{t("proposalDelivery.associateOperation")}</button>
      <Link className="block underline min-h-11" href="/requests">{t("proposalDelivery.openRequests")}</Link>
    </div>}
    {!open && error && <p role="alert">{error}</p>}
    <DialogShell open={open} onOpenChange={value => { if (!busy) setOpen(value); }} pending={busy} title={t("proposalDelivery.review")} className="max-w-4xl"
      description={t("proposalDelivery.reviewHelp")} bodyClassName="[&_button]:min-h-11 [&_select]:min-h-11 [&_input:not([type=checkbox])]:min-h-11">
      <div className="space-y-4">
        <ProposalContentView content={{ ...review.content, recurringQuote: review.recurringQuote }} draft={review.status === "draft"} issueNumber={review.issueNumber ?? undefined} />
        {!["accepted", "declined"].includes(review.status) && <>
          <label className="block font-medium">{t("proposalDelivery.method")}<select className="input-field w-full" disabled={!!pending.current} value={method} onChange={e => { setMethod(e.target.value as typeof method); setConfirmed(false); setDone(false); }}>
            {(["link", "email", "portal"] as const).map(item => <option key={item} value={item}>{t(`proposalDelivery.methods.${item}`)}</option>)}</select></label>
          {method === "email" && <p className="break-words">{t("proposalDelivery.recipient")}: {review.recipient || t("proposalWorkspace.customerUnknown")}</p>}
          {method === "link" && <><p>{t("proposalDelivery.linkWarning")}</p><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={renew} disabled={!!pending.current} onChange={e => setRenew(e.target.checked)} />{t("proposalDelivery.renew")}</label></>}
          {missing.length > 0 && <ul className="list-disc pl-5">{missing.map(code => <li key={code}>{t(`proposalDelivery.missing.${code}`)}</li>)}</ul>}
          {review.pending && <p role="status">{t("proposalDelivery.pending")}</p>}
          {canRetryEmail && <p>{t("proposalDelivery.unknownEmail")}</p>}
          <label className="flex min-h-11 items-start gap-2"><input className="mt-1" type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /><span>{t("proposalDelivery.confirmReview")}</span></label>
          <button className="btn-primary" disabled={busy || dirty || restricted || (!pending.current && (!confirmed || !!missing.length || (review.pending && !canRetryEmail)))} onClick={() => void deliver()}>{t(pending.current ? "estimateDrafts.retry" : "proposalDelivery.issue")}</button>
        </>}
        {error && <div role="alert"><p>{error}</p>{pending.current?.method === "email" && <button className="btn-secondary" onClick={() => { pending.current = undefined; setError(""); setConfirmed(false); }}>{t("proposalDelivery.reviewResult")}</button>}</div>}
        {done && <p role="status">{t("proposalDelivery.completed")}</p>}
        {url && <div className="space-y-2"><label className="block">{t("proposalDelivery.link")}<input className="input-field w-full" readOnly value={url} onFocus={e => e.target.select()} /></label>
          <button className="btn-secondary" onClick={async () => { try { await navigator.clipboard.writeText(url); } catch { setError(t("proposalDelivery.copyManually")); } }}>{t("proposalDelivery.copy")}</button>
        </div>}
        {review.linkExists && <button className="btn-secondary" disabled={busy} onClick={async () => { setBusy(true); try { await revoke({ ...auth, proposalId, expectedRevision: review.revision }); setUrl(""); } catch (e) { setError(explain(e)); } finally { setBusy(false); } }}>{t("proposalDelivery.revoke")}</button>}
      </div>
    </DialogShell>
  </section>;
}

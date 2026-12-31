import { RecurringInvoiceDocument } from "../../components/RecurringInvoiceDocument";
import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { Check, FileText, Receipt, Save, Send, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AddOnSnapshotList } from "@/components/AddOnSnapshotList";
import { InvoicePaymentRecord } from "../../components/owner/InvoicePaymentRecord";
import { invoiceEmailPresentation } from "@/lib/invoiceWorkflowPresentation";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

function formatCents(cents: number | undefined) {
  if (cents == null) return "$0.00";
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function formatDate(date: string | undefined) {
  if (!date) return "";
  return new Date(`${date}T00:00:00`).toLocaleDateString();
}

function formatTimestamp(ts: number | undefined) {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString();
}

export function CommercialInvoiceDetailPage() {
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const params = useParams<{ id: string }>();
  const [notes, setNotes] = useState("");
  const [paymentDueDays, setPaymentDueDays] = useState("30");
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [resendOpen, setResendOpen] = useState(false);
  const [resendTarget, setResendTarget] = useState<Id<"transactionalDocumentDeliveryAttempts"> | undefined>();
  const [confirmed, setConfirmed] = useState("");
  const [resendRecipient, setResendRecipient] = useState("");
  const revoke = useMutation(api.mutations.invoices.revokeGuestAccess);
  const [sendUncertain, setSendUncertain] = useState(false);
  const sendingRef = useRef(false);
  const [toast, setToast] = useFeedbackState<{ message: string; type: "success" | "error" }>();

  const invoice = useQuery(
    (api as any).queries.invoices.getById,
    user && sessionToken && params.id
      ? { userId: user._id, sessionToken, invoiceId: params.id as Id<"invoices"> }
      : "skip"
  );
  const updateDraft = useMutation((api as any).mutations.invoices.updateDraft);
  const markIssued = useMutation((api as any).mutations.invoices.markIssued);
  const markPaid = useMutation((api as any).mutations.invoices.markPaid);
  const voidInvoice = useMutation((api as any).mutations.invoices.voidInvoice);
  const sendInvoice = useAction((api as any).invoiceActions.sendInvoice);

  useEffect(() => {
    if (invoice) { setNotes(invoice.notes ?? ""); setPaymentDueDays(String(invoice.paymentDueDays ?? 30)); setSendUncertain(false); setResendOpen(false); }
  }, [invoice?._id]);

  if (!user || invoice === undefined) return <PageLoader />;
  if (!invoice) {
    return <div className="py-12 text-center text-gray-500">{t("invoices.notFound")}</div>;
  }
  const canManageInvoices = user.role === "owner" || user.canManageInvoices === true;
  const guest = invoice.guest;
  const recipientKey = JSON.stringify([invoice._id, guest?.recipient, guest?.revision, guest?.different, invoice.guestRevision]);
  const sendReady = guest ? guest.ready && (!guest.different || confirmed === recipientKey)
    : invoice.clientRelationship?.hasPortalAccess && invoice.clientRelationship?.hasEmail;
  const emailState = sendUncertain ? "unknown" : invoice.emailDelivery?.status ?? (invoice.sentAt ? "unverified" : "not_sent");
  const emailPresentation = invoiceEmailPresentation(emailState);

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
  };

  const handleSaveNotes = async () => {
    setSaving(true);
    try {
      await updateDraft({ userId: user._id, sessionToken, invoiceId: invoice._id, notes, ...(invoice.invoiceType !== "commercial" ? { paymentDueDays: Number(paymentDueDays) } : {}) });
      showToast(t("invoices.saved"), "success");
    } catch (err: any) {
      showToast(err.message || t("invoices.saveFailed"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (action: "issued" | "paid" | "void") => {
    setActionLoading(action);
    try {
      if (action === "issued") {
        await markIssued({ userId: user._id, sessionToken, invoiceId: invoice._id });
      } else if (action === "paid") {
        await markPaid({ userId: user._id, sessionToken, invoiceId: invoice._id });
      } else {
        await voidInvoice({ userId: user._id, sessionToken, invoiceId: invoice._id });
      }
      showToast(t(`invoices.${action}Success`), "success");
    } catch (err: any) {
      showToast(err.message || t("invoices.actionFailed"), "error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleSend = async (resend = false, previousAttemptId?: Id<"transactionalDocumentDeliveryAttempts">) => {
    if (sendingRef.current || emailPresentation.blocked || !canManageInvoices) return;
    if (!sendReady || (resend && resendRecipient !== recipientKey)) {
      showToast(t("guestDelivery.stale"), "error");
      return;
    }
    sendingRef.current = true;
    setActionLoading("send");
    try {
      const result = await sendInvoice({ userId: user._id, sessionToken, invoiceId: invoice._id,
        ...(guest ? { confirmedRecipient: guest.recipient, confirmedRevision: guest.revision } : {}),
        requestKey: crypto.randomUUID(), resend, previousAttemptId });
      const status = result?.status ?? "unknown";
      if (status === "unknown") setSendUncertain(true);
      showToast(t(invoiceEmailPresentation(status).messageKey), status === "provider_accepted" ? "success" : "error");
    } catch {
      // An action/network exception cannot prove the email was not sent.
      setSendUncertain(true);
      showToast(t("invoiceDelivery.unknown"), "error");
    } finally { sendingRef.current = false; setActionLoading(null); }
  };

  return (
    <div>
      <ConfirmDialog open={resendOpen} onOpenChange={setResendOpen} title={t("invoiceDelivery.sendAnother")}
        description={t("invoiceDelivery.confirmAnother")} confirmLabel={t("invoiceDelivery.sendAnother")}
        loading={actionLoading === "send"} onConfirm={async () => { await handleSend(true, resendTarget); setResendOpen(false); }} />
      <PageHeader
        title={`${t("invoices.invoice")} ${invoice.invoiceNumber}`}
        description={invoice.title}
        back={invoice.invoiceType === "job" ? { href: `/jobs/${invoice.sourceJobId}`, label: t("invoices.backToJob") } : { href: "/commercial-invoices", label: t("navigation.backToCommercialInvoices") }}
        action={
          <span className="badge bg-gray-100 text-gray-700">
            {t(`invoices.statuses.${invoice.status}`)}
          </span>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          {invoice.recurringSource && <RecurringInvoiceDocument number={invoice.invoiceNumber} customer={invoice.billToSnapshot?.displayName ?? ""} totalCents={invoice.totalCents} summary={{ kind: invoice.recurringSource.kind, scope: invoice.recurringSource.publicScope, address: invoice.recurringSource.propertyAddress, timezone: invoice.recurringSource.billingTimezone, serviceDate: invoice.recurringSource.serviceDate, periodStart: invoice.recurringSource.periodStart, periodEndExclusive: invoice.recurringSource.periodEndExclusive, lines: invoice.recurringSource.lines.map((l: any) => ({ name: l.name, cents: l.amountCents })) }} />}
          <section className="card">
            <div className="mb-4 flex items-center gap-2">
              <Receipt className="h-5 w-5 text-gray-400" />
              <h2 className="text-lg font-semibold text-gray-900">{t("invoices.summary")}</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-gray-500">{t("invoices.invoiceNumber")}</p>
                <p className="mt-1 text-sm font-medium text-gray-900">{invoice.invoiceNumber}</p>
              </div>
              {invoice.invoiceType === "commercial" && <div>
                <p className="text-xs font-medium text-gray-500">{t("invoices.commercialAccount")}</p>
                <Link
                  href={`/commercial-accounts/${invoice.commercialAccountId}`}
                  className="mt-1 block text-sm font-medium text-primary-600 hover:text-primary-700"
                >
                  {invoice.commercialAccountName ?? t("commercialAccounts.summary")}
                </Link>
              </div>}
              {invoice.clientRelationship && (
                <div>
                  <p className="text-xs font-medium text-gray-500">{t("invoices.client")}</p>
                  <Link
                    href={`/clients/${invoice.clientRelationship._id}`}
                    className="mt-1 inline-flex rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700 hover:bg-primary-100"
                  >
                    {invoice.clientRelationship.displayName}
                  </Link>
                </div>
              )}
              {invoice.invoiceType === "commercial" && <div>
                <p className="text-xs font-medium text-gray-500">{t("invoices.billingPeriod")}</p>
                <p className="mt-1 text-sm text-gray-900">
                  {formatDate(invoice.billingStartDate)} - {formatDate(invoice.billingEndDate)}
                </p>
              </div>}
              {invoice.invoiceType === "job" && <div><p className="text-xs font-medium text-gray-500">{t("invoices.serviceDate", { date: formatDate(invoice.serviceSnapshot?.scheduledDate) })}</p><p className="mt-1 text-sm text-gray-900">{invoice.serviceSnapshot?.locationName} {invoice.serviceSnapshot?.address}</p><p className="text-sm text-gray-600">{t("invoices.billTo")}: {invoice.billToSnapshot?.displayName}</p></div>}
              <div>
                <p className="text-xs font-medium text-gray-500">{t("invoices.issueDue")}</p>
                <p className="mt-1 text-sm text-gray-900">
                  {formatDate(invoice.issueDate)} / {formatDate(invoice.dueDate)}
                </p>
              </div>
              <div className="sm:col-span-2"><p className="text-xs font-medium text-gray-500">{t("invoiceDelivery.title")}</p><p role="status" className="mt-1 text-sm text-gray-900">{t(emailPresentation.messageKey)}</p>
                {invoice.sentAt && !invoice.emailDelivery?.attemptId && <p className="mt-1 text-xs text-gray-500">{t("invoiceDelivery.legacyTime")}: {formatTimestamp(invoice.sentAt)}</p>}
              </div>
              {invoice.invoiceType !== "commercial" && <div><p className="text-xs font-medium text-gray-500">{t("invoices.paymentDueDays")}</p><p className="mt-1 text-sm text-gray-900">{t("invoices.daysAfterIssue", { count: invoice.paymentDueDays })}</p></div>}
            </div>
          </section>

          <section className="card">
            <div className="mb-4 flex items-center gap-2">
              <FileText className="h-5 w-5 text-gray-400" />
              <h2 className="text-lg font-semibold text-gray-900">{t("invoices.jobsIncluded")}</h2>
            </div>
            <div className="divide-y divide-gray-100">
              {invoice.jobs.map((job: any) => (
                <Link
                  key={job._id}
                  href={`/jobs/${job._id}`}
                  className="flex items-center justify-between gap-3 py-3 text-sm hover:bg-gray-50"
                >
                  <span className="font-medium text-gray-900">{formatDate(job.scheduledDate)}</span>
                  <span className="text-gray-500">
                    {job.completedAt ? t("invoices.completedOn", { date: formatTimestamp(job.completedAt) }) : t("invoices.completed")}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">{t("common.notes")}</h2>
            {invoice.status === "draft" && canManageInvoices ? (
              <div className="space-y-3">
                {invoice.invoiceType !== "commercial" && <label className="block text-sm">{t("invoices.paymentDueDays")}<input className="input-field mt-1" type="number" min="0" max="365" step="1" value={paymentDueDays} onChange={e => setPaymentDueDays(e.target.value)} /></label>}
                <textarea
                  className="input-field"
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <button
                  type="button"
                  onClick={handleSaveNotes}
                  disabled={saving}
                  className="btn-secondary flex items-center gap-2 text-sm"
                >
                  <Save className="h-4 w-4" />
                  {saving ? t("common.saving") : t("invoices.saveNotes")}
                </button>
              </div>
            ) : (
              <p className="whitespace-pre-wrap text-sm text-gray-700">
                {invoice.notes || t("invoices.noNotes")}
              </p>
            )}
          </section>
          <AddOnSnapshotList items={invoice.displayLines} audience="owner" showPricing />
          {invoice.invoiceType === "job" && invoice.jobPricingSnapshot && <p className="text-sm text-gray-600">{t("invoices.priceProvenance", { source: t(`jobPricing.sources.${invoice.jobPricingSnapshot.pricingSource}`), revision: invoice.jobPricingSnapshot.pricingRevision })}</p>}
        </div>

        <aside className="space-y-6">
          <section className="card">
            <h2 className="mb-4 text-lg font-semibold text-gray-900">{t("invoices.total")}</h2>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">{t("invoices.baseSubtotal")}</span>
                <span className="font-medium text-gray-900">{formatCents(invoice.baseSubtotalCents ?? invoice.subtotalCents)}</span>
              </div>
              {(invoice.addOnSubtotalCents ?? 0) > 0 && <div className="flex justify-between">
                <span className="text-gray-500">{t("invoices.addOnSubtotal")}</span>
                <span className="font-medium text-gray-900">{formatCents(invoice.addOnSubtotalCents)}</span>
              </div>}
              <div className="flex justify-between">
                <span className="text-gray-500">{t("invoices.subtotal")}</span>
                <span className="font-medium text-gray-900">{formatCents(invoice.subtotalCents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">{t("invoices.tax")}</span>
                <span className="font-medium text-gray-900">{formatCents(invoice.taxCents)}</span>
              </div>
              <div className="border-t pt-3 flex justify-between text-base">
                <span className="font-semibold text-gray-900">{t("invoices.total")}</span>
                <span className="font-semibold text-gray-900">{formatCents(invoice.totalCents)}</span>
              </div>
            </div>
          </section>

          <InvoicePaymentRecord record={invoice.paymentRecord} />

          {canManageInvoices && <section className="card space-y-2">
            <h2 className="text-lg font-semibold text-gray-900">{t("invoices.actions")}</h2>
            {invoice.status === "draft" && (
              <p className="text-sm text-gray-600">{t(invoice.invoiceType === "job" && guest ? "guestDelivery.issueHelper" : "invoices.issueHelper")}</p>
            )}
            {invoice.status === "draft" && (
              <button
                type="button"
                onClick={() => handleAction("issued")}
                disabled={actionLoading === "issued"}
                className="btn-primary flex w-full items-center justify-center gap-2 text-sm"
              >
                <FileText className="h-4 w-4" />
                {t("invoices.markIssued")}
              </button>
            )}
            {guest && invoice.status !== "void" && <section className="rounded-xl bg-gray-50 p-4 text-sm space-y-2">
              {invoice.status === "issued" && (guest.ready ? <>
                <p>{t("guestDelivery.to")} <strong className="block break-all">{guest.recipient}</strong></p>
                <p>{t("guestDelivery.active")}</p>
                <p>{t(guest.online ? "guestDelivery.online" : "guestDelivery.offline")}</p>
                {guest.different && <>
                  <p className="text-amber-800">{t("guestDelivery.different")}</p>
                  <label className="flex items-start gap-2 py-2"><input type="checkbox" className="h-5 w-5 shrink-0"
                    checked={confirmed === recipientKey} onChange={event => setConfirmed(event.target.checked ? recipientKey : "")} />
                    {t("guestDelivery.confirm")}</label>
                </>}
              </> : <>
                <p>{t("guestDelivery.missing")}</p>
                {(user.role === "owner" || user.canManageClients) && invoice.clientRelationship &&
                  <Link className="underline inline-flex items-center min-h-11" href={`/clients/${invoice.clientRelationship._id}`}>{t("guestDelivery.edit")}</Link>}
              </>)}
              {guest.expires && <p>{guest.expires <= Date.now() ? t("guestDelivery.expired") :
                t("guestDelivery.until", { date: formatTimestamp(guest.expires) })}</p>}
              {guest.revoked && <p>{t("guestDelivery.revoked")}</p>}
              {(guest.expires || emailState === "pending" || emailState === "unknown") && invoice.emailDelivery?.attemptId &&
                <button className="min-h-11 text-red-700 underline" type="button" disabled={!!actionLoading} onClick={async () => {
                  if (!window.confirm(t("guestDelivery.warn")) || !sessionToken) return;
                  setActionLoading("revoke");
                  try {
                    await revoke({ userId: user._id, sessionToken, invoiceId: invoice._id,
                      expectedRevision: invoice.guestRevision ?? 0, expectedAttempt: invoice.emailDelivery.attemptId });
                    showToast(t("guestDelivery.revoked"), "success");
                  } catch { showToast(t("guestDelivery.failed"), "error"); }
                  finally { setActionLoading(null); }
                }}>{t("guestDelivery.revoke")}</button>}
            </section>}
            {invoice.status === "issued" && (
              <>
                {!guest && (!invoice.clientRelationship || !invoice.clientRelationship.hasPortalAccess || !invoice.clientRelationship.hasEmail) && <p className="text-sm text-amber-700">{!invoice.clientRelationship ? t("invoices.missingRelationship") : !invoice.clientRelationship.hasPortalAccess ? t("invoices.missingPortalAccess") : t("invoices.missingEmail")}</p>}
                <button type="button" onClick={() => {
                  if (emailPresentation.resend) { setResendRecipient(recipientKey); setResendTarget(invoice.emailDelivery?.attemptId ?? undefined); setResendOpen(true); }
                  else void handleSend();
                }} disabled={actionLoading === "send" || emailPresentation.blocked || !sendReady} className="btn-secondary flex w-full items-center justify-center gap-2 text-sm"><Send className="h-4 w-4" />{t(emailPresentation.actionKey)}</button>
              </>
            )}
            {invoice.status === "issued" && (
              <button
                type="button"
                onClick={() => handleAction("paid")}
                disabled={actionLoading === "paid"}
                className="btn-primary flex w-full items-center justify-center gap-2 text-sm"
              >
                <Check className="h-4 w-4" />
                {t("invoices.markPaidOutside")}
              </button>
            )}
            {(invoice.status === "draft" || invoice.status === "issued") && (
              <button
                type="button"
                onClick={() => handleAction("void")}
                disabled={actionLoading === "void"}
                className="btn-danger flex w-full items-center justify-center gap-2 text-sm"
              >
                <XCircle className="h-4 w-4" />
                {t("invoices.void")}
              </button>
            )}
            {!invoice.paymentRecord && invoice.status === "paid" && (
              <p className="text-sm text-gray-500">{invoice.paymentSource === "online" ? invoice.onlinePayment?.platformFeeCents != null ? t("invoices.paidOnlineDetail", { fee: formatCents(invoice.onlinePayment.platformFeeCents) }) : t("invoices.paidOnlineFeeUnavailable") : invoice.paymentSource === "outside" ? t("invoices.paidOutsideDetail") : t("invoices.paidNote")}{invoice.paidAt && ` · ${new Date(invoice.paidAt).toLocaleString()}`}</p>
            )}
            {!invoice.paymentRecord && invoice.paymentReconciliationRequired && <p className="text-sm font-medium text-amber-700">{t("invoices.paymentReconciliationRequired")}</p>}
          </section>}
        </aside>
      </div>

    </div>
  );
}

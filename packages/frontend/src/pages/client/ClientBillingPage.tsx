import { RecurringInvoiceDocument } from "../../components/RecurringInvoiceDocument";
import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { AddOnSnapshotList } from "../../components/AddOnSnapshotList";
import { ClientPortalPage, ClientPortalSection, formatClientDate, formatClientMoney } from "../../components/client/ClientPortalPage";
import { useClientAuth } from "../../hooks/useClientAuth";
import { getClientStatusTranslationKey } from "../../lib/clientPresentation";

export function ClientInvoicePaymentState({ invoice, onPay, payingId }: { invoice: any; onPay: (id: any) => void; payingId?: string | null }) {
  const { t } = useTranslation();
  const state = invoice.paymentState ?? (invoice.status === "paid" ? "paid" : invoice.paymentProcessing ? "processing" : "payable");
  const blocked = state === "processing" || state === "attention" || invoice.paymentNeedsAttention;
  return <div className="mt-3 space-y-2 text-sm">
    {state === "paid" && <p role="status" className="font-medium text-green-700">{t(invoice.paymentSource === "online" ? "clientBilling.paidOnline" : invoice.paymentSource === "outside" ? "clientBilling.paidOutside" : "clientBilling.paidConfirmed")}</p>}
    {state === "processing" && <div role="status" className="text-blue-700"><p className="font-medium">{t("clientBilling.processingTitle")}</p><p>{t("clientBilling.processingDetail")}</p></div>}
    {(state === "attention" || invoice.paymentNeedsAttention) && <p role="alert" className="text-amber-800">{t("clientBilling.needsReview")}</p>}
    {(state === "failed" || state === "expired") && <p role="status" className="text-gray-600">{t(state === "failed" ? "clientBilling.attemptFailed" : "clientBilling.attemptExpired")}</p>}
    {invoice.status === "issued" && !blocked && invoice.canPayOnline === false && <p className="text-gray-600">{t("clientBilling.onlineUnavailable")}</p>}
    {invoice.status === "issued" && !blocked && invoice.canPayOnline !== false && <button type="button" onClick={() => onPay(invoice._id)} disabled={!!payingId} aria-label={t("clientBilling.payInvoice", { invoice: invoice.invoiceNumber })} className="btn-primary touch-target w-full text-sm sm:w-auto">{payingId === invoice._id ? t("clientBilling.startingPayment") : t(state === "failed" || state === "expired" ? "clientBilling.retryPayment" : "invoices.payOnline")}</button>}
  </div>;
}

export function ClientCheckoutReturnNotice({ returnState }: { returnState: string | null }) {
  const { t } = useTranslation();
  return returnState === "processing" ? <p role="status" className="mb-4 text-sm text-gray-700">{t("clientBilling.returnHelp")}</p> : returnState === "cancel" ? <p role="status" className="mb-4 text-sm text-gray-700">{t("clientBilling.paymentCanceled")}</p> : null;
}

export function ClientBillingPresentation({ data, onPay, payingId }: { data: any; onPay: (id: any) => void; payingId?: string | null }) {
  const { t } = useTranslation();
  return <ClientPortalSection title={t("clientHome.invoices")} empty={t("clientHome.noInvoices")} count={data.invoices.length}><div className="divide-y divide-gray-100">{data.invoices.map((invoice: any) => <article key={invoice._id} className="grid min-w-0 gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto]"><div className="min-w-0"><h3 className="break-words font-medium text-gray-900">{invoice.title || invoice.invoiceNumber}</h3>{invoice.title && <p className="text-sm text-gray-500">{invoice.invoiceNumber}</p>}<p className="mt-1 text-sm text-gray-600">{t(getClientStatusTranslationKey("invoice", invoice.status))}{invoice.dueDate && ` · ${t("clientHome.dueDate", { date: formatClientDate(invoice.dueDate, "") })}`}</p>{invoice.invoiceType === "job" && <p className="text-sm text-gray-600">{t("invoices.serviceDate", { date: formatClientDate(invoice.serviceSnapshot?.scheduledDate, "") })}</p>}<p className="mt-2 break-words text-sm text-gray-500">{invoice.providerName}</p></div><div className="sm:text-right"><p className="font-semibold text-gray-900">{formatClientMoney(invoice.totalCents)}</p><ClientInvoicePaymentState invoice={invoice} onPay={onPay} payingId={payingId} /></div>{invoice.recurringSummary && <div className="sm:col-span-2"><RecurringInvoiceDocument summary={invoice.recurringSummary} number={invoice.invoiceNumber} customer={data.clientName} totalCents={invoice.totalCents} /></div>}{!invoice.recurringSummary && (invoice.invoiceType === "job" || invoice.addOnLineItems?.length > 0) && <div className="sm:col-span-2"><AddOnSnapshotList items={invoice.addOnLineItems} audience="client" showPricing /><dl className="mt-2 grid gap-1 text-sm sm:ml-auto sm:max-w-xs"><div className="flex justify-between gap-4"><dt>{t("invoices.baseSubtotal")}</dt><dd>{formatClientMoney(invoice.baseSubtotalCents)}</dd></div><div className="flex justify-between gap-4"><dt>{t("invoices.addOnSubtotal")}</dt><dd>{formatClientMoney(invoice.addOnSubtotalCents)}</dd></div><div className="flex justify-between gap-4 font-semibold"><dt>{t("invoices.total")}</dt><dd>{formatClientMoney(invoice.totalCents)}</dd></div></dl></div>}</article>)}</div></ClientPortalSection>;
}

export function ClientBillingPage() {
  const { t } = useTranslation(); const { clientUserId, sessionToken } = useClientAuth();
  const data = useQuery((api as any).queries.clientPortal.getClientBilling, clientUserId && sessionToken ? { clientUserId, sessionToken } : "skip");
  const checkout = useAction((api as any).invoiceActions.createInvoiceCheckout);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pay = async (invoiceId: any) => { if (!clientUserId || !sessionToken || payingId || data?.invoices.some((invoice: any) => invoice._id === invoiceId && (invoice.canPayOnline === false || invoice.paymentProcessing || invoice.paymentNeedsAttention))) return; setPayingId(invoiceId); setError(null); try { const result = await checkout({ clientUserId, sessionToken, invoiceId }); if (result.url) { try { sessionStorage.setItem("invoice-origin", "portal"); } catch { /* storage unavailable */ } window.location.assign(result.url); } else setError(t("clientBilling.paymentUnavailable")); } catch { setError(t("clientBilling.paymentUnavailable")); } finally { setPayingId(null); } };
  const returnState = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("invoice_payment");
  return <ClientPortalPage title={t("clientBilling.title")} description={t("clientBilling.description")} data={data}><ClientCheckoutReturnNotice returnState={returnState} />{error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}{data && <ClientBillingPresentation data={data} onPay={pay} payingId={payingId} />}</ClientPortalPage>;
}

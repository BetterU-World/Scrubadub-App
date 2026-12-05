import type Stripe from "stripe";
import { invoiceSubscriptionId } from "./stripeSubscriptionCompatibility";

/** Invoices have no first-payment-failed timestamp. Only a first-attempt Event proves it. */
export function subscriptionInvoiceEvidence(invoice: Stripe.Invoice, event?: { type: string; created: number; id?: string }) {
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!customerId || !subscriptionId || !invoice.id || invoice.collection_method !== "charge_automatically") return null;
  const paidAt = invoice.status === "paid" && invoice.status_transitions?.paid_at
    ? invoice.status_transitions.paid_at * 1000 : undefined;
  const failedAt = event?.type === "invoice.payment_failed" && Number.isSafeInteger(event.created) && event.created > 0 && invoice.amount_due > 0
    ? event.created * 1000 : undefined;
  if (paidAt === undefined && failedAt === undefined && !(invoice.status === "open" && invoice.attempt_count > 0 && invoice.amount_remaining > 0)) return null;
  return { invoiceId: invoice.id, customerId, subscriptionId, failedAt,
    firstAttempt: failedAt !== undefined ? invoice.attempt_count === 1 : undefined,
    failureEventId: failedAt !== undefined ? event?.id : undefined,
    paidAt, establishesEntitlement: paidAt !== undefined && invoice.amount_paid > 0 };
}

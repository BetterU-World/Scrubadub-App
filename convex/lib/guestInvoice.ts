import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { assertInvoiceInvariant } from "./invoiceModel";
import { invoicePaymentsEnabled } from "./environment";
import { invoicePaymentLifecycle } from "./invoicePaymentExperience";

const DAY = 86400000;
export function accessExpiry(now: number, due?: string) {
  // Include the entire seventh UTC calendar day following the due date.
  const midnight = due ? Date.parse(due + "T00:00:00Z") : NaN;
  const end = Number.isFinite(midnight) && new Date(midnight).toISOString().slice(0, 10) === due ? midnight + 8 * DAY : NaN;
  return Math.min(now + 60 * DAY, Math.max(now + 14 * DAY, Number.isFinite(end) ? end : 0));
}

export const guestEnabled = () => process.env.SCRUB_GUEST_INVOICES === "true";
export const normalizeRecipient = (value?: string) => value?.trim().toLowerCase() || "";
export const validRecipient = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export function matchesDelivery(invoice: Doc<"invoices">, relationship: Doc<"clientRelationships"> | null,
  delivery: Doc<"transactionalDocumentDeliveryAttempts">) {
  return !!delivery.guestHash && delivery.documentKind === "invoice" && delivery.documentId === invoice._id &&
    delivery.issueId === invoice._id && delivery.companyId === invoice.companyId && invoice.invoiceType === "job" &&
    relationship?.companyId === invoice.companyId && relationship.status === "active" &&
    invoice.clientRelationshipId === relationship._id && delivery.relationshipId === relationship._id &&
    delivery.recipientRevision === (relationship.invoiceRecipientRevision ?? 0) &&
    delivery.accessRevision === (invoice.guestRevision ?? 0) &&
    !!delivery.recipientEmail && delivery.recipientEmail === normalizeRecipient(relationship.email);
}

export async function authorizeDelivery(ctx: QueryCtx, deliveryId: Id<"transactionalDocumentDeliveryAttempts">) {
  const d = await ctx.db.get(deliveryId);
  if (!guestEnabled() || !d || d.result !== "provider_accepted" || !d.guestExpiresAt || d.guestExpiresAt <= Date.now()) throw Error("Unavailable");
  const id = ctx.db.normalizeId("invoices", d.documentId);
  const invoice = id && await ctx.db.get(id);
  const relationship = d.relationshipId && await ctx.db.get(d.relationshipId);
  if (!invoice || !relationship || invoice.guestDeliveryId !== d._id || !matchesDelivery(invoice, relationship, d) ||
      (invoice.status !== "issued" && invoice.status !== "paid") || assertInvoiceInvariant(invoice) !== "job") throw Error("Unavailable");
  return invoice;
}

export async function guestInvoice(ctx: QueryCtx, proofHash: string) {
  const session = await ctx.db.query("guestInvoiceSessions").withIndex("by_proof", q => q.eq("proofHash", proofHash)).unique();
  if (!session || session.expiresAt <= Date.now()) throw Error("Unavailable");
  return authorizeDelivery(ctx, session.deliveryId);
}

export function onlineAvailable(company: Doc<"companies"> | null, invoice: Doc<"invoices">) {
  return invoicePaymentsEnabled() && invoice.status === "issued" && invoice.totalCents >= 50 &&
    company?.stripeConnectArchitecture === "merchant_direct_v2" && !!company.stripeConnectAccountId &&
    company.stripeConnectModernReady === true;
}

export async function guestProjection(ctx: QueryCtx, invoice: Doc<"invoices">) {
  const company = await ctx.db.get(invoice.companyId);
  if (!company) throw Error("Unavailable");
  const settings = await ctx.db.query("companySettings").withIndex("by_companyId", q => q.eq("companyId", company._id)).first();
  const attempts = await ctx.db.query("invoicePaymentAttempts").withIndex("by_invoiceId", q => q.eq("invoiceId", invoice._id)).collect();
  const exceptions = await ctx.db.query("invoicePaymentExceptions").withIndex("by_invoiceIdCandidate", q => q.eq("invoiceIdCandidate", invoice._id)).collect();
  const lifecycle = invoicePaymentLifecycle(invoice, attempts, exceptions);
  const active = attempts.find(a => a.status === "creating" || a.status === "open");
  const email = company.contactEmail?.trim();
  const rel = invoice.clientRelationshipId && await ctx.db.get(invoice.clientRelationshipId);
  return {
    business: company.companyDisplayName || settings?.companyName || company.name,
    color: settings?.primaryColor && /^#[a-f0-9]{6}$/i.test(settings.primaryColor) ? settings.primaryColor : undefined,
    email: email && validRecipient(email) ? email : undefined, phone: company.contactPhone,
    number: invoice.invoiceNumber, date: invoice.serviceSnapshot?.scheduledDate, due: invoice.dueDate,
    service: invoice.serviceSnapshot?.jobType, base: invoice.baseSubtotalCents, total: invoice.totalCents,
    lines: invoice.jobPricingSnapshot!.addOns.map(line => ({ name: line.name, cents: line.amountCents })),
    state: lifecycle.needsAttention ? "attention" : lifecycle.state,
    pay: onlineAvailable(company, invoice) && !lifecycle.needsAttention &&
      (!active || (!!active.guestReturn && !active.expirationRequested &&
        active.guestAccessRevision === (invoice.guestRevision ?? 0) &&
        active.guestRecipientRevision === (rel?.invoiceRecipientRevision ?? 0) &&
        active.connectedStripeAccountId === company.stripeConnectAccountId)),
  };
}
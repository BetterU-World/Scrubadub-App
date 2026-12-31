"use node";

import { Resend } from "resend";
import { assertExternalSideEffectsAllowed, requireAppUrl } from "./environment";
import { requireResendEnv } from "./validateEnv";
import { operationalEmailResult } from "./operationalEmailResult";
import type { OperationalEmailOutcome } from "./operationalEmailModel";

function getResendClient(): Resend {
  assertExternalSideEffectsAllowed("Email delivery");
  return new Resend(requireResendEnv().apiKey);
}

/** Billing uses the platform transport, with a stable provider key for bounded retries. */
export async function deliverSubscriptionNotice(args: { email: string; subject: string; text: string; idempotencyKey: string }): Promise<OperationalEmailOutcome> {
  try {
    return operationalEmailResult(await getResendClient().emails.send({ ...getPlatformEmailHeaders(),
      to: args.email, subject: args.subject, text: args.text,
    }, { idempotencyKey: args.idempotencyKey }));
  } catch { return { status: "unknown", category: "provider_uncertain" }; }
}

function getFromEmail(): string {
  return requireResendEnv().fromEmail;
}

export type OperationalEmailIdentity = {
  companyName: string;
  replyTo?: string;
};

function cleanHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/[<>\"]/g, "").trim();
}

function configuredMailbox(): string {
  const configured = getFromEmail().trim();
  const bracketed = configured.match(/<([^<>]+)>\s*$/)?.[1]?.trim();
  return bracketed || configured;
}

export function getPlatformEmailHeaders() {
  return { from: `SCRUB <${configuredMailbox()}>` };
}

export function getOperationalEmailHeaders(identity: OperationalEmailIdentity) {
  const companyName = cleanHeaderValue(identity.companyName) || "Your Cleaning Company";
  const replyTo = identity.replyTo?.trim();
  return {
    from: `SCRUB on behalf of ${companyName} <${configuredMailbox()}>`,
    ...(replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo) ? { replyTo } : {}),
  };
}

export async function sendAssessmentReportEmail(args: { email: string; language: "en" | "es"; token: string; expiresAt: number }): Promise<boolean> {
  const url = `${getAppUrl()}/assessment?return=${encodeURIComponent(args.token)}`;
  const es = args.language === "es";
  const subject = es ? "Tu Evaluación de Operaciones SCRUB" : "Your SCRUB Operations Assessment";
  const intro = es ? "Tu informe y Hoja de Ruta de Crecimiento están disponibles mediante el enlace seguro de abajo." : "Your assessment report and Growth Roadmap are available through the secure link below.";
  const expiry = new Date(args.expiresAt).toLocaleDateString(es ? "es-US" : "en-US");
  try {
    const { error } = await getResendClient().emails.send({ ...getPlatformEmailHeaders(), to: args.email, subject, html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px"><h1>${escapeHtml(es ? "Evaluación de Operaciones SCRUB" : "SCRUB Operations Assessment")}</h1><p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 18px;background:#166534;color:white;text-decoration:none;border-radius:8px">${escapeHtml(es ? "Ver mi evaluación" : "View my assessment")}</a></p><p>${escapeHtml(es ? `Este enlace vence el ${expiry}.` : `This link expires on ${expiry}.`)}</p></div>`, text: `${subject}\n\n${intro}\n\n${url}\n\n${es ? "El enlace vence" : "Link expires"}: ${expiry}` });
    return !error;
  } catch { return false; }
}

function getAppUrl(): string {
  return requireAppUrl();
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function paragraphHtml(value: string): string {
  return escapeHtml(value).replace(/\n/g, "<br />");
}

function detailRow(label: string, value: string | null | undefined): string {
  if (!value) return "";
  return `
    <tr>
      <td style="color: #6b7280; font-size: 14px; padding: 8px 0; vertical-align: top;">${escapeHtml(label)}</td>
      <td style="color: #111827; font-size: 14px; padding: 8px 0; text-align: right; font-weight: 600;">${escapeHtml(value)}</td>
    </tr>
  `;
}

type ProposalEmailArgs = {
  email: string;
  viewUrl: string;
  companyName: string;
  companyLogoUrl?: string;
  companyEmail?: string;
  replyTo?: string;
  companyPhone?: string;
  clientName: string;
  documentLocale?: "en" | "es";
  proposal: {
    title: string;
    businessName?: string | null;
    propertyAddress?: string | null;
    serviceFrequencyLabel?: string | null;
    serviceFrequencyNotes?: string | null;
    scopeOfWork?: string | null;
    notes?: string | null;
    monthlyPriceLabel?: string | null;
    oneTimePriceLabel?: string | null;
    addOnLineItems?: Array<{ name: string; pricingMethod: string; unitPriceLabel?: string | null; unitLabel?: string | null; quantity?: number | null; finalizedPriceLabel?: string | null; billingCadence: string; lineTotalLabel?: string | null }>;
    totals?: { monthlyTotalLabel?: string | null; oneTimeTotalLabel?: string | null };
  };
};

export async function sendProposalEmail(args: ProposalEmailArgs): Promise<boolean> {
  const resend = getResendClient();
  if (args.documentLocale) {
    const spanish = args.documentLocale === "es";
    const subject = spanish ? `Propuesta de limpieza de ${args.companyName}` : `Cleaning proposal from ${args.companyName}`;
    try {
      const { error } = await resend.emails.send({
        ...getOperationalEmailHeaders({ companyName: args.companyName, replyTo: args.replyTo }),
        to: args.email,
        subject,
        html: `<div lang="${args.documentLocale}" style="font-family:Arial,sans-serif;max-width:40rem;margin:auto;padding:24px;color:#0f172a">
          <p>${escapeHtml(args.companyName)}</p>
          <h1>${escapeHtml(args.proposal.title)}</h1>
          <p>${spanish ? "Hola" : "Hi"} ${escapeHtml(args.clientName)},</p>
          <p>${spanish ? "Revisa los servicios y precios, y usa los botones de la propuesta para aceptar o rechazar. No necesitas una cuenta." : "Review the services and prices, then use the buttons on the proposal to accept or decline. No account is needed."}</p>
          ${args.proposal.propertyAddress ? `<p>${escapeHtml(args.proposal.propertyAddress)}</p>` : ""}
          <p><a href="${escapeHtml(args.viewUrl)}" style="display:inline-block;padding:12px 18px;background:#115e59;color:#fff;border-radius:8px;text-decoration:none">${spanish ? "Ver propuesta" : "View proposal"}</a></p>
          <p>${spanish ? "Si aceptas, la empresa de limpieza se pondrá en contacto contigo para confirmar los próximos pasos." : "If you accept, the cleaning company will contact you to confirm the next steps."}</p>
          <p>${spanish ? "¿Preguntas? Comunícate con" : "Questions? Contact"} ${escapeHtml(args.companyName)}${args.companyEmail ? ` · ${escapeHtml(args.companyEmail)}` : ""}${args.companyPhone ? ` · ${escapeHtml(args.companyPhone)}` : ""}.</p>
        </div>`,
      });
      if (error?.name === "application_error") throw new Error("Proposal email result is unknown");
      return !error;
    } catch {
      throw new Error("Proposal email result is unknown");
    }
  }
  const appUrl = getAppUrl();
  const logoUrl = args.companyLogoUrl || `${appUrl}/logo-icon.png`;
  const proposal = args.proposal;
  const estimateParts = [
    proposal.totals?.monthlyTotalLabel ? `${proposal.totals.monthlyTotalLabel} per month` : proposal.monthlyPriceLabel ? `${proposal.monthlyPriceLabel} per month` : null,
    proposal.totals?.oneTimeTotalLabel ? `${proposal.totals.oneTimeTotalLabel} one-time` : proposal.oneTimePriceLabel ? `${proposal.oneTimePriceLabel} one-time` : null,
  ].filter(Boolean);
  const estimate = estimateParts.length ? estimateParts.join(" + ") : null;

  try {
    const { error } = await resend.emails.send({
      ...getOperationalEmailHeaders({ companyName: args.companyName, replyTo: args.replyTo }),
      to: args.email,
      subject: `${args.companyName} sent your cleaning proposal`,
      html: `
        <div style="margin:0; padding:0; background:#f3f4f6;">
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; max-width:640px; margin:0 auto; padding:32px 16px;">
            <div style="background:#ffffff; border:1px solid #e5e7eb; border-radius:12px; overflow:hidden;">
              <div style="padding:28px 28px 20px; border-bottom:1px solid #eef2f7;">
                <div style="display:flex; align-items:center; gap:12px;">
                  <img src="${escapeHtml(logoUrl)}" alt="" width="44" height="44" style="border-radius:10px; object-fit:cover;" />
                  <div>
                    <p style="margin:0; color:#6b7280; font-size:13px;">Proposal from</p>
                    <h1 style="margin:2px 0 0; color:#111827; font-size:22px; line-height:1.25;">${escapeHtml(args.companyName)}</h1>
                  </div>
                </div>
              </div>

              <div style="padding:28px;">
                <p style="margin:0 0 16px; color:#111827; font-size:17px; line-height:1.5;">Hi ${escapeHtml(args.clientName)},</p>
                <p style="margin:0 0 22px; color:#374151; font-size:15px; line-height:1.7;">
                  ${escapeHtml(args.companyName)} prepared a cleaning proposal for your review. You can view the full proposal and accept or decline securely through SCRUB.
                </p>

                <div style="border:1px solid #e5e7eb; border-radius:10px; padding:18px; background:#fafafa; margin:0 0 22px;">
                  <p style="margin:0 0 4px; color:#6b7280; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:.04em;">Proposal</p>
                  <h2 style="margin:0 0 14px; color:#111827; font-size:20px; line-height:1.3;">${escapeHtml(proposal.title)}</h2>
                  <table style="width:100%; border-collapse:collapse;">
                    ${detailRow("Business / property", proposal.businessName || proposal.propertyAddress || null)}
                    ${detailRow("Address", proposal.businessName ? proposal.propertyAddress : null)}
                    ${detailRow("Service frequency", proposal.serviceFrequencyLabel)}
                    ${detailRow("Recommended schedule", proposal.serviceFrequencyNotes)}
                    ${detailRow("Estimated value", estimate)}
                  </table>
                </div>

                ${proposal.scopeOfWork ? `
                  <div style="margin:0 0 20px;">
                    <p style="margin:0 0 6px; color:#111827; font-size:14px; font-weight:700;">Scope summary</p>
                    <p style="margin:0; color:#374151; font-size:14px; line-height:1.7;">${paragraphHtml(proposal.scopeOfWork)}</p>
                  </div>
                ` : ""}

                ${proposal.addOnLineItems?.length ? `
                  <div style="margin:0 0 20px;">
                    <p style="margin:0 0 8px; color:#111827; font-size:14px; font-weight:700;">Add-ons</p>
                    <table style="width:100%; border-collapse:collapse;">
                      ${proposal.addOnLineItems.map((line) => detailRow(
                        line.name,
                        `${line.lineTotalLabel ?? "Price pending"}${line.quantity ? ` (${line.quantity} × ${line.unitPriceLabel} / ${line.unitLabel})` : ""} · ${line.billingCadence === "monthly" ? "Monthly" : "One-time"}`
                      )).join("")}
                    </table>
                  </div>
                ` : ""}

                ${proposal.notes ? `
                  <div style="margin:0 0 20px;">
                    <p style="margin:0 0 6px; color:#111827; font-size:14px; font-weight:700;">Notes</p>
                    <p style="margin:0; color:#374151; font-size:14px; line-height:1.7;">${paragraphHtml(proposal.notes)}</p>
                  </div>
                ` : ""}


                <p style="text-align:center; margin:30px 0 16px;">
                  <a href="${escapeHtml(args.viewUrl)}" style="background-color:#111827; color:#ffffff; padding:13px 22px; border-radius:7px; text-decoration:none; display:inline-block; font-size:15px; font-weight:700;">
                    View Proposal
                  </a>
                </p>
                <p style="margin:0; color:#6b7280; font-size:13px; line-height:1.6; text-align:center;">
                  You can review, accept, or decline without an account. If you accept, the cleaning company will contact you to confirm the next steps.
                </p>
              </div>

              <div style="padding:18px 28px; background:#f9fafb; border-top:1px solid #eef2f7;">
                <p style="margin:0; color:#6b7280; font-size:12px; line-height:1.6;">
                  Sent by ${escapeHtml(args.companyName)} through SCRUB.
                  ${args.companyEmail ? ` Contact: ${escapeHtml(args.companyEmail)}.` : ""}
                  ${args.companyPhone ? ` ${escapeHtml(args.companyPhone)}.` : ""}
                </p>
              </div>
            </div>
          </div>
        </div>
      `,
    });

    if (error) {
      if (error.name === "application_error") throw new Error("Proposal email result is unknown");
      console.error("[email] Failed to send proposal email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending proposal email:", err);
    throw new Error("Proposal email result is unknown");
  }
}

export type ServiceAgreementEmailArgs = {
  email: string;
  viewUrl: string;
  companyName: string;
  companyLogoUrl?: string;
  companyEmail?: string;
  replyTo?: string;
  companyPhone?: string;
  clientName: string;
  language?: "en" | "es";
  agreement: {
    title: string;
    propertyAddress?: string | null;
    serviceFrequencyLabel?: string | null;
    priceSummary?: string | null;
    billingSchedule?: string | null;
    effectiveStartDate?: string | null;
    committedAddOns?: Array<{ name: string; quantity?: number | null; unitLabel?: string | null; lineTotalCents: number; billingCadence: string }>;
  };
};

export function renderServiceAgreementEmail(args: ServiceAgreementEmailArgs) {
  const spanish = args.language === "es";
  const logoUrl = args.companyLogoUrl || `${getAppUrl()}/logo-icon.png`;
  const contact = args.companyEmail
    ? (spanish ? `Devuelve la copia firmada por correo electrónico a ${args.companyEmail} o entrégala en persona.` : `Return the signed copy by email to ${args.companyEmail} or deliver it in person.`)
    : (spanish ? "Devuelve la copia firmada directamente a la empresa de limpieza por correo electrónico o en persona." : "Return the signed copy directly to the cleaning company by email or in person.");
  const intro = spanish
    ? `${args.companyName} te envió un acuerdo de servicio para revisar. SCRUB entrega el acuerdo y registra tu confirmación, pero no ofrece firma electrónica.`
    : `${args.companyName} sent you a service agreement to review. SCRUB delivers the agreement and records your acknowledgment, but does not provide electronic signing.`;
  const instructions = spanish
    ? `Revisa el acuerdo, imprímelo, fírmalo y devuelve la copia firmada. ${contact}`
    : `Review the agreement, print it, sign it, and return the signed copy. ${contact}`;
  const fallback = spanish ? "Si el botón no funciona, abre este enlace:" : "If the button does not work, open this link:";
  const cta = spanish ? "Revisar acuerdo" : "Review Agreement";
  return {
    subject: spanish ? `Acuerdo de servicio de ${args.companyName}` : `Service agreement from ${args.companyName}`,
    html: `
      <div style="margin:0; padding:0; background:#f3f4f6;">
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; max-width:640px; margin:0 auto; padding:32px 16px;">
          <div style="background:#fff; border:1px solid #e5e7eb; border-radius:12px; overflow:hidden;">
            <div style="padding:28px;">
              <img src="${escapeHtml(logoUrl)}" alt="" width="44" height="44" style="border-radius:10px; object-fit:cover; margin-bottom:16px;" />
              <h1 style="margin:0 0 8px; color:#111827; font-size:22px;">${escapeHtml(args.agreement.title)}</h1>
              <p style="margin:0 0 16px; color:#6b7280; font-size:14px;">${escapeHtml(args.companyName)}</p>
              <p style="color:#374151; font-size:15px; line-height:1.7;">${escapeHtml(intro)}</p>
              <p style="color:#374151; font-size:15px; line-height:1.7;"><strong>${spanish ? "Firma fuera de SCRUB:" : "Sign outside SCRUB:"}</strong> ${escapeHtml(instructions)}</p>
              <div style="border:1px solid #e5e7eb; border-radius:10px; padding:18px; background:#fafafa; margin:22px 0;">
                <table style="width:100%; border-collapse:collapse;">
                  ${detailRow(spanish ? "Dirección" : "Address", args.agreement.propertyAddress)}
                  ${detailRow(spanish ? "Frecuencia" : "Service frequency", args.agreement.serviceFrequencyLabel)}
                  ${detailRow(spanish ? "Precio" : "Price", args.agreement.priceSummary)}
                  ${detailRow(spanish ? "Facturación" : "Billing schedule", args.agreement.billingSchedule)}
                  ${detailRow(spanish ? "Fecha de inicio" : "Start date", args.agreement.effectiveStartDate)}
                </table>
              </div>
              ${args.agreement.committedAddOns?.length ? `
                <div style="margin:0 0 22px;">
                  <p style="margin:0 0 8px; color:#111827; font-size:14px; font-weight:700;">${spanish ? "Servicios adicionales incluidos" : "Committed add-ons"}</p>
                  <table style="width:100%; border-collapse:collapse;">
                    ${args.agreement.committedAddOns.map((line) => detailRow(
                      line.name,
                      `${line.quantity ? `${line.quantity} ${line.unitLabel ?? "units"} · ` : ""}${new Intl.NumberFormat(spanish ? "es-US" : "en-US", { style: "currency", currency: "USD" }).format(line.lineTotalCents / 100)} · ${line.billingCadence === "monthly" ? (spanish ? "Mensual" : "Monthly") : (spanish ? "Una vez" : "One-time")}`
                    )).join("")}
                  </table>
                </div>
              ` : ""}
              <p style="text-align:center; margin:28px 0;"><a href="${escapeHtml(args.viewUrl)}" style="background:#111827; color:#fff; padding:13px 22px; border-radius:7px; text-decoration:none; display:inline-block; font-size:15px; font-weight:700;">${cta}</a></p>
              <p style="color:#6b7280; font-size:12px; line-height:1.6; overflow-wrap:anywhere;">${fallback}<br /><a href="${escapeHtml(args.viewUrl)}">${escapeHtml(args.viewUrl)}</a></p>
            </div>
          </div>
        </div>
      </div>`,
    text: `${intro}\n\n${instructions}\n\n${cta}: ${args.viewUrl}\n\n${fallback}\n${args.viewUrl}`,
  };
}

export async function sendServiceAgreementEmail(
  args: ServiceAgreementEmailArgs
): Promise<{ accepted: boolean; providerMessageId?: string }> {
  const resend = getResendClient();
  try {
    const rendered = renderServiceAgreementEmail(args);
    const { data, error } = await resend.emails.send({
      ...getOperationalEmailHeaders({ companyName: args.companyName, replyTo: args.replyTo }),
      to: args.email,
      ...rendered,
    });

    if (error) {
      console.error("[email] Failed to send service agreement email:", error);
      return { accepted: false };
    }
    return { accepted: true, providerMessageId: data?.id };
  } catch (err) {
    console.error("[email] Error sending service agreement email:", err);
    return { accepted: false };
  }
}

export type InvoiceEmailArgs = {
  recipientEmail: string; clientName: string; companyName: string; viewUrl: string; replyTo?: string;
  invoice: { invoiceNumber: string; title: string; dueDate: string; invoiceType?: "commercial" | "job" | "recurring"; baseSubtotalCents: number; addOnSubtotalCents: number; totalCents: number; addOnLineItems: Array<{ name: string; quantity?: number; unitLabel?: string; lineTotalCents: number }> };
};

export function renderInvoiceEmail(args: InvoiceEmailArgs) {
  if (args.invoice.invoiceType === "job" && args.viewUrl.includes("/invoice.html#")) {
    const total = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(args.invoice.totalCents / 100);
    const subject = `${cleanHeaderValue(args.companyName)} · Invoice / Factura ${cleanHeaderValue(args.invoice.invoiceNumber)}`;
    const due = `Total: ${total} USD · Due / Vence: ${args.invoice.dueDate}`;
    const privacy = "This private link opens one invoice without a login. Please do not forward it.";
    const spanish = "Este enlace privado abre una factura sin iniciar sesión. No lo reenvíes.";
    return {
      subject,
      text: [subject, due, privacy, spanish, args.viewUrl].join("\n"),
      html: `<div style="font-family:Arial,sans-serif;max-width:540px;margin:auto;color:#162e32"><h2>${escapeHtml(subject)}</h2><p>${escapeHtml(due)}</p>
        <p style="margin:28px 0"><a href="${escapeHtml(args.viewUrl)}" style="background:#056956;color:white;padding:14px;border-radius:10px;text-decoration:none">View invoice / Ver factura</a></p>
        <p>${privacy}</p><p lang="es">${spanish}</p><small>Powered by SCRUB</small></div>`,
    };
  }
  const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const lines = args.invoice.addOnLineItems.map((line) => detailRow(line.name, `${line.quantity ? `${line.quantity} ${line.unitLabel ?? "units"} · ` : ""}${money(line.lineTotalCents)}`)).join("");
  return { subject: `Invoice ${args.invoice.invoiceNumber} from ${args.companyName}`, html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;padding:24px"><h1>${escapeHtml(args.invoice.title)}</h1><p>Hello ${escapeHtml(args.clientName)},</p><p>${escapeHtml(args.companyName)} sent invoice ${escapeHtml(args.invoice.invoiceNumber)}, due ${escapeHtml(args.invoice.dueDate)}.</p><table style="width:100%;border-collapse:collapse">${detailRow("Base service", money(args.invoice.baseSubtotalCents))}${lines}${detailRow("Add-on subtotal", money(args.invoice.addOnSubtotalCents))}${detailRow("Total", money(args.invoice.totalCents))}</table><p style="margin:24px 0"><a href="${escapeHtml(args.viewUrl)}" style="background:#111827;color:#fff;padding:12px 20px;border-radius:7px;text-decoration:none">${args.invoice.invoiceType === "job" ? "View invoice" : "View and pay invoice"}</a></p></div>`, text: `Invoice ${args.invoice.invoiceNumber}\nBase service: ${money(args.invoice.baseSubtotalCents)}\nAdd-ons: ${money(args.invoice.addOnSubtotalCents)}\nTotal: ${money(args.invoice.totalCents)}\n${args.viewUrl}` };
}

export async function deliverInvoiceEmail(args: InvoiceEmailArgs): Promise<OperationalEmailOutcome> {
  let providerStarted = false;
  try {
    const client = getResendClient();
    const payload = { ...getOperationalEmailHeaders({ companyName: args.companyName, replyTo: args.replyTo }), to: args.recipientEmail, ...renderInvoiceEmail(args) };
    providerStarted = true;
    return operationalEmailResult(await client.emails.send(payload));
  } catch {
    return providerStarted ? { status: "unknown", category: "provider_uncertain" } : { status: "failed", category: "configuration" };
  }
}
export async function sendInvoiceEmail(args: InvoiceEmailArgs): Promise<boolean> {
  return (await deliverInvoiceEmail(args)).status === "provider_accepted";
}

/**
 * Send a password reset email with a secure reset link.
 * Returns true if sent successfully, false otherwise.
 */
export async function sendPasswordResetEmail(
  email: string,
  token: string
): Promise<boolean> {
  const resend = getResendClient();
  const resetLink = `${getAppUrl()}/reset-password/${token}`;

  try {
    const { error } = await resend.emails.send({
      ...getPlatformEmailHeaders(),
      to: email,
      subject: "Reset your SCRUB password",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${getAppUrl()}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">Reset your password</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">You requested a password reset for your SCRUB account. Click the button below to set a new password:</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(resetLink)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Reset Password
            </a>
          </p>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">This link expires in 1 hour. If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send password reset email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending password reset email:", err);
    return false;
  }
}

export async function sendClientPasswordResetEmail(email: string, token: string): Promise<boolean> {
  const resend = getResendClient();
  const resetLink = `${getAppUrl()}/client/reset-password/${token}`;
  try {
    const { error } = await resend.emails.send({
      ...getPlatformEmailHeaders(),
      to: email,
      subject: "Reset your SCRUB Client Portal password",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <h2 style="text-align: center; color: #111;">Reset your Client Portal password</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">Use the secure link below to reset the password for your SCRUB Client Portal access.</p>
          <p style="text-align: center; margin: 28px 0;"><a href="${escapeHtml(resetLink)}" style="background-color: #111; color: #fff; padding: 12px 18px; border-radius: 6px; text-decoration: none;">Reset Client Portal Password</a></p>
          <p style="color: #9ca3af; font-size: 13px;">This link expires in 1 hour. If you did not request it, you can safely ignore this email.</p>
        </div>`,
    });
    if (error) {
      console.error("[email] Failed to send client password reset email");
      return false;
    }
    return true;
  } catch {
    console.error("[email] Error sending client password reset email");
    return false;
  }
}

/**
 * Send an invite email for cleaner/maintenance onboarding.
 * Returns true if sent successfully, false otherwise.
 */
/**
 * Send a "job assigned" email to a cleaner.
 */
export async function deliverJobAssignedEmail(
  email: string,
  propertyName: string,
  scheduledDate: string,
  startTime?: string,
  identity: OperationalEmailIdentity = { companyName: "Your Cleaning Company" }
): Promise<OperationalEmailOutcome> {
  let providerStarted = false;
  try {
    const resend = getResendClient();
    const appUrl = getAppUrl();
    const timeInfo = startTime ? ` at ${startTime}` : "";
    const payload = {
      ...getOperationalEmailHeaders(identity),
      to: email,
      subject: "New Cleaning Job Assigned",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${appUrl}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">New Cleaning Job Assigned</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">You've been assigned a new cleaning job:</p>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Property</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(propertyName)}</td></tr>
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Date</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(scheduledDate)}${escapeHtml(timeInfo)}</td></tr>
          </table>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(appUrl)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Open SCRUB
            </a>
          </p>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">Log in to SCRUB to view job details and get started.</p>
        </div>
      `,
    };
    providerStarted = true;
    return operationalEmailResult(await resend.emails.send(payload));
  } catch {
    return providerStarted ? { status: "unknown", category: "provider_uncertain" }
      : { status: "failed", category: "configuration" };
  }
}

/**
 * Send a "job completed" email to the owner.
 */
export async function deliverJobCompletedEmail(
  email: string,
  propertyName: string,
  cleanerName: string,
  completedAt: number,
  identity: OperationalEmailIdentity = { companyName: "Your Cleaning Company" }
): Promise<OperationalEmailOutcome> {
  let providerStarted = false;
  try {
    const resend = getResendClient();
    const appUrl = getAppUrl();
    const completionTime = new Date(completedAt).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const payload = {
      ...getOperationalEmailHeaders(identity),
      to: email,
      subject: "Cleaning Job Completed",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${appUrl}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">Cleaning Job Completed</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">A cleaning job has been completed and is ready for your review.</p>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Property</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(propertyName)}</td></tr>
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Cleaner</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(cleanerName)}</td></tr>
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Completed</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(completionTime)}</td></tr>
          </table>
          <p style="color: #374151; font-size: 14px; line-height: 1.6;">Photos and checklist details are available in SCRUB.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(appUrl)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Review in SCRUB
            </a>
          </p>
        </div>
      `,
    };
    providerStarted = true;
    return operationalEmailResult(await resend.emails.send(payload));
  } catch {
    return providerStarted ? { status: "unknown", category: "provider_uncertain" }
      : { status: "failed", category: "configuration" };
  }
}

/**
 * Send a "job approved" email to the cleaner.
 */
export async function deliverJobApprovedEmail(
  email: string,
  propertyName: string,
  identity: OperationalEmailIdentity = { companyName: "Your Cleaning Company" }
): Promise<OperationalEmailOutcome> {
  let providerStarted = false;
  try {
    const resend = getResendClient();
    const appUrl = getAppUrl();
    const payload = {
      ...getOperationalEmailHeaders(identity),
      to: email,
      subject: "Cleaning Job Approved",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${appUrl}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">Cleaning Job Approved</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">Great work! Your cleaning job at <strong>${escapeHtml(propertyName)}</strong> has been reviewed and approved by the owner.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(appUrl)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Open SCRUB
            </a>
          </p>
        </div>
      `,
    };
    providerStarted = true;
    return operationalEmailResult(await resend.emails.send(payload));
  } catch {
    return providerStarted ? { status: "unknown", category: "provider_uncertain" }
      : { status: "failed", category: "configuration" };
  }
}

/**
 * Send a "connect to Stripe" invite email to a cleaner on behalf of the owner.
 */
export async function sendStripeConnectInviteEmail(
  email: string,
  ownerName?: string
): Promise<boolean> {
  const resend = getResendClient();
  const appUrl = getAppUrl();

  const from = ownerName ? `Your employer (${ownerName})` : "Your employer";

  try {
    const { error } = await resend.emails.send({
      ...getPlatformEmailHeaders(),
      to: email,
      subject: "Connect Stripe to receive payments via SCRUB",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${appUrl}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">Connect Stripe to Get Paid</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">${escapeHtml(from)} wants to pay you for jobs through SCRUB. To receive payments, connect your Stripe account:</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(appUrl)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Open SCRUB &amp; Connect Stripe
            </a>
          </p>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">Log in to SCRUB and go to Settings &rarr; Get Paid to connect your Stripe account.</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send Stripe connect invite:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending Stripe connect invite:", err);
    return false;
  }
}

const SUPPORT_DESTINATION_EMAIL =
  process.env.SUPPORT_DESTINATION_EMAIL || "scrubadubsolutionsllc@gmail.com";

/**
 * Send a support/contact form message via Resend.
 * Delivers to the support destination mailbox.
 */
export async function sendSupportEmail(
  name: string,
  email: string,
  subject: string,
  message: string
): Promise<boolean> {
  const resend = getResendClient();

  try {
    const { error } = await resend.emails.send({
      ...getPlatformEmailHeaders(),
      to: SUPPORT_DESTINATION_EMAIL,
      replyTo: email,
      subject: `[Contact Form] ${subject}`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <h2 style="color: #111; font-size: 22px; margin: 0 0 16px;">New Contact Form Submission</h2>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Name</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(name)}</td></tr>
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Email</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(email)}</td></tr>
            <tr><td style="color: #6b7280; font-size: 14px; padding: 6px 0;">Subject</td><td style="color: #111; font-size: 14px; padding: 6px 0; text-align: right; font-weight: 500;">${escapeHtml(subject)}</td></tr>
          </table>
          <div style="background: #f9fafb; border-radius: 8px; padding: 16px; margin: 16px 0;">
            <p style="color: #374151; font-size: 15px; line-height: 1.6; margin: 0; white-space: pre-wrap;">${escapeHtml(message)}</p>
          </div>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">Reply directly to this email to respond to ${escapeHtml(name)} at ${escapeHtml(email)}.</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send support email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending support email:", err);
    return false;
  }
}

/**
 * Send an affiliate program invite email.
 * Separate from the employee invite — different subject, copy, and expiry note.
 * Returns true if sent successfully, false otherwise.
 */
export async function sendAffiliateInviteEmail(
  email: string,
  inviteToken: string,
  name?: string
): Promise<boolean> {
  const resend = getResendClient();
  const inviteLink = `${getAppUrl()}/invite/${inviteToken}`;

  const greeting = name ? `Hi ${name}, you've` : "You've";

  try {
    const { error } = await resend.emails.send({
      ...getPlatformEmailHeaders(),
      to: email,
      subject: "You've been invited to the SCRUB Affiliate Program",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${getAppUrl()}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">SCRUB Affiliate Program</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">${escapeHtml(greeting)} been invited to join the SCRUB Affiliate Program. Set up your affiliate account to start earning referral commissions.</p>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">No subscription or payment required.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(inviteLink)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Accept Invite
            </a>
          </p>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">This link expires in 7 days. If you weren't expecting this invite, you can safely ignore this email.</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send affiliate invite email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending affiliate invite email:", err);
    return false;
  }
}

/**
 * Send a partner connection invite email.
 * Notifies an existing owner that another company wants to connect.
 */
export async function sendPartnerInviteEmail(
  email: string,
  fromCompanyName: string,
  replyTo?: string
): Promise<boolean> {
  const resend = getResendClient();
  const appUrl = getAppUrl();

  try {
    const { error } = await resend.emails.send({
      ...getOperationalEmailHeaders({ companyName: fromCompanyName, replyTo }),
      to: email,
      subject: `${fromCompanyName} wants to connect on SCRUB`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${appUrl}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">Partner Connection Request</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;"><strong>${escapeHtml(fromCompanyName)}</strong> wants to connect with you on SCRUB for job sharing. Log in to accept or decline the request.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(`${appUrl}/partners`)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              View Request
            </a>
          </p>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">If you weren't expecting this, you can safely ignore this email.</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send partner invite email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending partner invite email:", err);
    return false;
  }
}

export type PartnerSharedJobEmailArgs = {
  email: string;
  fromCompanyName: string;
  toCompanyName: string;
  propertyName: string;
  serviceType: string;
  scheduledDate: string;
  startTime?: string;
  durationMinutes: number;
  notes?: string;
  copiedJobId: string;
  timezone: string;
  language?: "en" | "es";
  replyTo?: string;
};

function formatSharedJobTime(startTime: string | undefined, durationMinutes: number): string | undefined {
  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) return undefined;
  const [hours, minutes] = startTime.split(":").map(Number);
  if (hours > 23 || minutes > 59) return undefined;
  const end = hours * 60 + minutes + durationMinutes;
  const endHours = Math.floor(end / 60) % 24;
  const endMinutes = end % 60;
  return `${startTime}–${String(endHours).padStart(2, "0")}:${String(endMinutes).padStart(2, "0")}`;
}

export function renderPartnerSharedJobEmail(args: PartnerSharedJobEmailArgs) {
  const appUrl = getAppUrl();
  const fromCompanyName = escapeHtml(args.fromCompanyName);
  const toCompanyName = escapeHtml(args.toCompanyName);
  const propertyName = escapeHtml(args.propertyName);
  const serviceType = escapeHtml(args.serviceType.replace(/_/g, " "));
  const scheduledDate = escapeHtml(args.scheduledDate);
  const timezone = escapeHtml(args.timezone);
  const time = formatSharedJobTime(args.startTime, args.durationMinutes);
  const notes = args.notes?.trim() ? escapeHtml(args.notes.trim()) : undefined;
  const jobUrl = `${appUrl}/jobs/${encodeURIComponent(args.copiedJobId)}`;
  const spanish = args.language === "es";
  const safeSubjectCompany = args.fromCompanyName.replace(/[\r\n]+/g, " ").trim();
  const safeSubjectProperty = args.propertyName.replace(/[\r\n]+/g, " ").trim();
  const fallbackLabel = spanish
    ? "Si el botón no funciona, abre este enlace:"
    : "If the button does not work, open this link:";
  const text = spanish
    ? `${safeSubjectCompany} compartió un trabajo con ${args.toCompanyName}.\n\nUbicación: ${args.propertyName}\nServicio: ${args.serviceType.replace(/_/g, " ")}\nFecha: ${args.scheduledDate}${time ? `\nHora: ${time} (${args.timezone})` : ""}${args.notes?.trim() ? `\nNotas del trabajo: ${args.notes.trim()}` : ""}\n\nRespuesta requerida\nRevisar trabajo compartido: ${jobUrl}\n\n${fallbackLabel}\n${jobUrl}`
    : `${safeSubjectCompany} shared a job with ${args.toCompanyName}.\n\nLocation: ${args.propertyName}\nService: ${args.serviceType.replace(/_/g, " ")}\nDate: ${args.scheduledDate}${time ? `\nTime: ${time} (${args.timezone})` : ""}${args.notes?.trim() ? `\nJob notes: ${args.notes.trim()}` : ""}\n\nResponse required\nReview Shared Job: ${jobUrl}\n\n${fallbackLabel}\n${jobUrl}`;

  return {
    subject: spanish
      ? `Nuevo trabajo compartido de ${safeSubjectCompany} — ${safeSubjectProperty}`
      : `New shared job from ${safeSubjectCompany} — ${safeSubjectProperty}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px 12px; color: #111827;">
        <div style="text-align: center; margin-bottom: 24px;"><img src="${escapeHtml(`${appUrl}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" /></div>
        <h2 style="font-size: 22px; line-height: 1.3; margin: 0 0 16px; text-align: center;">${spanish ? `${fromCompanyName} compartió un trabajo con tu empresa` : `${fromCompanyName} shared a job with your company`}</h2>
        <p style="font-size: 15px; line-height: 1.6; color: #374151;">${spanish ? `${toCompanyName} recibió un trabajo compartido de ${serviceType} en <strong>${propertyName}</strong>. Revisa los detalles y acepta o rechaza el trabajo en SCRUB.` : `${toCompanyName} received a shared ${serviceType} job at <strong>${propertyName}</strong>. Review the details and accept or decline the job in SCRUB.`}</p>
        <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 14px; line-height: 1.7;">
          <div><strong>Location:</strong> ${propertyName}</div>
          <div><strong>Service:</strong> ${serviceType}</div>
          <div><strong>Date:</strong> ${scheduledDate}</div>
          ${time ? `<div><strong>Time:</strong> ${escapeHtml(time)} (${timezone})</div>` : ""}
          ${notes ? `<div style="margin-top: 8px;"><strong>Job notes:</strong><br />${notes.replace(/\r?\n/g, "<br />")}</div>` : ""}
        </div>
        <p style="font-size: 14px; font-weight: 600; color: #991b1b;">${spanish ? "Respuesta requerida" : "Response required"}</p>
        <p style="text-align: center; margin: 28px 0;"><a href="${escapeHtml(jobUrl)}" style="background-color: #111; color: #fff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 600;">${spanish ? "Revisar trabajo compartido" : "Review Shared Job"}</a></p>
        <p style="color: #6b7280; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere;">${fallbackLabel}<br /><a href="${escapeHtml(jobUrl)}" style="color: #374151;">${escapeHtml(jobUrl)}</a></p>
        <p style="text-align: center; color: #9ca3af; font-size: 12px;">Powered by SCRUB</p>
      </div>`,
    text,
  };
}

export async function sendPartnerSharedJobEmail(args: PartnerSharedJobEmailArgs): Promise<boolean> {
  try {
    const resend = getResendClient();
    const rendered = renderPartnerSharedJobEmail(args);
    const { error } = await resend.emails.send({
      ...getOperationalEmailHeaders({ companyName: args.fromCompanyName, replyTo: args.replyTo }),
      to: args.email,
      ...rendered,
    });
    if (error) {
      console.error("[email] Failed to send partner shared-job email");
      return false;
    }
    return true;
  } catch (error) {
    console.error("[email] Error sending partner shared-job email", error instanceof Error ? error.message : "Unknown error");
    return false;
  }
}

export async function sendInviteEmail(
  email: string,
  inviteToken: string,
  inviterName?: string
): Promise<boolean> {
  const resend = getResendClient();
  const inviteLink = `${getAppUrl()}/invite/${inviteToken}`;

  const invitedBy = inviterName ? ` by ${inviterName}` : "";

  try {
    const { error } = await resend.emails.send({
      ...getPlatformEmailHeaders(),
      to: email,
      subject: "You've been invited to SCRUB",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${getAppUrl()}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">You've been invited to SCRUB</h2>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">You've been invited${escapeHtml(invitedBy)} to join a team on SCRUB. Click the button below to set up your account:</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(inviteLink)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              Accept Invite
            </a>
          </p>
          <p style="color: #9ca3af; font-size: 13px; line-height: 1.5;">This link expires in 72 hours. If you weren't expecting this invite, you can safely ignore this email.</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send invite email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending invite email:", err);
    return false;
  }
}

export async function sendClientInviteEmail(
  email: string,
  inviteToken: string,
  name?: string,
  identity: OperationalEmailIdentity = { companyName: "Your Cleaning Company" },
  locale: "en" | "es" = "en",
): Promise<boolean> {
  const resend = getResendClient();
  const inviteLink = `${getAppUrl()}/client/accept-invite/${inviteToken}`;
  const spanish = locale === "es";
  const greeting = `${spanish ? "Hola" : "Hi"}${name ? ` ${name}` : ""},`;

  try {
    const { error } = await resend.emails.send({
      ...getOperationalEmailHeaders(identity),
      to: email,
      subject: spanish ? `Acceso al Portal del Cliente de ${identity.companyName}` : `Client Portal access from ${identity.companyName}`,
      html: `
        <div lang="${locale}" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 0;">
          <div style="text-align: center; margin-bottom: 24px;">
            <img src="${escapeHtml(`${getAppUrl()}/logo-icon.png`)}" alt="SCRUB" width="48" height="48" style="border-radius: 8px;" />
          </div>
          <h2 style="text-align: center; color: #111; font-size: 22px; margin: 0 0 16px;">${escapeHtml(identity.companyName)}</h2>
          <p>${escapeHtml(greeting)}</p>
          <p style="color: #374151; font-size: 15px; line-height: 1.6;">${spanish ? "Tu empresa de limpieza te invita a consultar tus documentos de servicio en el Portal del Cliente. Abre la invitación para crear tu contraseña o usar la que ya tienes." : "Your cleaning company invited you to view your service documents in the Client Portal. Open the invitation to create a password or use your existing password."}</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${escapeHtml(inviteLink)}" style="background-color: #111; color: #ffffff; padding: 12px 18px; border-radius: 6px; text-decoration: none; display: inline-block; font-size: 15px; font-weight: 500;">
              ${spanish ? "Abrir invitación" : "Open invitation"}
            </a>
          </p>
          <p style="color: #6b7280; font-size: 13px; line-height: 1.5;">${spanish ? "El enlace vence en 72 horas. Si no esperabas esta invitación, puedes ignorar el correo." : "This link expires in 72 hours. If you weren't expecting this invitation, you can ignore this email."}</p>
        </div>
      `,
    });

    if (error) {
      console.error("[email] Failed to send client invite email:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[email] Error sending client invite email:", err);
    return false;
  }
}

// Boolean compatibility wrappers for existing non-ledger callers and template tests.
export async function sendJobAssignedEmail(...args: Parameters<typeof deliverJobAssignedEmail>): Promise<boolean> {
  return (await deliverJobAssignedEmail(...args)).status === "provider_accepted";
}
export async function sendJobCompletedEmail(...args: Parameters<typeof deliverJobCompletedEmail>): Promise<boolean> {
  return (await deliverJobCompletedEmail(...args)).status === "provider_accepted";
}
export async function sendJobApprovedEmail(...args: Parameters<typeof deliverJobApprovedEmail>): Promise<boolean> {
  return (await deliverJobApprovedEmail(...args)).status === "provider_accepted";
}

/** Same verified platform sender; no automatic retry after an ambiguous external call. */
export async function deliverFounderEmail(args: { email: string; subject: string; details: Record<string, string>; idempotencyKey: string }): Promise<OperationalEmailOutcome> {
  try {
    const text = Object.entries(args.details).map(([label, value]) => label + ": " + value).join("\n");
    const html = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;color:#111827;overflow-wrap:anywhere"><h1 style="color:#166534;font-size:24px">' + escapeHtml(args.subject) + '</h1><table style="width:100%;border-collapse:collapse">' + Object.entries(args.details).map(([label, value]) => label === "Admin link" && /^https?:\/\//.test(value) ? `<tr><td colspan="2"><a href="${escapeHtml(value)}" style="color:#166534">Open SCRUB admin</a></td></tr>` : detailRow(label, value)).join("") + '</table></div>';
    return operationalEmailResult(await getResendClient().emails.send({ ...getPlatformEmailHeaders(), to: args.email, subject: args.subject, html, text }, { idempotencyKey: args.idempotencyKey }));
  } catch { return { status: "unknown", category: "provider_uncertain" }; }
}
export async function deliverReviewInvitation(args: {
  payload: {
    from: string;
    to: string;
    replyTo: string;
    subject: string;
    text: string;
    unsubscribeUrl: string;
  };
  idempotencyKey: string;
}): Promise<OperationalEmailOutcome> {
  try {
    const { unsubscribeUrl, ...payload } = args.payload;
    return operationalEmailResult(
      await getResendClient().emails.send(
        {
          ...payload,
          headers: {
            "List-Unsubscribe": "<" + unsubscribeUrl + ">",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        },
        { idempotencyKey: args.idempotencyKey },
      ),
    );
  } catch {
    return { status: "unknown", category: "provider_uncertain" };
  }
}

import { areExternalSideEffectsDisabled } from "./environment";
export function invitationSenderConfig() {
  const from = process.env.RESEND_FROM_EMAIL?.trim()
    .match(/^(?:[^<>\r\n]+<)?([^<>\s]+@[^<>\s]+)>?$/)?.[1]
    ?.toLowerCase();
  const postal = process.env.SCRUB_REVIEW_POSTAL_ADDRESS?.trim(),
    domainId = process.env.SCRUB_REVIEW_RESEND_DOMAIN_ID,
    webhookId = process.env.SCRUB_REVIEW_RESEND_WEBHOOK_ID,
    secret = process.env.SCRUB_REVIEW_RESEND_WEBHOOK_SECRET;
  const app = process.env.APP_URL,
    http = process.env.SCRUB_REVIEW_HTTP_ORIGIN;
  if (
    process.env.SCRUB_REVIEW_SEND_ENABLED !== "true" ||
    process.env.SCRUB_REVIEW_POLICY_VERSION !== "review-invitations-v1" ||
    areExternalSideEffectsDisabled() ||
    !from ||
    !postal ||
    postal.length > 400 ||
    /[\r\n]/.test(postal) ||
    !domainId ||
    !webhookId ||
    !secret ||
    !process.env.RESEND_API_KEY ||
    !app ||
    !http
  )
    throw Error("sender_setup_required");
  const appUrl = new URL(app),
    httpUrl = new URL(http);
  if (
    appUrl.protocol !== "https:" ||
    httpUrl.protocol !== "https:" ||
    appUrl.origin !== app.replace(/\/$/, "") ||
    httpUrl.origin !== http.replace(/\/$/, "")
  )
    throw Error("sender_setup_required");
  return {
    from: "SCRUB <" + from + ">",
    mailbox: from,
    domain: from.split("@")[1],
    postal,
    domainId,
    webhookId,
    app: appUrl.origin,
    http: httpUrl.origin,
  };
}

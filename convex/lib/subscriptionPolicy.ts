import type { Infer } from "convex/values";
import { lifecycleNoticeKind } from "./subscriptionNoticeModel";
/** Billing dates use UTC calendar arithmetic, clamping a month-end to its last day. */
export const DAY = 86_400_000;
export function addMonths(timestamp: number, months: number) {
  const date = new Date(timestamp);
  const day = date.getUTCDate();
  date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.getTime();
}
export function winnerTrialEnd(startSeconds: number) {
  return Math.floor(addMonths((startSeconds + 14 * 86400) * 1000, 6) / 1000);
}
export type BillingSnapshot = {
  subscriptionId: string; customerId: string; status: string; renewing: boolean;
  createdAt: number; plan: string; amount: number; currency: string; interval: "month" | "year";
  intervalCount: number; anchor: number; scheduledEnd?: number; trialEnd?: number; awardedUntil?: number;
  discounts: Array<{ id: string; description: string; start: number; end?: number }>;
};
export type NoticePlan = { kind: "confirmation" | "trial" | "promotion" | "annual" | "trial_24h" | "promotion_24h" | Infer<typeof lifecycleNoticeKind>; targetAt: number; dueAt: number; expiresAt: number };

/** One annual baseline covers CA continuous service and CO's 25–40-day renewal window.
 * For monthly plans select the first renewal whose following term crosses each service anniversary.
 */
export function annualRenewal(snapshot: BillingSnapshot, now: number) {
  const step = snapshot.interval === "year" ? snapshot.intervalCount * 12 : snapshot.intervalCount;
  for (let year = 1; year <= 100; year++) {
    const anniversary = addMonths(snapshot.createdAt, year * 12);
    let index = snapshot.interval === "year" ? 1 : 0;
    while (index < 1200 && addMonths(snapshot.anchor, (index + 1) * step) <= anniversary) index++;
    const renewal = addMonths(snapshot.anchor, index * step);
    if (renewal > snapshot.createdAt && now <= renewal + DAY) return renewal;
  }
  return undefined;
}
export function noticePlans(snapshot: BillingSnapshot, now: number): NoticePlan[] {
  if (!["active", "trialing"].includes(snapshot.status)) return [];
  const result: NoticePlan[] = [];
  const conversion = (kind: "trial" | "promotion", targetAt: number) => {
    // Seven days, with a bounded catch-up window ending three days before expiration.
    if (targetAt > now && (!snapshot.scheduledEnd || targetAt <= snapshot.scheduledEnd)) {
      result.push({ kind, targetAt, dueAt: targetAt - 7 * DAY, expiresAt: targetAt - 3 * DAY });
      result.push({ kind: kind === "trial" ? "trial_24h" : "promotion_24h", targetAt, dueAt: targetAt - DAY, expiresAt: targetAt - 3600000 });
    }
  };
  if (snapshot.awardedUntil) conversion("promotion", snapshot.awardedUntil);
  else {
    if (snapshot.trialEnd) conversion("trial", snapshot.trialEnd);
    for (const discount of snapshot.discounts) if (discount.end && discount.end !== snapshot.trialEnd) conversion("promotion", discount.end);
  }
  const annual = annualRenewal(snapshot, now);
  if (snapshot.renewing && annual !== undefined) result.push({ kind: "annual", targetAt: annual, dueAt: annual - 30 * DAY, expiresAt: annual - 25 * DAY });
  return result;
}
export function snapshotKey(snapshot: BillingSnapshot) {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, canonical(v)])) : value;
  return JSON.stringify(canonical(snapshot));
}
export function noticeKey(subscriptionId: string, kind: string, targetAt: number) { return `${subscriptionId}:${kind}:${targetAt}`; }
export function noticeText(snapshot: BillingSnapshot, kind: NoticePlan["kind"], targetAt: number, appUrl: string, options: { language?: "en" | "es"; companyName?: string; timezone?: string; enforced?: boolean; accessAllowed?: boolean; complimentary?: boolean } = {}) {
  if (!["confirmation", "trial", "promotion", "annual", "trial_24h", "promotion_24h"].includes(kind) || options.language === "es") return localizedNotice(snapshot, kind, targetAt, appUrl, options);
  const date = (time: number) => new Date(time).toISOString().replace("T", " ").replace(".000Z", " UTC");
  const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: snapshot.currency }).format(snapshot.amount / 100);
  const frequency = `every ${snapshot.intervalCount} ${snapshot.interval}${snapshot.intervalCount === 1 ? "" : "s"}`;
  const intro = kind.endsWith("_24h") ? "Your SCRUB entitlement ends in approximately 24 hours" : kind === "confirmation" ? "Your SCRUB subscription confirmation" : kind === "annual" ? "Your SCRUB annual subscription reminder" : "Your SCRUB free or discounted period is ending";
  const lines = [intro, `Plan: ${snapshot.plan}. Regular recurring price: ${amount} ${frequency}.`,
    snapshot.renewing ? "Your subscription renews automatically unless you cancel before the next charge." : "Automatic renewal is canceled. This message does not announce a future renewal."];
  if (snapshot.trialEnd && !snapshot.awardedUntil) lines.push(`Trial ends: ${date(snapshot.trialEnd)}.`);
  if (snapshot.awardedUntil) lines.push(`Winner offer: standard 14-day trial plus six additional calendar months, through ${date(snapshot.awardedUntil)}. Canceling automatic renewal preserves this awarded access.`);
  for (const d of snapshot.discounts) lines.push(`Promotion: ${d.description}; ${d.end ? `ends ${date(d.end)}` : "no fixed expiration reported by Stripe"}.`);
  if (kind === "annual") lines.push(`Upcoming renewal: ${date(targetAt)}. The following term is ${frequency}.`);
  if (["promotion", "promotion_24h"].includes(kind) && !snapshot.awardedUntil) lines.push(`The discounted period ends ${date(targetAt)}; regular pricing resumes on subsequent applicable billing. This expiration is not a promised first-charge date.`);
  if (snapshot.awardedUntil && snapshot.renewing) lines.push(`Scheduled first regular-price billing: ${date(snapshot.awardedUntil)}; credits or taxes may change the invoice total.`);
  if (!snapshot.awardedUntil && snapshot.trialEnd && snapshot.discounts.length === 0 && snapshot.renewing) lines.push(`Scheduled paid billing begins after the free period on ${date(snapshot.trialEnd)}; credits or taxes may change the invoice total.`);
  if (kind !== "confirmation" && !snapshot.renewing) lines.push("This entitlement ends without automatic paid conversion. No renewal charge is announced by this reminder.");
  lines.push(`Authenticated billing recovery: ${appUrl}/billing/recovery.`, "This subscription notice confirms billing terms or access eligibility, not that a payment has settled.");
  if (options.companyName) lines.unshift(options.companyName);
  lines.push(`Cancel online: sign in at ${appUrl}/login, then use Cancel automatic renewal in Settings > Billing. Settings > Billing > Manage Billing provides other subscription management. Access continues through the scheduled subscription end.`,
    "If account setup is unfinished, complete the setup link returned by Checkout; contact scrubadubsolutionsllc@gmail.com for help.",
    "Support: scrubadubsolutionsllc@gmail.com. Keep this confirmation for your records.");
  return { subject: intro, text: lines.join("\n\n") };
}

function localizedNotice(snapshot: BillingSnapshot, kind: NoticePlan["kind"], targetAt: number, appUrl: string, options: { language?: "en" | "es"; companyName?: string; timezone?: string; enforced?: boolean; accessAllowed?: boolean; complimentary?: boolean }) {
  const es = options.language === "es";
  let zone = options.timezone ?? "UTC";
  try { new Intl.DateTimeFormat("en", { timeZone: zone }).format(); } catch { zone = "UTC"; }
  const date = (at: number) => new Intl.DateTimeFormat(es ? "es-US" : "en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(at) + " (" + zone + ")";
  const subjects: Record<string, [string, string]> = {
    payment_failed: ["Your SCRUB payment needs attention", "Tu pago de SCRUB necesita atención"],
    grace_reminder: ["Your SCRUB grace deadline is approaching", "Se acerca el fin del período de gracia de SCRUB"],
    restricted: ["New SCRUB operations are unavailable", "Las nuevas operaciones de SCRUB no están disponibles"],
    cancellation_scheduled: ["SCRUB cancellation is scheduled", "La cancelación de SCRUB está programada"],
    cancellation_reminder: ["Your scheduled SCRUB access end is approaching", "Se acerca el fin programado de tu acceso a SCRUB"],
    access_ended: ["Your SCRUB operational access has ended", "Tu acceso operativo a SCRUB ha terminado"],
    cancellation_reversed: ["SCRUB automatic renewal has resumed", "Se reanudó la renovación automática de SCRUB"],
    payment_recovered: ["Your SCRUB subscription access is available", "Tu acceso a la suscripción de SCRUB está disponible"],
    reactivated: ["Your SCRUB subscription is reactivated", "Tu suscripción de SCRUB se ha reactivado"],
    confirmation: ["Your SCRUB subscription confirmation", "Confirmación de tu suscripción de SCRUB"],
    annual: ["Your SCRUB annual subscription reminder", "Recordatorio anual de tu suscripción de SCRUB"],
  };
  const subject = (subjects[kind] ?? ["Your SCRUB entitlement is ending", kind.endsWith("_24h") ? "Tu período de SCRUB termina en aproximadamente 24 horas" : "Tu período gratuito o promocional de SCRUB está por terminar"])[es ? 1 : 0];
  const lines = [options.companyName ?? "SCRUB", subject];
  const choose = (en: string, spanish: string) => lines.push(es ? spanish : en);
  if (["payment_failed", "grace_reminder", "restricted"].includes(kind)) {
    choose("A verified payment failure started this billing episode. Repeated retries do not restart its 72-hour grace period.", "Un fallo de pago verificado inició este episodio. Los reintentos no reinician el período de gracia de 72 horas.");
    choose("Verified grace deadline: " + date(targetAt + 3 * DAY) + ".", "Fin verificado del período de gracia: " + date(targetAt + 3 * DAY) + ".");
    if (kind !== "restricted") choose(options.enforced ? "New operational work becomes unavailable at that deadline if eligibility has not recovered." : "Strict operational restrictions are not currently enabled. This message does not claim your operational access has been suspended.", options.enforced ? "Las nuevas operaciones dejarán de estar disponibles en ese momento si no se recupera la elegibilidad." : "Las restricciones operativas estrictas no están habilitadas actualmente. Este mensaje no afirma que tu acceso operativo esté suspendido.");
  }
  if (options.complimentary && kind === "cancellation_scheduled") choose("Automatic renewal is canceled. Your current complimentary access remains available; this cancellation does not end that entitlement.", "La renovación automática está cancelada. Tu acceso de cortesía actual sigue disponible; esta cancelación no termina ese beneficio.");
  else if (["cancellation_scheduled", "cancellation_reminder"].includes(kind)) choose("Automatic renewal is canceled. Access is scheduled to end on " + date(targetAt) + "; cancellation is not immediate.", "La renovación automática está cancelada. El acceso está programado para terminar el " + date(targetAt) + "; la cancelación no es inmediata.");
  if (kind === "cancellation_reversed") choose("The scheduled cancellation has been reversed. Automatic renewal is enabled under your current billing terms.", "La cancelación programada se revirtió. La renovación automática está habilitada según tus condiciones actuales.");
  if (kind === "access_ended") choose("Verified access end: " + date(targetAt) + ".", "Fin verificado del acceso: " + date(targetAt) + ".");
  if (["restricted", "access_ended"].includes(kind)) choose("New operational work is unavailable. Existing business records remain associated with your account. Authorized history, eligible existing work and legitimate financial obligations remain supported. Public microsites are unavailable while their saved configuration is preserved.", "Las nuevas operaciones no están disponibles. Los registros existentes siguen asociados a tu cuenta. Se mantienen el historial autorizado, el trabajo existente elegible y las obligaciones financieras legítimas. Los micrositios públicos no están disponibles y su configuración se conserva.");
  if (["payment_recovered", "reactivated"].includes(kind)) choose("Authoritative subscription eligibility now permits access. Your existing business records remain associated with your account. Review suspended calendars and recurring schedules, including missed turnovers. Missed jobs are not automatically backfilled. This confirms access eligibility, not payment settlement.", "La elegibilidad verificada de la suscripción permite el acceso. Tus registros existentes siguen asociados a tu cuenta. Revisa los calendarios y las programaciones recurrentes suspendidos, incluidos los cambios de huéspedes pendientes. No se generan automáticamente trabajos omitidos. Esto confirma la elegibilidad de acceso, no la liquidación del pago.");
  if (["confirmation", "annual", "trial", "promotion", "trial_24h", "promotion_24h"].includes(kind)) {
    const amount = new Intl.NumberFormat(es ? "es-US" : "en-US", { style: "currency", currency: snapshot.currency }).format(snapshot.amount / 100);
    choose("Plan: " + snapshot.plan + ". Regular price: " + amount + " every " + snapshot.intervalCount + " " + snapshot.interval + ".", "Plan: " + snapshot.plan + ". Precio regular: " + amount + " cada " + snapshot.intervalCount + (snapshot.interval === "year" ? " año(s)." : " mes(es)."));
    const deadline = targetAt || snapshot.awardedUntil || snapshot.trialEnd;
    if (deadline) choose("Relevant date: " + date(deadline) + ".", "Fecha correspondiente: " + date(deadline) + ".");
    if (snapshot.awardedUntil) choose("Winner offer: 14-day standard trial plus six additional calendar months through " + date(snapshot.awardedUntil) + ".", "Oferta de ganador: prueba estándar de 14 días más seis meses calendario adicionales hasta el " + date(snapshot.awardedUntil) + ".");
    for (const discount of snapshot.discounts) choose("Promotion: " + discount.description + (discount.end ? "; ends " + date(discount.end) : "") + ".", "Promoción: " + discount.description + (discount.end ? "; termina el " + date(discount.end) : "") + ".");
    choose(snapshot.renewing ? "Automatic paid renewal follows your current terms. Credits and taxes may change the invoice total; a discount expiration does not establish the first positive charge date." : "This entitlement ends without automatic paid renewal. No future renewal charge is announced.", snapshot.renewing ? "La renovación de pago automática sigue tus condiciones actuales. Los créditos e impuestos pueden cambiar el total; el fin de un descuento no determina la fecha del primer cargo positivo." : "Este período termina sin renovación de pago automática. No se anuncia un cargo de renovación futuro.");
    choose("This confirms subscription terms, not payment settlement.", "Esto confirma las condiciones de la suscripción, no la liquidación del pago.");
  }
  choose("Sign in securely to review billing and recovery: " + appUrl + "/billing/recovery", "Inicia sesión de forma segura para revisar la facturación y recuperación: " + appUrl + "/billing/recovery");
  choose("Support: scrubadubsolutionsllc@gmail.com.", "Soporte: scrubadubsolutionsllc@gmail.com.");
  return { subject, text: lines.join("\n\n") };
}

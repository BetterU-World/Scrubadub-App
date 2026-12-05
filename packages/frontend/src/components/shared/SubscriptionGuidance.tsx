import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import type { OwnerGuidance } from "../../../../../convex/lib/subscriptionGuidance";
import { RestrictedWorkspaceNotice } from "./RestrictedWorkspace";

/** Current verified access, not a payment receipt or an assertion that every missed job will resume. */
export function RestorationGuidance() {
  const { user } = useAuth(); const { t } = useTranslation();
  if (user?.role !== "owner") return null;
  return <section role="status" aria-live="polite" aria-atomic="true" className="mb-5 min-w-0 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
    <h2 className="font-semibold">{t("subscriptionGuidance.restoredTitle")}</h2>
    <p className="mt-2">{t("subscriptionGuidance.records")}</p>
    <p className="mt-2">{t("subscriptionGuidance.automation")}</p>
    <p className="mt-2">{t("subscriptionGuidance.reviewWork")}</p>
    <p className="mt-2">{t("subscriptionGuidance.notPayment")}</p>
    <nav aria-label={t("subscriptionGuidance.reviewLinks")} className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      {[['/calendar', 'reservations'], ['/commercial-accounts', 'schedules'], ['/jobs', 'jobs']].map(([href, key]) => <Link key={href} href={href} className="inline-flex min-h-11 items-center rounded-lg border border-emerald-400 px-3 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{t(`subscriptionGuidance.${key}`)}</Link>)}
    </nav>
  </section>;
}

export function OwnerSubscriptionNotice({ guidance, recoveryPage = false }: { guidance?: OwnerGuidance | null; recoveryPage?: boolean }) {
  const { user } = useAuth(); const { t, i18n } = useTranslation();
  const previous = useRef<OwnerGuidance | null>(null);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!guidance) return;
    const before = previous.current; previous.current = guidance;
    if (!guidance.verifiedAvailable) setRestored(false);
    else if (before && ["grace", "approaching", "restricted", "ended", "unresolved", "unavailable"].includes(before.kind)) setRestored(true);
  }, [guidance]);
  if (user?.role !== "owner") return null;
  if (!guidance) return <RestrictedWorkspaceNotice />;
  if (guidance.kind === "none") return restored && !recoveryPage ? <RestorationGuidance /> : null;
  let zone = guidance.timezone;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }).format(); } catch { zone = "UTC"; }
  const date = guidance.deadlineAt === null ? null : new Intl.DateTimeFormat(i18n.language, { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(guidance.deadlineAt);
  return <aside role="status" aria-live="polite" aria-atomic="true" className="mb-5 min-w-0 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
    {!recoveryPage && <h2 className="font-semibold">{t(`subscriptionGuidance.states.${guidance.kind}.title`)}</h2>}
    <p className="mt-2">{t(guidance.kind === "scheduled" && guidance.complimentary ? "subscriptionGuidance.scheduledComplimentary" : `subscriptionGuidance.states.${guidance.kind}.body`)}</p>
    {date && <p className="mt-2 font-medium">{t("subscriptionGuidance.deadline")} <time dateTime={new Date(guidance.deadlineAt!).toISOString()}>{date} ({zone})</time></p>}
    {["grace", "approaching"].includes(guidance.kind) && <p className="mt-2">{t(guidance.enforced ? "subscriptionGuidance.gracePolicy" : "subscriptionGuidance.shadowPolicy")}</p>}
    {guidance.kind === "unresolved" && guidance.enforced && <p className="mt-2">{t("subscriptionGuidance.unresolvedRestricted")}</p>}
    {guidance.kind === "unresolved" && !guidance.enforced && <p className="mt-2">{t("subscriptionGuidance.shadowPolicy")}</p>}
    {!recoveryPage && <Link href="/billing/recovery" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-primary-700 px-4 font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{t("restrictedWorkspace.billing")}</Link>}
  </aside>;
}

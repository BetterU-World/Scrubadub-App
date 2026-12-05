import type { OwnerGuidance } from "../../../../../convex/lib/subscriptionGuidance";
import { OwnerSubscriptionNotice, RestorationGuidance } from "@/components/shared/SubscriptionGuidance";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useTranslation } from "react-i18next";
import { CreditCard, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import { invalidateStaffSession } from "@/lib/staffSession";
import { isStaffSessionError } from "@/lib/staffSessionError";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { LanguageSwitcher } from "@/components/shared/LanguageSwitcher";
import { SubscriptionIncludedFeatures } from "@/components/shared/SubscriptionPlanPresentation";
import { cleanerLimit, planDisplayName, type ScrubPlan } from "../../../../../convex/lib/plans";

type Recovery = FunctionReturnType<typeof api.actions.subscriptionRecovery.getBillingRecovery>;
export function SubscriptionRecoveryPage({ verifyReturn = false, canceled = false, guidance }: { verifyReturn?: boolean; canceled?: boolean; guidance?: OwnerGuidance | null }) {
  const { user, sessionToken, signOut } = useAuth();
  const { t, i18n } = useTranslation();
  const getRecovery = useAction(api.actions.subscriptionRecovery.getBillingRecovery);
  const checkout = useAction(api.actions.billing.createCheckoutSession);
  const portal = useAction(api.actions.billing.createBillingPortalSession);
  const resume = useAction(api.actions.subscriptionRecovery.resumeAutomaticRenewal);
  const close = useAction(api.actions.subscriptionRecovery.closePendingCheckout);
  const [data, setData] = useState<Recovery | null>(null);
  const [error, setError] = useState(false), [busy, setBusy] = useState(false), [polls, setPolls] = useState(0);
  const initialPlan = new URLSearchParams(window.location.search).get("plan");
  const [selected, setSelected] = useState<ScrubPlan>(initialPlan === "solo" || initialPlan === "pro" ? initialPlan : "team");
  const mounted = useRef(true), submitting = useRef(false), selection = useRef(selected);
  const generation = useRef(0), identity = useRef("");
  identity.current = `${user?._id ?? ""}:${sessionToken ?? ""}`;
  selection.current = selected;
  const ownerId = user?.role === "owner" ? user._id : null;
  const rawSession = verifyReturn ? new URLSearchParams(window.location.search).get("session_id") : null;
  const sessionId = rawSession && rawSession.length <= 200 ? rawSession : undefined;
  const load = useCallback(async () => {
    if (!ownerId || !sessionToken) return;
    const request = ++generation.current;
    setBusy(true); setError(false);
    try {
      const next = await getRecovery({ userId: ownerId, sessionToken, ...(sessionId ? { sessionId } : {}) });
      if (mounted.current && request === generation.current) {
        setData(next);
        const preferred = next.plans.find(plan => plan.plan === selection.current && plan.allowed) ?? next.plans.find(plan => plan.allowed);
        if (next.pendingPlan) setSelected(next.pendingPlan); else if (preferred) setSelected(preferred.plan);

      }
    } catch (failure) {
      if (isStaffSessionError(failure)) invalidateStaffSession(sessionToken);
      if (mounted.current && request === generation.current) setError(true);
    } finally { if (mounted.current && request === generation.current) setBusy(false); }
  }, [ownerId, sessionToken, sessionId, getRecovery, verifyReturn]);
  useEffect(() => { mounted.current = true; setData(null); setPolls(0); void load(); return () => { mounted.current = false; generation.current++; }; }, [load]);
  useEffect(() => {
    if (!data || busy || data.restored || error || polls >= 4 || !(verifyReturn || data.kind === "pending" || data.kind === "incomplete")) return;
    const timer = window.setTimeout(() => { setPolls(value => value + 1); void load(); }, 3000 * (polls + 1));
    return () => window.clearTimeout(timer);
  }, [data, busy, error, polls, verifyReturn, load]);
  const run = async (operation: () => Promise<string | null | void>) => {
    if (!ownerId || !sessionToken || submitting.current) return;
    submitting.current = true; setBusy(true); setError(false);
    const originalIdentity = identity.current;
    try { const url = await operation(); if (identity.current !== originalIdentity || !mounted.current) return; if (url) window.location.assign(url); else await load(); }
    catch (failure) { if (isStaffSessionError(failure)) invalidateStaffSession(sessionToken); if (mounted.current && identity.current === originalIdentity) setError(true); }
    finally { submitting.current = false; if (mounted.current && identity.current === originalIdentity) setBusy(false); }
  };
  if (!ownerId || !sessionToken) return <p role="alert" className="p-6">{t("billingRecovery.ownerOnly")}</p>;
  const auth = { userId: ownerId, sessionToken };
  const date = (at: number) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(at);
  const chosen = data?.plans.find(plan => plan.plan === selected);
  return <div className="min-h-screen bg-gray-50 px-4 py-6 sm:py-12"><div className="mx-auto max-w-2xl">
    <header className="mb-7 flex items-center justify-between gap-4">
      <Link href="/" aria-label="SCRUB"><img src="/logo-word.png" alt="SCRUB" className="h-7" /></Link>
      <div className="flex items-center gap-3"><LanguageSwitcher /><button className="btn-secondary text-sm min-h-11" onClick={signOut}>{t("billingRecovery.signOut")}</button></div>
    </header>
    <section className="card p-5 sm:p-8" aria-busy={busy}>
      <div className="mb-5 inline-flex rounded-xl bg-primary-50 p-3 text-primary-700"><CreditCard aria-hidden="true" className="h-6 w-6" /></div>
      <p className="mb-2 text-sm font-medium text-primary-700">{data?.companyName ?? user?.companyName}</p>
      <h1 aria-live="polite" className="text-2xl font-semibold text-gray-900">{t(guidance && guidance.kind !== "none" ? `subscriptionGuidance.states.${guidance.kind}.title` : `billingRecovery.states.${data?.kind ?? "verify"}.title`)}</h1>
      {(!guidance || guidance.kind === "none") && <p className="mt-3 text-sm leading-6 text-gray-600">{t(`billingRecovery.states.${data?.kind ?? "verify"}.body`)}</p>}
      {guidance && <div className="mt-4"><OwnerSubscriptionNotice guidance={guidance} recoveryPage /></div>}
      {data?.restored && (!guidance || guidance.verifiedAvailable) && <div className="mt-5"><RestorationGuidance /></div>}
      {!guidance && data?.restricted && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("billingRecovery.restricted")}</p>}
      {canceled && <p className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{t("billingRecovery.checkoutCanceled")}</p>}
      {!guidance && data?.graceExpiresAt && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t("billingRecovery.grace", { date: date(data.graceExpiresAt) })}</p>}
      {!guidance && data?.endsAt && <p className="mt-3 text-sm font-medium">{t("billingRecovery.ends", { date: date(data.endsAt) })}</p>}
      {error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t("billingRecovery.error")}</div>}
      {!data && busy && <div role="status" className="mt-6 flex items-center gap-2 text-sm"><LoadingSpinner size="sm" />{t("billingRecovery.checking")}</div>}
      {data?.canCheckout && <div className="mt-7">
        <h2 className="mb-3 font-semibold">{t("billingRecovery.choosePlan")}</h2>
        <div role="group" aria-label={t("billingRecovery.choosePlan")} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {data.plans.map(plan => <button key={plan.plan} type="button" disabled={!plan.allowed || busy} aria-pressed={selected === plan.plan}
            onClick={() => setSelected(plan.plan)} className={`rounded-xl border p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600 ${selected === plan.plan ? "border-primary-600 bg-primary-50" : "border-gray-300"} disabled:opacity-60`}>
            <span className="block font-semibold">SCRUB {planDisplayName(plan.plan)}</span>
            <span className="mt-1 block text-lg font-semibold">{new Intl.NumberFormat(i18n.language, { style: "currency", currency: plan.currency }).format(plan.amount / 100)}<span className="text-xs font-normal">{t("homeConversion.perMonth")}</span></span>
            <span className="mt-2 block text-xs">{cleanerLimit(plan.plan) === null ? t("homeConversion.unlimited") : t("homeConversion.capacityPlural", { count: cleanerLimit(plan.plan)! })}</span>
            {!plan.allowed && <span className="mt-2 block text-xs text-gray-700">{t("billingRecovery.overLimit")}</span>}
          </button>)}
        </div>
        <p className="my-4 text-sm text-gray-600">{t(data.trialDays === 14 ? "billingRecovery.trialIncluded" : "billingRecovery.noTrial")}</p>
        <SubscriptionIncludedFeatures />
        <button disabled={busy || !chosen?.allowed} className="btn-primary min-h-11 w-full" onClick={() => void run(() => checkout({ ...auth, tier: "cleaning_owner", plan: selected }))}>{t(data.trialDays === 14 ? "billingRecovery.startTrial" : "billingRecovery.reactivate")}</button>
      </div>}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {data?.canManage && <button disabled={busy} className="btn-primary min-h-11" onClick={() => void run(() => portal(auth))}>{t("billingRecovery.manage")}</button>}
        {data?.canResume && <button disabled={busy} className="btn-secondary min-h-11" onClick={() => void run(() => resume(auth))}>{t("billingRecovery.resume")}</button>}
        {data?.pendingPlan && <button disabled={busy} className="btn-primary min-h-11" onClick={() => void run(() => checkout({ ...auth, tier: "cleaning_owner", plan: data.pendingPlan! }))}>{t("billingRecovery.continueCheckout")}</button>}
        {data?.canCloseCheckout && <button disabled={busy} className="btn-secondary min-h-11" onClick={() => void run(() => close(auth))}>{t("billingRecovery.closeCheckout")}</button>}
        <button disabled={busy} className="btn-secondary min-h-11 inline-flex items-center justify-center gap-2" onClick={() => { setPolls(0); void load(); }}><RefreshCw aria-hidden="true" className="h-4 w-4" />{t("billingRecovery.verify")}</button>
        {data?.restored && <Link href="/" className="btn-secondary min-h-11 inline-flex items-center justify-center">{t("billingRecovery.workspace")}</Link>}
      </div>
      <div className="mt-7 flex gap-2 border-t border-gray-200 pt-5 text-xs leading-5 text-gray-500"><ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><p>{t("billingRecovery.records")} <a className="font-medium text-primary-700 underline" href="mailto:scrubadubsolutionsllc@gmail.com">{t("billingRecovery.support")}</a></p></div>
    </section>
  </div></div>;
}

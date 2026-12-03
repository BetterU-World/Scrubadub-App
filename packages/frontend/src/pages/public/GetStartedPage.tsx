import { useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { SubscriptionIncludedFeatures, SubscriptionPlanSelector, SubscriptionPlanSummary } from "../../components/shared/SubscriptionPlanPresentation";
import { LanguageSwitcher } from "../../components/shared/LanguageSwitcher";
import type { ScrubPlan } from "../../../../../convex/lib/plans";

export function GetStartedPage() {
  const { t } = useTranslation();
  const [selectedPlan, setSelectedPlan] = useState<ScrubPlan>(() => {
    const plan = new URLSearchParams(window.location.search).get("plan");
    return plan === "solo" || plan === "pro" ? plan : "team";
  });
  const canceled = new URLSearchParams(window.location.search).get("canceled") === "true";
  return <div className="min-h-screen bg-gray-50">
    <nav className="border-b border-gray-200 bg-white"><div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
      <Link href="/" className="text-xl font-bold text-primary-700">SCRUB</Link>
      <div className="flex items-center gap-3"><LanguageSwitcher /><Link href={"/login?next=billing&plan=" + selectedPlan} className="btn-secondary text-sm">{t("auth.signIn")}</Link></div>
    </div></nav>
    <div className="mx-auto max-w-md px-4 py-12">
      {canceled && <p className="mb-5 rounded-lg border border-yellow-200 bg-yellow-50 p-3 text-sm">{t("signupPricing.canceled")}</p>}
      <h1 className="mb-3 text-3xl font-bold">{t("signupPricing.title")}</h1>
      <p className="mb-6 text-sm leading-6 text-gray-600">{t("billingRecovery.accountFirst")}</p>
      <SubscriptionPlanSelector selectedPlan={selectedPlan} onSelect={setSelectedPlan} />
      <div className="card flex flex-col">
        <SubscriptionPlanSummary plan={selectedPlan} /><SubscriptionIncludedFeatures />
        <Link href={"/signup?plan=" + selectedPlan} className="btn-primary min-h-11 text-center">{t("billingRecovery.createAccount")}</Link>
        <Link href={"/login?next=billing&plan=" + selectedPlan} className="btn-secondary mt-3 min-h-11 text-center">{t("billingRecovery.existingAccount")}</Link>
      </div>
    </div>
  </div>;
}

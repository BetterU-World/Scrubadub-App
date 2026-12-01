import { CheckCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cleanerLimit, planDisplayName, planPrice, type ScrubPlan } from "../../../../../convex/lib/plans";

const plans: ScrubPlan[] = ["solo", "team", "pro"];

function useCleanerCapacity() {
  const { t } = useTranslation();
  return (plan: ScrubPlan) => {
    const count = cleanerLimit(plan);
    return count === null ? t("homeConversion.unlimited") : t(
      plan === "solo" ? "homeConversion.capacity" : "homeConversion.capacityPlural", { count },
    );
  };
}

export function SubscriptionPlanSelector({ selectedPlan, onSelect }: {
  selectedPlan: ScrubPlan;
  onSelect: (plan: ScrubPlan) => void;
}) {
  const { t } = useTranslation();
  const capacity = useCleanerCapacity();
  return (
    <div role="group" aria-label={t("homeConversion.plan")} className="grid grid-cols-3 gap-2 mb-6">
      {plans.map(plan => (
        <button key={plan} type="button" aria-pressed={selectedPlan === plan}
          onClick={() => onSelect(plan)}
          className={`min-w-0 rounded-lg border px-2 py-3 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 ${selectedPlan === plan
            ? "border-primary-500 bg-primary-50 text-primary-700"
            : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"}`}
        >
          <span className="block font-semibold">{planDisplayName(plan)}</span>
          <span className="block text-xs mt-1">{planPrice(plan)}{t("homeConversion.perMonth")}</span>
          <span className="block text-xs font-semibold mt-2">{capacity(plan)}</span>
          <span className="block text-xs mt-1">{t("homeConversion.all")}</span>
        </button>
      ))}
    </div>
  );
}

export function SubscriptionPlanSummary({ plan }: { plan: ScrubPlan }) {
  const { t } = useTranslation();
  const capacity = useCleanerCapacity();
  return <>
    <h2 className="font-semibold text-gray-900">SCRUB {planDisplayName(plan)}</h2>
    <p className="text-sm text-gray-500 mt-1 mb-3">{t(`homeConversion.descriptions.${plans.indexOf(plan)}`)}</p>
    <p className="text-2xl font-bold text-gray-900 mb-2">{planPrice(plan)}<span className="text-sm font-normal text-gray-500">{t("homeConversion.perMonth")}</span></p>
    <p className="font-semibold text-primary-700">{capacity(plan)}</p>
    <p className="flex items-center gap-2 text-sm text-gray-600 mt-2"><CheckCircle className="h-4 w-4 shrink-0 text-primary-500" aria-hidden="true" />{t("homeConversion.all")}</p>
    <p className="text-xs text-gray-500 mt-2 mb-4">{t("signupPricing.trialIncluded")}</p>
  </>;
}

export function SubscriptionIncludedFeatures() {
  const { t } = useTranslation();
  return <div className="border-t border-gray-200 pt-4 mb-6" data-shared-features>
    <h3 className="text-sm font-semibold text-gray-900 mb-2">{t("homeConversion.included")}</h3>
    <ul className="space-y-2 text-sm text-gray-600">
      {["operations", "quality", "portals", "financials"].map(key => <li key={key} className="flex items-start gap-2"><CheckCircle className="h-4 w-4 shrink-0 text-primary-500 mt-0.5" aria-hidden="true" />{t(`signupPricing.features.${key}`)}</li>)}
    </ul>
  </div>;
}

import { subscriptionPlans as homepagePlans, cleanerLimit, planDisplayName, planPrice } from "../../lib/subscriptionPlans";
import { getPublicCapabilities } from "../../marketing/productRegistry";
import { platformPath, capabilityPath } from "../../marketing/publicDiscoveryRoutes";
import { CheckCircle, Snowflake, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { getHolidayPhase, holidayCampaign } from "./holidayCampaign";
import "./holidayPricing.css";

const plans = homepagePlans.map((planKey) => ({
  name: planDisplayName(planKey), price: planPrice(planKey), period: "/mo", planKey, popular: planKey === "team",
}));

export function HomepagePricing({ snapshot = false }: { snapshot?: boolean }) {
  const { t, i18n } = useTranslation();
  const [phase, setPhase] = useState(() => snapshot ? undefined : getHolidayPhase());
  const [copyStatus, setCopyStatus] = useState<"copied" | "copyFailed">();
  const promo = { percent: holidayCampaign.percentOff, months: holidayCampaign.months };
  const currency = new Intl.NumberFormat(i18n.resolvedLanguage === "es" ? "es-US" : "en-US", {
    style: "currency",
    currency: "USD",
  });

  useEffect(() => {
    const refreshPhase = () => setPhase(getHolidayPhase());
    window.addEventListener("pageshow", refreshPhase);
    window.addEventListener("focus", refreshPhase);
    document.addEventListener("visibilitychange", refreshPhase);
    return () => {
      window.removeEventListener("pageshow", refreshPhase);
      window.removeEventListener("focus", refreshPhase);
      document.removeEventListener("visibilitychange", refreshPhase);
    };
  }, []);

  useEffect(() => {
    if (window.location.hash === "#pricing") {
      document.getElementById("pricing")?.scrollIntoView();
    }
  }, []);

  async function copyHolidayCode() {
    try {
      await navigator.clipboard.writeText(holidayCampaign.code);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("copyFailed");
    }
  }

  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="home-section">
      <div className="home-wrap">
        <div className="text-center">
          <p className="home-kicker">{t("homeConversion.pricingLabel")}</p>
          <h2 id="pricing-heading" className="home-heading mx-auto">{t("homeConversion.pricing")}</h2>
          <p className="home-lede mx-auto">{t("homeConversion.pricingIntro")}</p>
        </div>
        {phase && (
          <div className="holiday-pricing-banner relative mx-auto mt-10 max-w-4xl overflow-hidden rounded-3xl border border-emerald-900 px-5 py-7 text-center text-white shadow-lg sm:px-12 sm:py-9">
            <Snowflake aria-hidden="true" className="pointer-events-none absolute -left-7 top-7 h-28 w-28 -rotate-12 text-white/10 sm:left-6 sm:top-8 sm:h-36 sm:w-36" />
            <Snowflake aria-hidden="true" className="pointer-events-none absolute -right-5 bottom-0 h-24 w-24 rotate-12 text-white/10 sm:bottom-3 sm:right-8 sm:h-32 sm:w-32" />
            <div className="relative mx-auto max-w-xl">
              <div aria-hidden="true" className="mb-3 flex items-center justify-center gap-2">
                <span className={"h-0.5 w-8 rounded-full ring-1 ring-white/50 " + phase.accent} />
                <Sparkles className="h-5 w-5 text-emerald-200" />
                <span className={"h-0.5 w-8 rounded-full ring-1 ring-white/50 " + phase.accent} />
              </div>
              <h3 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{t("holidayCampaign." + phase.name)}</h3>
              <p className="mt-3 text-lg font-semibold text-emerald-200 sm:text-xl">{t("holidayCampaign.offer", promo)}</p>
              <p className="mt-3 text-sm leading-6 text-emerald-50">{t("holidayCampaign.eligibility")}</p>
              <p className="text-sm leading-6 text-emerald-50">{t("holidayCampaign.publicEnd")}</p>
              <p className="mt-4 text-sm font-medium text-white">{t("holidayCampaign.enterAtCheckout")}</p>
              <button
                type="button"
                onClick={copyHolidayCode}
                aria-label={t("holidayCampaign.copy", { code: holidayCampaign.code })}
                className="touch-target mt-2 inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 rounded-xl border border-white bg-white px-4 py-2 text-emerald-950 hover:bg-emerald-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                <span className="text-sm font-medium">{t("holidayCampaign.copyLabel")}</span>
                <code className="break-all font-bold">{holidayCampaign.code}</code>
              </button>
              <p role="status" className="mt-2 min-h-5 text-sm text-emerald-100">
                {copyStatus && t("holidayCampaign." + copyStatus, { code: holidayCampaign.code })}
              </p>
            </div>
          </div>
        )}
        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {plans.map((plan) => (
            <article
              key={plan.planKey}
              className={`relative flex min-w-0 flex-col rounded-2xl border bg-white p-6 ${phase ? "holiday-pricing-card pt-10" : "shadow-sm"} ${plan.popular ? "border-primary-500 ring-1 ring-primary-500" : "border-gray-200"}`}
            >
              {phase && <span aria-hidden="true" className="holiday-pricing-snow" />}
              <div className={phase ? "flex flex-wrap items-center justify-between gap-2" : undefined}>
                <h3 className="text-xl font-semibold text-gray-900">{plan.name}</h3>
                {plan.popular && (
                  <span className={`rounded-full bg-primary-600 px-3 py-1 text-xs font-semibold text-white ${phase ? "" : "absolute -top-3 left-1/2 -translate-x-1/2"}`}>
                    {t("homeConversion.popular")}
                  </span>
                )}
              </div>
              <p className="mt-2 min-h-12 text-sm leading-6 text-gray-600">
                {t(`homeConversion.descriptions.${homepagePlans.indexOf(plan.planKey)}`)}
              </p>
              {phase ? (
                <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50/70 p-4">
                  <p className="text-sm font-medium text-gray-700">{t("holidayCampaign.regularPrice")}</p>
                  <p className="mt-1 font-semibold text-gray-700">
                    <span className="relative inline-block px-1 text-2xl tabular-nums">
                      {plan.price}
                      <span aria-hidden="true" className="holiday-pricing-candy-slash" />
                    </span>
                    <span className="ml-1 text-sm">{t("holidayCampaign.perMonth")}</span>
                  </p>
                  <p className="mt-3 text-sm font-semibold text-emerald-900">
                    {t("holidayCampaign.promotionalPrice")}
                  </p>
                  <p className="mt-1 font-bold text-emerald-950">
                    <span className="text-5xl tracking-tight tabular-nums">
                      {currency.format(Number(plan.price.slice(1)) * (1 - holidayCampaign.percentOff / 100))}
                    </span>
                    <span className="ml-1 text-sm">{t("holidayCampaign.perMonth")}</span>
                  </p>
                  <p className="mt-3 inline-block rounded-lg bg-emerald-900 px-2.5 py-1.5 text-sm font-semibold leading-5 text-white">
                    {t("holidayCampaign.offer", promo)}
                  </p>
                  <p className="mt-2 text-sm leading-5 text-gray-700">{t("holidayCampaign.renewal")}</p>
                </div>
              ) : (
                <p className="mt-5">
                  <span className="text-4xl font-bold text-gray-900">
                    {plan.price}
                  </span>
                  <span className="text-gray-500">{t("homeConversion.perMonth")}</span>
                </p>
              )}
              <ul className="mt-6 flex-1 space-y-3">
                <li className="font-bold text-primary-800">{cleanerLimit(plan.planKey) === null ? t("homeConversion.unlimited") : t(plan.planKey === "solo" ? "homeConversion.capacity" : "homeConversion.capacityPlural", { count: cleanerLimit(plan.planKey)! })}</li>
                <li className="flex items-center gap-2"><CheckCircle size={18} aria-hidden="true" />{t("homeConversion.all")}</li>
              </ul>
              <Link
                href={`/get-started?plan=${plan.planKey}`}
                className="btn-primary touch-target mt-7 inline-flex w-full items-center justify-center"
              >
                {t("homeConversion.trial")}
              </Link>
            </article>
          ))}
        </div>
        <div className="home-shared-features">
          <h3>{t("homeConversion.included")}</h3>
          <p>{t("homeConversion.paywalls")}</p>
          <ul>{getPublicCapabilities().map(capability => <li key={capability.id}><a href={capabilityPath(capability.id)}>{t("homeConversion.capabilities." + capability.id, { defaultValue: capability.name })}</a></li>)}</ul>
          <a className="home-text-link" href={platformPath}>{t("homeConversion.explore")}</a>
          <p>{t("homeConversion.belief")}</p>
        </div>
      </div>
    </section>
  );
}

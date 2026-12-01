import { useRef, useState, FormEvent } from "react";
import { Link } from "wouter";
import { useAction } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { SubscriptionIncludedFeatures, SubscriptionPlanSelector, SubscriptionPlanSummary } from "../../components/shared/SubscriptionPlanPresentation";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "../../components/shared/LanguageSwitcher";
import type { ScrubPlan } from "../../../../../convex/lib/plans";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";

type PlanKey = ScrubPlan;

function parsePlanFromURL(): PlanKey {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("plan");
  if (raw === "solo" || raw === "team" || raw === "pro") return raw;
  return "team";
}

export function GetStartedPage() {
  const { t } = useTranslation();
  const [selectedPlan, setSelectedPlan] = useState<PlanKey>(parsePlanFromURL);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const checkoutAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const createPublicCheckout = useAction(
    api.actions.publicBilling.createPublicCheckoutSession
  );

  const params = new URLSearchParams(window.location.search);
  const canceled = params.get("canceled") === "true";


  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const fingerprint = `${email.trim().toLowerCase()}|${selectedPlan}`;
      if (!checkoutAttempt.current || checkoutAttempt.current.fingerprint !== fingerprint) {
        checkoutAttempt.current = { fingerprint, id: crypto.randomUUID() };
      }
      const url = await createPublicCheckout({
        email,
        plan: selectedPlan,
        checkoutAttemptId: checkoutAttempt.current.id,
      });
      if (url) window.location.href = url;
      else throw new Error("Failed to create checkout session");
    } catch (err: any) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <img src="/logo-icon.png" alt="SCRUB" className="w-7 h-7" />
            <span className="text-xl font-bold text-primary-700">SCRUB</span>
          </Link>
          <div className="flex items-center gap-3">
            <LanguageSwitcher />
            <Link href="/login" className="btn-secondary px-4 py-1.5 text-sm">
              {t("auth.signIn")}
            </Link>
          </div>
        </div>
      </nav>

      <div className="max-w-md mx-auto px-4 py-16">
        {canceled && (
          <div className="mb-6 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-yellow-700">
            {t("signupPricing.canceled")}
          </div>
        )}

        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900">
            {t("signupPricing.title")}
          </h1>
          <p className="text-gray-500 mt-2">
            {t("homeConversion.pricing")}
          </p>
        </div>

        <SubscriptionPlanSelector selectedPlan={selectedPlan} onSelect={setSelectedPlan} />
        <div className="card flex flex-col">
          <SubscriptionPlanSummary plan={selectedPlan} />
          <SubscriptionIncludedFeatures />

          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="signup-email" className="block text-sm font-medium text-gray-700 mb-1">
                {t("signupPricing.email")}
              </label>
              <input
                id="signup-email"
                type="email"
                className="input-field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="you@company.com"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full flex items-center justify-center gap-2"
            >
              {loading && <LoadingSpinner size="sm" />}
              {t("homeConversion.trial")}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-gray-400">
            {t("signupPricing.afterCheckout")}
          </p>
        </div>

        <p className="mt-6 text-center text-sm text-gray-500">
          {t("signupPricing.haveAccount")} {" "}
          <Link
            href="/login"
            className="text-primary-600 font-medium hover:text-primary-700"
          >
            {t("auth.signIn")}
          </Link>
        </p>
      </div>
    </div>
  );
}

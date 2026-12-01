import { useState } from "react";
import { useQuery, useAction } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { toFriendlyMessage } from "@/lib/friendlyError";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { CreditCard } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SubscriptionPlanSelector, SubscriptionPlanSummary } from "../../components/shared/SubscriptionPlanPresentation";
import type { ScrubPlan } from "../../../../../convex/lib/plans";
import { useFeedback } from "@/components/ui/FeedbackProvider";

type PlanKey = ScrubPlan;

export function SubscribePage() {
  const { t } = useTranslation();
  const { user, sessionToken } = useAuth();
  const feedback = useFeedback();
  const subscription = useQuery(
    api.queries.billing.getCompanySubscription,
    user?.companyId && sessionToken
      ? { companyId: user.companyId, sessionToken }
      : "skip"
  );
  const createCheckout = useAction(api.actions.billing.createCheckoutSession);
  const createPortal = useAction(
    api.actions.billing.createBillingPortalSession
  );
  const [loading, setLoading] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanKey>("team");

  if (!user || subscription === undefined) return <PageLoader />;

  const isActive =
    subscription?.subscriptionStatus === "trialing" ||
    subscription?.subscriptionStatus === "active";

  const handleSubscribe = async (plan: PlanKey) => {
    setLoading("checkout");
    try {
      const url = await createCheckout({
        userId: user._id,
        sessionToken: getStaffSessionToken(),
        tier: "cleaning_owner",
        plan,
      });
      if (url) window.location.href = url;
    } catch (e: any) {
      console.error("Checkout error:", e);
      feedback.error(toFriendlyMessage(e, "Payment didn\u2019t go through. You weren\u2019t charged."));
    } finally {
      setLoading(null);
    }
  };

  const handleManageBilling = async () => {
    setLoading("portal");
    try {
      const url = await createPortal({ userId: user._id, sessionToken: getStaffSessionToken() });
      if (url) window.location.href = url;
    } catch (e: any) {
      feedback.error(toFriendlyMessage(e, "Unable to open billing. Please try again."));
    } finally {
      setLoading(null);
    }
  };

  if (isActive) {
    return (
      <div>
        <PageHeader
          title="Subscription"
          description="Manage your billing and subscription"
        />
        <div className="card max-w-md">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 rounded-lg bg-green-100 text-green-600">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <p className="font-semibold text-gray-900">SCRUB {subscription?.planName ?? "Pro"}</p>
              <p className="text-sm text-gray-500 capitalize">
                Status: {subscription?.subscriptionStatus}
              </p>
            </div>
          </div>
          <button
            onClick={handleManageBilling}
            disabled={loading !== null}
            className="btn-primary w-full"
          >
            {loading === "portal" ? "Redirecting..." : "Manage Billing"}
          </button>
        </div>
      </div>
    );
  }


  return (
    <div>
      <PageHeader
        title="Subscribe"
        description="Start your 14-day free trial today"
      />
      <div className="max-w-md">
        <p className="text-sm text-gray-600 mb-4">{t("homeConversion.pricing")}</p>
        <SubscriptionPlanSelector selectedPlan={selectedPlan} onSelect={setSelectedPlan} />
        <div className="card flex flex-col">
          <SubscriptionPlanSummary plan={selectedPlan} />

          <button
            onClick={() => handleSubscribe(selectedPlan)}
            disabled={loading !== null}
            className="btn-primary w-full mt-auto"
          >
            {loading === "checkout" ? "Redirecting..." : t("homeConversion.trial")}
          </button>
        </div>
      </div>
    </div>
  );
}

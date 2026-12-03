import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { useState } from "react";
import { useQuery, useAction, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import {
  CancellationFeedback,
  type FeedbackValue,
} from "./CancellationFeedback";
import { api } from "../../../../../convex/_generated/api";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import {
  CreditCard,
  ExternalLink,
  AlertCircle,
  CheckCircle,
  Clock,
  XCircle,
} from "lucide-react";
import { Link } from "wouter";

/** Plan name/price are now dynamic from the subscription query. */

function formatDate(timestamp: number, es = false): string {
  return new Date(timestamp).toLocaleDateString(es ? "es" : "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case "active":
      return <CheckCircle className="w-4 h-4 text-green-500" />;
    case "trialing":
      return <Clock className="w-4 h-4 text-blue-500" />;
    case "past_due":
      return <AlertCircle className="w-4 h-4 text-yellow-500" />;
    case "canceled":
    case "unpaid":
      return <XCircle className="w-4 h-4 text-red-500" />;
    default:
      return <AlertCircle className="w-4 h-4 text-gray-400" />;
  }
}

function statusColor(status: string): string {
  switch (status) {
    case "active":
      return "text-green-700 bg-green-50";
    case "trialing":
      return "text-blue-700 bg-blue-50";
    case "past_due":
      return "text-yellow-700 bg-yellow-50";
    case "canceled":
    case "unpaid":
      return "text-red-700 bg-red-50";
    default:
      return "text-gray-700 bg-gray-50";
  }
}

function statusLabel(status: string, es = false): string {
  switch (status) {
    case "active":
      return es ? "Activa" : "Active";
    case "trialing":
      return es ? "Prueba" : "Trial";
    case "past_due":
      return es ? "Pago atrasado" : "Past Due";
    case "canceled":
      return es ? "Cancelada" : "Canceled";
    case "unpaid":
      return es ? "Sin pagar" : "Unpaid";
    default:
      return status;
  }
}

export function BillingSection() {
  const { user, sessionToken } = useAuth();
  const subscription = useQuery(
    api.queries.billing.getCompanySubscription,
    user?.companyId && sessionToken
      ? { companyId: user.companyId, sessionToken }
      : "skip",
  );
  const createPortal = useAction(
    api.actions.billing.createBillingPortalSession,
  );

  const cancelRenewal = useAction(api.actions.billing.cancelAutomaticRenewal);
  const saveFeedback = useMutation(api.subscriptionLifecycle.saveIntent);
  const { i18n } = useTranslation();
  const es = i18n.language.startsWith("es");
  const [cancellationIntent, setCancellationIntent] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackValue>({
    reason: "",
    comment: "",
  });
  const [intentId, setIntentId] = useState(() => crypto.randomUUID());
  const cancellationEpisode = useQuery(
    api.subscriptionLifecycle.ownerCancellation,
    user?.role === "owner" && sessionToken
      ? { userId: user._id, sessionToken }
      : "skip",
  );
  const [loading, setLoading] = useState<string | null>(null);
  const [toast, setToast] = useFeedbackState<{
    message: string;
    type: "success" | "error";
  }>();

  const showToast = (message: string, type: "error" | "success") => {
    setToast({ message, type });
  };

  if (!user) return null;

  // Loading skeleton
  if (subscription === undefined) {
    return (
      <div className="card">
        <div className="animate-pulse space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gray-200" />
            <div className="h-5 w-40 bg-gray-200 rounded" />
          </div>
          <div className="h-4 w-32 bg-gray-100 rounded" />
          <div className="h-4 w-48 bg-gray-100 rounded" />
          <div className="h-9 w-36 bg-gray-200 rounded mt-2" />
        </div>
      </div>
    );
  }

  const status = subscription?.subscriptionStatus;
  const isActive = status === "active" || status === "trialing";
  const isCanceledInPeriod =
    isActive &&
    !!(subscription?.cancelAtPeriodEnd || subscription?.subscriptionCancelAt);
  const displayedDate = isCanceledInPeriod
    ? (subscription?.subscriptionCancelAt ?? subscription?.currentPeriodEnd)
    : subscription?.currentPeriodEnd;

  const handleCancel = async (skip = false) => {
    setLoading("cancel");
    let feedbackFailed = false;
    try {
      let feedbackId;
      if (!skip && (feedback.reason || feedback.comment.trim())) {
        try {
          feedbackId = await saveFeedback({
            userId: user._id,
            sessionToken: sessionToken || getStaffSessionToken(),
            intentId,
            feedback: {
              reason: feedback.reason || undefined,
              comment: feedback.comment.trim() || undefined,
            },
          });
        } catch {
          feedbackFailed = true;
        }
      }
      await cancelRenewal({
        userId: user._id,
        sessionToken: sessionToken || getStaffSessionToken(),
        ...(feedbackId ? { feedbackId } : {}),
      });
      setFeedback({ reason: "", comment: "" });
      setCancellationIntent(false);
      setIntentId(crypto.randomUUID());
      showToast(
        feedbackFailed
          ? es
            ? "Renovación cancelada. No se pudieron guardar tus comentarios."
            : "Renewal canceled. Your feedback could not be saved."
          : es
            ? "Renovación automática cancelada. Tu acceso continúa hasta la fecha de finalización programada."
            : "Automatic renewal canceled. Your access continues through the scheduled end date.",
        feedbackFailed ? "error" : "success",
      );
    } catch {
      showToast(
        es
          ? "No se pudo cancelar. Inténtalo de nuevo o usa el portal de facturación."
          : "Cancellation could not be completed. Try again or use the billing portal.",
        "error",
      );
    } finally {
      setLoading(null);
    }
  };

  const handleManageBilling = async () => {
    setLoading("portal");
    try {
      const url = await createPortal({
        userId: user._id,
        sessionToken: getStaffSessionToken(),
      });
      if (url) window.location.href = url;
    } catch {
      showToast(
        es
          ? "No se pudo abrir el portal de facturación. Inténtalo de nuevo."
          : "Unable to open billing portal. Please try again.",
        "error",
      );
    } finally {
      setLoading(null);
    }
  };

  // ── No subscription at all ──────────────────────────────────
  if (!subscription || !status) {
    return (
      <>
        <div className="card">
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 rounded-lg bg-gray-100 text-gray-500">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <p className="font-medium text-gray-900">
                {es ? "Facturación y suscripción" : "Billing & Subscription"}
              </p>
              <p className="text-sm text-gray-500">
                {es
                  ? "Esta cuenta no tiene una suscripción"
                  : "No subscription on this account"}
              </p>
            </div>
          </div>
          <Link href="/subscribe" className="btn-primary text-sm inline-block">
            {es ? "Activar suscripción" : "Activate Subscription"}
          </Link>
        </div>
      </>
    );
  }

  // ── Has subscription — show details ─────────────────────────
  return (
    <>
      <div className="card">
        <div className="flex items-center gap-3 mb-4">
          <div
            className={`p-2 rounded-lg ${isActive ? "bg-green-100 text-green-600" : "bg-gray-100 text-gray-500"}`}
          >
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <p className="font-medium text-gray-900">
              {es ? "Facturación y suscripción" : "Billing & Subscription"}
            </p>
          </div>
        </div>

        <div className="space-y-2 mb-4">
          {/* Plan */}
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">Plan</span>
            <span className="font-medium text-gray-900">
              SCRUB {subscription?.planName ?? "Pro"}
              <span className="text-gray-400 font-normal">
                {" "}
                &middot; {subscription?.planPrice ?? "$149.99"}/
                {es ? "mes" : "mo"}
              </span>
            </span>
          </div>

          {/* Status */}
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">{es ? "Estado" : "Status"}</span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${statusColor(status)}`}
            >
              <StatusIcon status={status} />
              {isCanceledInPeriod
                ? es
                  ? "Cancelación programada"
                  : "Cancellation scheduled"
                : statusLabel(status, es)}
            </span>
          </div>

          {/* Next billing / access-until date */}
          {displayedDate && isActive && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">
                {isCanceledInPeriod
                  ? es
                    ? "Acceso hasta"
                    : "Access Until"
                  : es
                    ? "Próxima fecha de facturación"
                    : "Next Billing Date"}
              </span>
              <span className="font-medium text-gray-900">
                {formatDate(displayedDate, es)}
              </span>
            </div>
          )}

          {/* Cancellation notice */}
          {isCanceledInPeriod && (
            <p className="text-xs text-yellow-600 bg-yellow-50 px-3 py-2 rounded-lg">
              {displayedDate
                ? es
                  ? "Tu renovación automática está cancelada. El acceso continúa hasta la fecha indicada arriba."
                  : "Your automatic renewal is canceled. Access continues until the date shown above."
                : es
                  ? "Tu renovación automática está cancelada. Esto no finaliza tu acceso de inmediato. La fecha de finalización programada no está disponible aquí."
                  : "Your automatic renewal is canceled. This does not end your access immediately. The scheduled end date is not available here."}
            </p>
          )}
        </div>

        {((cancellationIntent && isActive && !isCanceledInPeriod) ||
          cancellationEpisode) && (
          <CancellationFeedback
            value={feedback}
            onChange={(value) => {
              setFeedback(value);
              setIntentId(crypto.randomUUID());
            }}
            disabled={loading !== null}
          />
        )}
        {cancellationEpisode && (
          <button
            type="button"
            className="btn-secondary min-h-11 mb-3"
            disabled={
              loading !== null || (!feedback.reason && !feedback.comment.trim())
            }
            onClick={async () => {
              setLoading("feedback");
              try {
                await saveFeedback({
                  userId: user._id,
                  sessionToken: sessionToken || getStaffSessionToken(),
                  intentId,
                  episodeId: cancellationEpisode,
                  feedback: {
                    reason: feedback.reason || undefined,
                    comment: feedback.comment.trim() || undefined,
                  },
                });
                setFeedback({ reason: "", comment: "" });
                setIntentId(crypto.randomUUID());
                showToast(
                  es
                    ? "Gracias por tus comentarios."
                    : "Thank you for your feedback.",
                  "success",
                );
              } catch {
                showToast(
                  es
                    ? "No se pudieron guardar tus comentarios."
                    : "Your feedback could not be saved.",
                  "error",
                );
              } finally {
                setLoading(null);
              }
            }}
          >
            {es ? "Enviar comentarios opcionales" : "Send optional feedback"}
          </button>
        )}
        <div className="flex flex-wrap gap-2">
          {isActive && !isCanceledInPeriod && (
            <button
              type="button"
              disabled={loading !== null}
              className="btn-secondary text-sm min-h-11"
              onClick={() =>
                cancellationIntent
                  ? void handleCancel()
                  : setCancellationIntent(true)
              }
            >
              {loading === "cancel"
                ? es
                  ? "Cancelando…"
                  : "Canceling…"
                : es
                  ? "Cancelar renovación automática"
                  : "Cancel automatic renewal"}
            </button>
          )}
          {cancellationIntent && isActive && !isCanceledInPeriod && (
            <button
              type="button"
              disabled={loading !== null}
              className="btn-secondary text-sm min-h-11"
              onClick={() => void handleCancel(true)}
            >
              {es
                ? "Omitir comentarios y cancelar"
                : "Skip feedback and cancel"}
            </button>
          )}
          <button
            onClick={handleManageBilling}
            disabled={loading !== null}
            className="btn-secondary text-sm min-h-11 flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {loading === "portal"
              ? es
                ? "Abriendo…"
                : "Opening…"
              : es
                ? "Administrar suscripción"
                : "Manage Subscription"}
          </button>
          <Link href="/billing/recovery" className="btn-secondary text-sm min-h-11 inline-flex items-center">
            {es ? "Revisar y recuperar suscripción" : "Review subscription and recovery"}
          </Link>
        </div>
      </div>
    </>
  );
}

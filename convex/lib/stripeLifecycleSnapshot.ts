import type Stripe from "stripe";
import { subscriptionPeriodEndMs } from "./stripeSubscriptionCompatibility";

/** A reason-only update (e.g. termination cause) is not evidence of new feedback. */
export function stripeCancellationFeedbackChanged(
  previous: Partial<Stripe.Subscription> | undefined,
  current: Stripe.Subscription,
) {
  const details = previous?.cancellation_details;
  if (!details) return false;
  return (
    ("feedback" in details &&
      details.feedback !== current.cancellation_details?.feedback) ||
    ("comment" in details &&
      (details.comment?.trim() ?? "") !==
        (current.cancellation_details?.comment?.trim() ?? ""))
  );
}

/** Observability only. This projection never grants access or changes Stripe. */
export function stripeLifecycleSnapshot(s: Stripe.Subscription) {
  const metadata = s.metadata ?? {};
  const award = Number(metadata.scrub_awarded_until);
  const awarded = [
    "giveaway-2026-002",
    "giveaway-2026-002-extended-trial",
  ].includes(metadata.scrub_offer);
  return {
    subscriptionId: s.id,
    customerId: typeof s.customer === "string" ? s.customer : s.customer.id,
    status: s.status,
    plan:
      s.items?.data[0]?.price.nickname ??
      metadata.tier ??
      s.items?.data[0]?.price.id ??
      "Unavailable",
    startedAt: s.start_date ? s.start_date * 1000 : undefined,
    trialEnd: s.trial_end ? s.trial_end * 1000 : undefined,
    awardedUntil:
      awarded && Number.isFinite(award) && award > 0 ? award * 1000 : undefined,
    scheduled: !!(s.cancel_at || s.cancel_at_period_end),
    requestedAt: s.canceled_at ? s.canceled_at * 1000 : undefined,
    endsAt: s.ended_at
      ? s.ended_at * 1000
      : s.cancel_at
        ? s.cancel_at * 1000
        : s.cancel_at_period_end
          ? subscriptionPeriodEndMs(s)
          : undefined,
    endedAt: s.ended_at ? s.ended_at * 1000 : undefined,
    stripeReason: s.cancellation_details?.reason ?? undefined,
    stripeFeedback: s.cancellation_details?.feedback ?? undefined,
    stripeComment: s.cancellation_details?.comment ?? undefined,
  };
}

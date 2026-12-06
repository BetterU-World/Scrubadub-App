import type { FeedbackInput } from "../../../../../convex/lib/feedbackModel";
import { useState, type FormEvent } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { LanguageSwitcher } from "@/components/shared/LanguageSwitcher";
import { Star } from "lucide-react";
import { reviewErrorCode } from "../../lib/reviewError";

export function ClientPortalPage() {
  const { token = "" } = useParams<{ token: string }>();
  const portal = useQuery(
    api.queries.clientRequests.getClientPortalByToken,
    token ? { token } : "skip",
  );
  const { t, i18n } = useTranslation();
  return (
    <div
      className="min-h-screen bg-gray-50"
      lang={i18n.resolvedLanguage ?? i18n.language}
    >
      <main className="mx-auto max-w-lg px-4 py-8">
        <div className="mb-4 flex justify-end">
          <LanguageSwitcher />
        </div>
        {portal === undefined ? (
          <LoadingSpinner />
        ) : portal === null ? (
          <div className="card">
            <h1 className="text-xl font-semibold">
              {t("publicFeedback.expired")}
            </h1>
            <p>{t("publicFeedback.expiredHelp")}</p>
          </div>
        ) : (
          <>
            <header className="mb-6 flex min-w-0 items-center gap-3">
              {portal.companyLogoUrl && (
                <img
                  src={portal.companyLogoUrl}
                  alt=""
                  className="h-12 w-12 shrink-0 object-contain"
                />
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-semibold">
                  {t("publicFeedback.title")}
                </h1>
                <p className="break-words text-gray-600">
                  {portal.companyName}
                </p>
              </div>
            </header>
            <FeedbackSection key={token} token={token} />
          </>
        )}
      </main>
    </div>
  );
}

export function FeedbackSection({
  token,
  onSubmit,
  requireName = false,
  hideContact = false,
  embedded = false,
}: {
  token?: string;
  onSubmit?: (input: FeedbackInput) => Promise<unknown>;
  requireName?: boolean;
  hideContact?: boolean;
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const submit = useMutation(
    api.mutations.clientRequests.submitClientFeedbackByToken,
  );
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [error, setError] = useState("");
  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!rating) {
      setError(t("publicFeedback.ratingRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const input: FeedbackInput = {
        rating,
        comment: comment.trim() || undefined,
        contactName: contactName.trim() || undefined,
        contactEmail: contactEmail.trim() || undefined,
        publicationConsent: consent,
        publicDisplayName: consent ? displayName.trim() : undefined,
      };
      if (onSubmit) await onSubmit(input);
      else await submit({ ...input, token: token! });
      setSubmitted(true);
    } catch (error) {
      if (reviewErrorCode(error) === "REVIEW_ALREADY_SUBMITTED") {
        setAlreadyReviewed(true);
      } else {
        setError(t("publicFeedback.failed"));
      }
    } finally {
      setBusy(false);
    }
  };
  if (alreadyReviewed)
    return (
      <div className={embedded ? "space-y-2" : "card"} role="status">
        <h2 className="text-lg font-semibold">{t("reviews.submitted")}</h2>
        <p>{t("reviews.alreadyReviewedHelp")}</p>
      </div>
    );
  if (submitted)
    return (
      <div className="card" role="status">
        <h2 className="text-lg font-semibold">{t("publicFeedback.thanks")}</h2>
        <p>{t("publicFeedback.thanksHelp")}</p>
      </div>
    );
  return (
    <form
      onSubmit={handleSubmit}
      className={embedded ? "space-y-5" : "card space-y-5"}
    >
      <p className="text-sm text-gray-600">{t("publicFeedback.privateHelp")}</p>
      <fieldset disabled={busy} className="space-y-5">
        <fieldset>
          <legend className="font-medium">{t("publicFeedback.rating")}</legend>
          <div
            className="mt-2 flex gap-1"
            role="group"
            aria-label={t("publicFeedback.rating")}
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-pressed={rating === star}
                aria-label={t("publicFeedback.stars", { count: star })}
                onClick={() => setRating(star)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600"
              >
                <Star
                  aria-hidden="true"
                  className={
                    star <= rating
                      ? "fill-yellow-400 text-yellow-600"
                      : "text-gray-400"
                  }
                />
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="feedback-comment" className="block font-medium">
            {t("publicFeedback.comment")}
          </label>
          <textarea
            id="feedback-comment"
            className="input-field mt-1"
            rows={4}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>
        {!hideContact && (
          <>
            <div>
              <label htmlFor="feedback-name" className="block font-medium">
                {t(
                  requireName
                    ? "reviews.reviewerName"
                    : "publicFeedback.contactName",
                )}
              </label>
              <input
                id="feedback-name"
                className="input-field mt-1"
                autoComplete="name"
                maxLength={200}
                required={requireName}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="feedback-email" className="block font-medium">
                {t("publicFeedback.contactEmail")}
              </label>
              <input
                id="feedback-email"
                className="input-field mt-1"
                type="email"
                autoComplete="email"
                maxLength={200}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>
          </>
        )}
        <div className="rounded-lg border border-gray-200 p-3">
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 h-5 w-5 shrink-0"
            />
            <span className="text-sm">{t("publicFeedback.consent")}</span>
          </label>
          {consent && (
            <div className="mt-3">
              <label
                htmlFor="feedback-public-name"
                className="block font-medium"
              >
                {t("publicFeedback.publicName")}
              </label>
              <input
                id="feedback-public-name"
                className="input-field mt-1"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                aria-describedby="feedback-public-name-help"
              />
              <p
                id="feedback-public-name-help"
                className="mt-1 text-sm text-gray-500"
              >
                {t("publicFeedback.publicNameHelp")}
              </p>
            </div>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="btn-primary min-h-11 w-full"
      >
        {busy ? t("publicFeedback.sending") : t("publicFeedback.submit")}
      </button>
    </form>
  );
}

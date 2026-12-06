import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
export function reviewCollectionUrl(publicId: string) {
  return "https://scrubscrubscrub.com/c/review/" + publicId;
}
export function ReviewCollection() {
  const { sessionToken } = useAuth();
  const { t } = useTranslation();
  const data = useQuery(
    api.reviews.getCollection,
    sessionToken ? { sessionToken } : "skip",
  );
  const update = useMutation(api.reviews.setCollectionEnabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const change = async () => {
    setBusy(true);
    setMessage("");
    try {
      await update({ sessionToken: sessionToken!, enabled: !data?.enabled });
    } catch {
      setMessage(t("reviews.updateFailed"));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!data?.publicId) return;
    try {
      await navigator.clipboard.writeText(reviewCollectionUrl(data.publicId));
      setMessage(t("requests.copied"));
    } catch {
      setMessage(t("reviews.copyFailed"));
    }
  };
  return (
    <section id="review-collection" className="card mb-4 space-y-3">
      <h2 className="font-semibold">{t("reviews.collectionTitle")}</h2>
      <p className="text-sm text-gray-600">{t("reviews.collectionHelp")}</p>
      {data === undefined ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          <p>
            {t(
              !data.eligible
                ? "reviews.ineligible"
                : data.enabled
                  ? "reviews.enabled"
                  : "reviews.disabled",
            )}
          </p>
          <button
            type="button"
            className="btn-primary touch-target"
            disabled={busy || (!data.eligible && !data.enabled)}
            onClick={change}
          >
            {t(
              busy
                ? "common.saving"
                : data.enabled
                  ? "reviews.disable"
                  : "reviews.enable",
            )}
          </button>
          {data.publicId && (
            <>
              <p className="break-all rounded border bg-gray-50 p-3 font-mono text-sm">
                {reviewCollectionUrl(data.publicId)}
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  className="btn-secondary touch-target"
                  onClick={copy}
                >
                  {t("requests.copyLink")}
                </button>
                <a
                  className="btn-secondary touch-target"
                  href={reviewCollectionUrl(data.publicId)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t("reviews.open")}
                </a>
              </div>
            </>
          )}
        </>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}

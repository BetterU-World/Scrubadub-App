import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "wouter";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { FeedbackSection } from "./ClientPortalPage";
import { LanguageSwitcher } from "@/components/shared/LanguageSwitcher";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { siteAppearanceScope } from "@/lib/siteAppearanceScope";
export function reviewNonce() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function browserKey() {
  try {
    const key = "scrub_review_browser";
    const saved = localStorage.getItem(key);
    if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved;
    const nonce = reviewNonce();
    localStorage.setItem(key, nonce);
    return nonce;
  } catch {
    return reviewNonce();
  }
}
export function PublicReviewPage() {
  const { publicId = "" } = useParams<{ publicId: string }>();
  const { t, i18n } = useTranslation();
  const [refreshKey, setRefreshKey] = useState(0);
  const company = useQuery(api.reviews.getPublicCompany, {
    publicId,
    refreshKey,
  });
  const submit = useMutation(api.reviews.submitPublic);
  const [browser] = useState(browserKey);
  const [submission] = useState(reviewNonce);
  const [website, setWebsite] = useState("");
  useEffect(() => {
    if (!company) return;
    const timer = setTimeout(
      () => setRefreshKey((k) => k + 1),
      Math.max(1000, company.refreshAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [company]);
  return (
    <div
      {...siteAppearanceScope(company?.appearance)}
      className="site-form min-h-screen bg-gray-50"
      lang={i18n.resolvedLanguage ?? i18n.language}
    >
      <main className="mx-auto max-w-lg px-4 py-8">
        <div className="mb-4 flex justify-end">
          <LanguageSwitcher />
        </div>
        {company === undefined ? (
          <LoadingSpinner />
        ) : !company ? (
          <div className="card">
            <h1 className="text-xl font-semibold">
              {t("reviews.unavailable")}
            </h1>
            <p>{t("reviews.unavailableHelp")}</p>
          </div>
        ) : (
          <>
            <header className="mb-6 flex min-w-0 items-center gap-3">
              {company.companyLogoUrl && (
                <img
                  src={company.companyLogoUrl}
                  alt=""
                  className="h-12 w-12 object-contain"
                />
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-semibold">
                  {t("publicFeedback.title")}
                </h1>
                <p className="break-words">{company.companyName}</p>
              </div>
            </header>
            <p className="mb-4 text-sm text-gray-600">
              {t("reviews.publicUnverified")}
            </p>
            <div className="hidden" aria-hidden="true">
              <label>
                Website
                <input
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </label>
            </div>
            <FeedbackSection
              key={publicId}
              requireName
              onSubmit={(input) =>
                submit({
                  ...input,
                  publicId,
                  browserKey: browser,
                  submissionKey: submission,
                  website,
                })
              }
            />
          </>
        )}
      </main>
    </div>
  );
}

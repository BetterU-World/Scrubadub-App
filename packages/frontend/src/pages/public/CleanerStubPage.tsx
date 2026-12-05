import { usePublicRefresh } from "@/hooks/usePublicRefresh";
import { LanguageSwitcher } from "@/components/shared/LanguageSwitcher";
import { siteAppearanceScope } from "@/lib/siteAppearanceScope";
import type { MiniSiteAppearance } from "../../../api/_miniSiteAppearance";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toFriendlyMessage } from "@/lib/friendlyError";

function validationMessageKey(field: HTMLInputElement) {
  if (field.validity.valueMissing) return "publicHiring.required";
  if (field.type === "email" && field.validity.typeMismatch) return "publicHiring.invalidEmail";
}

export function CleanerStubPage() {
  const { refreshKey } = usePublicRefresh();
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const params = useParams<{ slug: string }>();
  const slug = params.slug ?? "";

  const site = useQuery(
    api.queries.companySites.getApplicationBySlug,
    slug ? { slug, refreshKey } : "skip"
  );

  const createLead = useMutation(
    api.mutations.cleanerLeads.createCleanerLeadBySlug
  );

  // Form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [hasCar, setHasCar] = useState(false);
  const [experience, setExperience] = useState("");
  const [availability, setAvailability] = useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    for (const field of formRef.current?.querySelectorAll("input") ?? []) {
      if (!field.validity.customError) continue;
      const key = validationMessageKey(field);
      field.setCustomValidity(key ? t(key) : "");
    }
  }, [t]);

  if (site === undefined) {
    return (
      <div className="min-h-screen bg-gray-50 flex justify-center items-center" lang={locale} role="status" aria-label={t("publicHiring.loading")}>
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (site === null) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center text-center px-4" lang={locale}>
        <h2 className="text-xl font-semibold text-gray-900 mb-2">
          {t("publicHiring.notFound")}
        </h2>
        <p className="text-gray-500">
          {t("publicHiring.notFoundHelp")}
        </p>
      </div>
    );
  }

  if (submitted) {
    return (
      <Shell slug={slug} websitePublished={site.websitePublished} brandName={site.brandName} appearance={site.appearance}>
        <div className="card text-center py-12">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary-100">
            <svg
              className="h-6 w-6 text-primary-600"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4.5 12.75l6 6 9-13.5"
              />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-gray-900 mb-2">
            {t("publicHiring.received")}
          </h2>
          <p className="text-gray-500 mb-6">
            {t("publicHiring.receivedHelp")}
          </p>
          {site.websitePublished && <a
            href={`/${slug}`}
            className="text-primary-600 hover:underline text-sm"
          >
            <span aria-hidden="true">&larr;</span> {t("publicHiring.back", { company: site.brandName })}
          </a>}
        </div>
      </Shell>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorKey("");
    setLoading(true);
    try {
      await createLead({
        slug,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        city: city.trim() || undefined,
        hasCar: hasCar || undefined,
        experience: experience.trim() || undefined,
        availability: availability.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setSubmitted(true);
    } catch (error) {
      const unavailable = error instanceof Error && /\bInvalid application link\b/i.test(error.message);
      setErrorKey(unavailable
        ? "publicHiring.invalidLink"
        : toFriendlyMessage(error, "publicHiring.submissionError", (key) => key));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Shell slug={slug} websitePublished={site.websitePublished} brandName={site.brandName} appearance={site.appearance}>
      {errorKey && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {t(errorKey)}
        </div>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onInvalid={(event) => {
          if (!(event.target instanceof HTMLInputElement)) return;
          const key = validationMessageKey(event.target);
          if (key) event.target.setCustomValidity(t(key));
        }}
        onInput={(event) => {
          if (event.target instanceof HTMLInputElement) event.target.setCustomValidity("");
        }}
        className="card space-y-5"
      >
        {/* Contact info */}
        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-gray-900">
            {t("publicHiring.info")}
          </legend>

          <div>
            <label htmlFor="hiring-name" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicHiring.name")}
            </label>
            <input
              id="hiring-name"
              className="input-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder={t("publicHiring.namePlaceholder")}
            />
          </div>

          <div>
            <label htmlFor="hiring-email" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicHiring.email")}
            </label>
            <input
              id="hiring-email"
              type="email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder={t("publicHiring.emailPlaceholder")}
            />
          </div>

          <div>
            <label htmlFor="hiring-phone" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicHiring.phone")}{" "}
              <span className="font-normal text-gray-400">{t("publicHiring.optional")}</span>
            </label>
            <input
              id="hiring-phone"
              type="tel"
              className="input-field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(555) 123-4567"
            />
          </div>

          <div>
            <label htmlFor="hiring-city" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicHiring.city")}{" "}
              <span className="font-normal text-gray-400">{t("publicHiring.optional")}</span>
            </label>
            <input
              id="hiring-city"
              className="input-field"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={t("publicHiring.cityPlaceholder")}
            />
          </div>
        </fieldset>

        {/* Experience & availability */}
        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-gray-900">
            {t("publicHiring.experienceAvailability")}
          </legend>

          <div>
            <label htmlFor="hiring-experience" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicHiring.experience")}{" "}
              <span className="font-normal text-gray-400">{t("publicHiring.optional")}</span>
            </label>
            <input
              id="hiring-experience"
              className="input-field"
              value={experience}
              onChange={(e) => setExperience(e.target.value)}
              placeholder={t("publicHiring.experiencePlaceholder")}
            />
          </div>

          <div>
            <label htmlFor="hiring-availability" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicHiring.availability")}{" "}
              <span className="font-normal text-gray-400">{t("publicHiring.optional")}</span>
            </label>
            <input
              id="hiring-availability"
              className="input-field"
              value={availability}
              onChange={(e) => setAvailability(e.target.value)}
              placeholder={t("publicHiring.availabilityPlaceholder")}
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="hasCar"
              checked={hasCar}
              onChange={(e) => setHasCar(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
            />
            <label htmlFor="hasCar" className="text-sm text-gray-700">
              {t("publicHiring.transport")}
            </label>
          </div>
        </fieldset>

        {/* Notes */}
        <div>
          <label htmlFor="hiring-notes" className="block text-sm font-medium text-gray-700 mb-1">
            {t("publicHiring.notes")}{" "}
            <span className="font-normal text-gray-400">{t("publicHiring.optional")}</span>
          </label>
          <textarea
            id="hiring-notes"
            className="input-field"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("publicHiring.notesPlaceholder")}
          />
        </div>

        {/* Submit */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            {loading && <LoadingSpinner size="sm" />}
            {t(loading ? "publicHiring.submitting" : "publicHiring.submit")}
          </button>
        </div>
      </form>
    </Shell>
  );
}

function Shell({
  slug,
  websitePublished,
  brandName,
  appearance,
  children,
}: {
  slug: string;
  websitePublished?: boolean;
  brandName: string;
  appearance?: MiniSiteAppearance;
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div {...siteAppearanceScope(appearance)} className="site-form min-h-screen bg-gray-50" lang={i18n.resolvedLanguage ?? i18n.language}>
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-lg mx-auto px-4 py-4 flex items-center gap-3">
          {websitePublished && <a
            href={`/${slug}`}
            className="shrink-0 p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
            aria-label={t("publicHiring.back", { company: brandName })}
          >
            <ArrowLeft aria-hidden="true" className="w-5 h-5" />
          </a>}
          <h1 className="min-w-0 break-words text-lg font-bold text-gray-900">
            {t("publicHiring.title", { company: brandName })}
          </h1>
        </div>
      </header>
      <main className="max-w-lg mx-auto px-4 py-8">{children}
        <p className="mt-6 text-sm text-gray-600">{t("connectSite.privacy")} <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">{t("connectSite.policy")}</a></p>
        <LanguageSwitcher />
      </main>
    </div>
  );
}

import { GuidedPublicRequest } from "./GuidedPublicRequest";
import { usePublicRefresh } from "@/hooks/usePublicRefresh";
import { LanguageSwitcher } from "@/components/shared/LanguageSwitcher";
import { siteAppearanceScope } from "@/lib/siteAppearanceScope";
import type { MiniSiteAppearance } from "../../../api/_miniSiteAppearance";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { companyLocalDate } from "../../../../../convex/lib/publicRequestSubmission";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { toFriendlyMessage } from "@/lib/friendlyError";
import { useTranslation } from "react-i18next";
import { formatPublicAddOnPrice, parsePublicAddOnSelections } from "@/lib/publicAddOnPresentation";

type RequestAddOn = {
  addOnId: string; name: string; description: string | null;
  pricingMethod: "flat" | "starting_at" | "per_unit";
  priceCents: number; unitLabel: string | null; selectionVersion: string;
};

const TIME_WINDOWS = [
  { value: "", label: "any" },
  { value: "morning", label: "morning" },
  { value: "afternoon", label: "afternoon" },
  { value: "evening", label: "evening" },
] as const;

const SERVICE_OPTIONS = [
  { value: "", label: "choose" },
  { value: "Standard Clean", label: "standard" },
  { value: "Deep Clean", label: "deep" },
  { value: "Turnover", label: "turnover" },
  { value: "Move In/Out", label: "move" },
  { value: "Maintenance", label: "maintenance" },
  { value: "Other", label: "other" },
] as const;

function validationMessageKey(field: HTMLInputElement) {
  const { valueMissing, typeMismatch, rangeUnderflow, rangeOverflow, stepMismatch, badInput } = field.validity;
  if (valueMissing) return "publicQuote.required";
  if (typeMismatch && field.type === "email") return "publicQuote.invalidEmail";
  if (field.type === "date" && (rangeUnderflow || badInput)) return "publicQuote.invalidDate";
  if (field.type === "number" && (rangeUnderflow || rangeOverflow || stepMismatch || badInput)) {
    return "publicQuote.invalidQuantity";
  }
}

export function PublicRequestPage() {
  const params = useParams<{ token: string }>();
  return <PublicRequestEntry key={params.token} token={params.token ?? ""} />;
}

function PublicRequestEntry({ token }: { token: string }) {
  const { refreshKey } = usePublicRefresh();
  const company = useQuery(api.queries.clientRequests.getCompanyByRequestToken, token ? {token, refreshKey} : "skip");
  const retained = useRef<NonNullable<typeof company>>();
  if (company?.configuredServices !== undefined) retained.current = company;
  const guided = retained.current;
  if (guided) return <Shell wide companyName={guided.companyName} appearance={guided.appearance}><GuidedPublicRequest branded={!!guided.appearance} token={token} services={guided.configuredServices ?? []} timezone={guided.timezone ?? "UTC"} available={company?.configuredServices !== undefined}/></Shell>;
  return <PublicRequestForm token={token}/>;
}

function PublicRequestForm({ token }: { token: string }) {
  const { refreshKey } = usePublicRefresh();
  const { t, i18n } = useTranslation();

  const companyQuery = useQuery(
    api.queries.clientRequests.getCompanyByRequestToken,
    token ? { token, refreshKey } : "skip"
  );
  const [recoveryCompany, setRecoveryCompany] = useState<typeof companyQuery>();
  const company = companyQuery ?? recoveryCompany ?? companyQuery;
  const availableAddOns = useQuery(
    (api as any).queries.companyAddOns.listPublic,
    token ? { publicRequestToken: token, refreshKey } : "skip"
  ) as RequestAddOn[] | undefined;

  const createRequest = useMutation(
    api.mutations.clientRequests.createClientRequestByToken
  );

  // Read service pre-selection from query param
  const [serviceFromParam] = useState(() => {
    const sp = new URLSearchParams(window.location.search);
    return sp.get("service") ?? "";
  });
  const [serviceIdParam] = useState(() => new URLSearchParams(window.location.search).get("serviceId") ?? "");
  const [configuredChoice, setConfiguredChoice] = useState<string | null>(null);
  const configured = company?.configuredServices;
  const matchingNames = configured?.filter(item => item.name.toLocaleLowerCase() === serviceFromParam.toLocaleLowerCase()) ?? [];
  const defaultChoice = serviceIdParam ? configured?.find(item => item.id === serviceIdParam)?.id ?? "" : matchingNames.length === 1 ? matchingNames[0].id : "";
  const activeChoice = configuredChoice ?? defaultChoice;

  // Form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [propertyName, setPropertyName] = useState("");
  const [requestedDate, setRequestedDate] = useState("");
  const [timeWindow, setTimeWindow] = useState("");
  const [selectedService, setSelectedService] = useState<string>(() => {
    if (!serviceFromParam) return "";
    // Try to match to a known service option
    const match = SERVICE_OPTIONS.find(
      (o) => o.value.toLowerCase() === serviceFromParam.toLowerCase()
    );
    return match ? match.value : "Other";
  });
  const [editedNotes, setEditedNotes] = useState<string>();
  const notes = editedNotes ?? (
    serviceFromParam && !SERVICE_OPTIONS.some((option) => option.value.toLowerCase() === serviceFromParam.toLowerCase())
      ? t("publicQuote.interest", { name: serviceFromParam })
      : ""
  );
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [selectedAddOns, setSelectedAddOns] = useState<Record<string, { selectionVersion: string; quantity?: number }>>(() =>
    Object.fromEntries(parsePublicAddOnSelections(window.location.search).slice(0, 20).map((selection) => [selection.companyAddOnId, { selectionVersion: selection.selectionVersion, quantity: selection.quantity }]))
  );

  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState("");
  const [submitted, setSubmitted] = useState(false);
  type Submission = FunctionArgs<typeof api.mutations.clientRequests.createClientRequestByToken>;
  const submissionRef = useRef<Submission | null>(null);
  const sendingRef = useRef(false);
  const [recovering, setRecovering] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    for (const field of formRef.current?.querySelectorAll("input") ?? []) {
      if (!field.validity.customError) continue;
      const key = validationMessageKey(field);
      field.setCustomValidity(key ? t(key) : "");
    }
  }, [t]);
  const addOnById = new Map((availableAddOns ?? []).map((addOn) => [addOn.addOnId, addOn]));
  const staleSelectionIds = Object.keys(selectedAddOns).filter((id) => {
    const current = addOnById.get(id);
    return !current || current.selectionVersion !== selectedAddOns[id].selectionVersion;
  });
  const priceLabel = (addOn: RequestAddOn) => formatPublicAddOnPrice(addOn, i18n.resolvedLanguage ?? i18n.language, {
    startingAt: (price) => t("publicSite.addOns.startingAt", { price }),
    perUnit: (price, unit) => t("publicSite.addOns.perUnit", { price, unit }),
  });

  // Loading state
  if (company === undefined) {
    return (
      <Shell>
        <div className="flex justify-center py-20" role="status" aria-label={t("publicQuote.loading")}>
          <LoadingSpinner size="lg" />
        </div>
      </Shell>
    );
  }

  // Invalid token
  if (company === null) {
    return (
      <Shell>
        <div className="card text-center py-12">
          <h2 className="text-xl font-semibold text-gray-900 mb-2">
            {t("publicQuote.expired")}
          </h2>
          <p className="text-gray-500">
            {t("publicQuote.expiredHelp")}
          </p>
        </div>
      </Shell>
    );
  }

  // Success state
  if (submitted) {
    return (
      <Shell companyName={company.companyName} appearance={company.appearance}>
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
            {t("publicQuote.received")}
          </h2>
          <p className="text-gray-500">
            {t("publicQuote.receivedHelp")}
          </p>
        </div>
      </Shell>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (sendingRef.current) return;
    setErrorKey("");
    if (!submissionRef.current && configured !== undefined && activeChoice && activeChoice !== "__custom" && !configured.some(item => item.id === activeChoice)) {
      setErrorKey("publicQuote.serviceHint"); return;
    }
    if (!submissionRef.current && staleSelectionIds.length) {
      setErrorKey("publicSite.addOns.reviewChanged");
      return;
    }
    sendingRef.current = true;
    setLoading(true);
    try {
      // Resolve the final service value
      const finalService = configured !== undefined
        ? configuredChoice === "__custom" || serviceIdParam && !configured.some(item => item.id === activeChoice)
          ? undefined
          : (configured.find(item => item.id === activeChoice)?.name ?? serviceFromParam) || undefined
        :
        selectedService === "Other"
          ? serviceFromParam || undefined
          : selectedService || undefined;

      submissionRef.current ??= {
        token,
        submissionKey: crypto.randomUUID(),
        requesterName: name.trim(),
        requesterEmail: email.trim().toLowerCase(),
        requesterPhone: phone.trim() || undefined,
        propertySnapshot: {
          address: address.trim(),
          name: propertyName.trim() || undefined,
        },
        requestedDate: requestedDate || undefined,
        timeWindow: timeWindow || undefined,
        notes: notes.trim() || undefined,
        requestedService: finalService,
        requestedServiceId: configured?.some(item => item.id === activeChoice) ? activeChoice : undefined,
        requestedAddOns: Object.entries(selectedAddOns).map(([companyAddOnId, selection]) => ({ companyAddOnId, ...selection })) as any,
        clientNotes: specialInstructions.trim() || undefined,
      };
      setRecoveryCompany(company);
      setRecovering(true);
      await createRequest(submissionRef.current);
      setSubmitted(true);
    } catch (err) {
      const data = err instanceof ConvexError ? err.data : undefined;
      if (data && typeof data === "object" && "code" in data && data.code === "PUBLIC_REQUEST_REJECTED") {
        submissionRef.current = null; setRecovering(false); setRecoveryCompany(undefined);
        const reason = "reason" in data ? data.reason : "";
        setErrorKey(reason === "rate_limited" ? "errors.rateLimited" : reason === "service_unavailable" ? "publicQuote.serviceHint"
          : reason === "add_on_changed" ? "publicSite.addOns.reviewChanged" : reason === "invalid_schedule" ? "publicQuote.invalidDate" : "publicQuote.submissionError");
      } else {
        setErrorKey(toFriendlyMessage(err, "publicQuote.submissionError", (key) => key));
      }
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <Shell companyName={company.companyName} appearance={company.appearance}>
      {errorKey && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {t(errorKey)}
        </div>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onInvalid={(event) => {
          const field = event.target;
          if (!(field instanceof HTMLInputElement)) return;
          const key = validationMessageKey(field);
          if (key) field.setCustomValidity(t(key));
        }}
        onInput={(event) => {
          if (event.target instanceof HTMLInputElement) event.target.setCustomValidity("");
        }}
        className="card space-y-5"
      >
        {recovering && !loading && <div role="status" className="rounded-lg border border-amber-300 p-3 text-sm">{t("publicQuote.retryOriginal")}</div>}
        <fieldset disabled={loading || recovering} className="min-w-0 space-y-5">
        {/* Contact info */}
        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-gray-900">
            {t("publicQuote.contact")}
          </legend>

          <div>
            <label htmlFor="quote-name" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.name")}
            </label>
            <input
              id="quote-name"
              className="input-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder={t("publicQuote.namePlaceholder")}
            />
          </div>

          <div>
            <label htmlFor="quote-email" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.email")}
            </label>
            <input
              id="quote-email"
              type="email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder={t("publicQuote.emailPlaceholder")}
            />
          </div>

          <div>
            <label htmlFor="quote-phone" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.phone")}{" "}
              <span className="font-normal text-gray-400">{t("publicQuote.optional")}</span>
            </label>
            <input
              id="quote-phone"
              type="tel"
              className="input-field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(555) 123-4567"
            />
          </div>
        </fieldset>

        {/* Service selection */}
        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-gray-900">{t("publicQuote.service")}</legend>
          <div>
            <label htmlFor="quote-servicePrompt" className="block text-sm font-medium text-gray-700 mb-1">{t("publicQuote.servicePrompt")}</label>
            <select id="quote-servicePrompt" className="input-field" value={configured !== undefined ? activeChoice : selectedService} onChange={(e) => configured !== undefined ? setConfiguredChoice(e.target.value) : setSelectedService(e.target.value)}>
              {configured !== undefined ? <>
                <option value="">{t("publicQuote.services.choose")}</option>
                {configured.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                <option value="__custom">{t("publicQuote.customRequest")}</option>
              </> : SERVICE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{t("publicQuote.services." + opt.label)}</option>)}
            </select>
            {configured !== undefined && (serviceIdParam && !configured.some(item => item.id === serviceIdParam) || serviceFromParam && matchingNames.length !== 1 && !serviceIdParam) && <p role="status" className="mt-2 text-sm text-gray-600">{t("publicQuote.serviceHint")}</p>}
            {configured?.find(item => item.id === activeChoice)?.description && <p className="mt-2 text-sm text-gray-600">{configured.find(item => item.id === activeChoice)!.description}</p>}
          </div>
          {serviceFromParam && (configured !== undefined ? !configured.some(item => item.id === activeChoice) : selectedService === "Other") && (
            <div className="p-3 bg-primary-50 border border-primary-200 rounded-lg text-sm text-primary-800">{t("publicQuote.requested")} <strong>{serviceFromParam}</strong></div>
          )}
        </fieldset>

        {(availableAddOns?.length ?? 0) > 0 && (
          <fieldset className="space-y-4">
            <legend className="text-sm font-semibold text-gray-900">{t("publicSite.addOns.title")}</legend>
            <p className="text-sm text-gray-500">{t("publicSite.addOns.requestHelp")}</p>
            <div className="space-y-3">
              {availableAddOns!.map((addOn) => {
                const selection = selectedAddOns[addOn.addOnId];
                const changed = selection && selection.selectionVersion !== addOn.selectionVersion;
                return (
                  <div key={addOn.addOnId} className={`rounded-lg border p-4 ${selection ? "border-primary-300 bg-primary-50/40" : "border-gray-200"}`}>
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                        checked={Boolean(selection)}
                        onChange={(event) => setSelectedAddOns((current) => {
                          if (!event.target.checked) { const next = { ...current }; delete next[addOn.addOnId]; return next; }
                          if (Object.keys(current).length >= 20) return current;
                          return { ...current, [addOn.addOnId]: { selectionVersion: addOn.selectionVersion, quantity: addOn.pricingMethod === "per_unit" ? 1 : undefined } };
                        })}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-gray-900">{addOn.name}</span>
                        <span className="block text-sm font-medium text-primary-600">{priceLabel(addOn)}</span>
                      </span>
                    </label>
                    {selection && addOn.pricingMethod === "per_unit" && (
                      <label className="mt-3 block text-sm text-gray-700">
                        {t("publicSite.addOns.quantity")}
                        <input type="number" min={1} max={999} step={1} className="input-field mt-1" value={selection.quantity ?? 1}
                          onChange={(event) => setSelectedAddOns((current) => ({ ...current, [addOn.addOnId]: { ...current[addOn.addOnId], quantity: Number(event.target.value) } }))} />
                      </label>
                    )}
                    {changed && (
                      <button type="button" className="mt-3 text-sm font-medium text-amber-700 underline" onClick={() => setSelectedAddOns((current) => ({ ...current, [addOn.addOnId]: { selectionVersion: addOn.selectionVersion, quantity: addOn.pricingMethod === "per_unit" ? Math.min(999, Math.max(1, current[addOn.addOnId]?.quantity ?? 1)) : undefined } }))}>
                        {t("publicSite.addOns.reviewUpdatedPrice")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {staleSelectionIds.some((id) => !addOnById.has(id)) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                {t("publicSite.addOns.unavailableSelection")}
                <button type="button" className="ml-2 font-medium underline" onClick={() => setSelectedAddOns((current) => Object.fromEntries(Object.entries(current).filter(([id]) => addOnById.has(id))))}>{t("publicSite.addOns.removeUnavailable")}</button>
              </div>
            )}
          </fieldset>
        )}

        {/* Property info */}
        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-gray-900">
            {t("publicQuote.property")}
          </legend>

          <div>
            <label htmlFor="quote-address" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.address")}
            </label>
            <input
              id="quote-address"
              className="input-field"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              required
              placeholder={t("publicQuote.addressPlaceholder")}
            />
          </div>

          <div>
            <label htmlFor="quote-propertyName" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.propertyName")}{" "}
              <span className="font-normal text-gray-400">{t("publicQuote.optional")}</span>
            </label>
            <input
              id="quote-propertyName"
              className="input-field"
              value={propertyName}
              onChange={(e) => setPropertyName(e.target.value)}
              placeholder={t("publicQuote.propertyPlaceholder")}
            />
          </div>
        </fieldset>

        {/* Scheduling */}
        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold text-gray-900">
            {t("publicQuote.schedule")}
          </legend>

          <div>
            <label htmlFor="quote-date" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.date")}
            </label>
            <input
              id="quote-date"
              type="date"
              className="input-field"
              value={requestedDate}
              onChange={(e) => setRequestedDate(e.target.value)}
              required
              min={companyLocalDate(company.timezone || "UTC")}
            />
          </div>

          <div>
            <label htmlFor="quote-timeWindow" className="block text-sm font-medium text-gray-700 mb-1">
              {t("publicQuote.timeWindow")}{" "}
              <span className="font-normal text-gray-400">{t("publicQuote.optional")}</span>
            </label>
            <select
              id="quote-timeWindow"
              className="input-field"
              value={timeWindow}
              onChange={(e) => setTimeWindow(e.target.value)}
            >
              {TIME_WINDOWS.map((tw) => (
                <option key={tw.value} value={tw.value}>
                  {t("publicQuote.windows." + tw.label)}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        {/* Notes */}
        <div>
          <label htmlFor="quote-notes" className="block text-sm font-medium text-gray-700 mb-1">
            {t("publicQuote.notes")}{" "}
            <span className="font-normal text-gray-400">{t("publicQuote.optional")}</span>
          </label>
          <textarea
            id="quote-notes"
            className="input-field"
            rows={3}
            value={notes}
            onChange={(e) => setEditedNotes(e.target.value)}
            placeholder={t("publicQuote.notesPlaceholder")}
          />
        </div>

        {/* Special instructions */}
        <div>
          <label htmlFor="quote-instructions" className="block text-sm font-medium text-gray-700 mb-1">
            {t("publicQuote.instructions")}{" "}
            <span className="font-normal text-gray-400">{t("publicQuote.optional")}</span>
          </label>
          <textarea
            id="quote-instructions"
            className="input-field"
            rows={2}
            value={specialInstructions}
            onChange={(e) => setSpecialInstructions(e.target.value)}
            placeholder={t("publicQuote.instructionsPlaceholder")}
            maxLength={2000}
          />
        </div>

        </fieldset>
        {/* Submit */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            {loading && <LoadingSpinner size="sm" />}
            {t(loading ? "publicQuote.submitting" : "publicQuote.submit")}
          </button>
        </div>
        {recovering && !loading && <button type="button" className="btn-secondary w-full" onClick={() => {
          if (window.confirm(t("publicQuote.startAgainWarning"))) { submissionRef.current = null; setRecoveryCompany(undefined); setRecovering(false); setErrorKey(""); }
        }}>{t("publicQuote.editAfterFailure")}</button>}
      </form>
    </Shell>
  );
}

/** Minimal page shell \u2014 no sidebar, no auth chrome. */
function Shell({
  wide = false,
  companyName,
  appearance,
  children,
}: {
  wide?: boolean;
  companyName?: string;
  appearance?: MiniSiteAppearance;
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div {...siteAppearanceScope(appearance)} className="site-form min-h-screen bg-gray-50" lang={i18n.resolvedLanguage ?? i18n.language}>
      <header className="bg-white border-b border-gray-200">
        <div className={`${wide ? "max-w-3xl" : "max-w-lg"} mx-auto px-4 py-4`}>
          <h1 className="text-lg font-bold text-gray-900">
            {t("publicQuote.title")}
            {companyName && (
              <span className="font-normal text-gray-500">
                {" "}
                &mdash; {companyName}
              </span>
            )}
          </h1>
        </div>
      </header>
      <main className={`${wide ? "max-w-3xl" : "max-w-lg"} mx-auto px-4 py-8`}>{children}
        <p className="mt-6 text-sm text-gray-600">{t("connectSite.privacy")} <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">{t("connectSite.policy")}</a></p>
        <LanguageSwitcher />
      </main>
    </div>
  );
}

import { usePublicRefresh } from "@/hooks/usePublicRefresh";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionArgs } from "convex/server";
import { useTranslation } from "react-i18next";
import {
  Home,
  Sparkles,
  Building2,
  KeyRound,
  Package,
  Shirt,
  Check,
} from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import {
  applicableQuestions,
  compatibleAnswers,
  allowedInterests,
  frequencies,
  normalizeGuided,
  snapshotGuided,
  type GuidedInput,
  type Category,
} from "../../../../../convex/lib/guidedIntake";
import {
  normalizePublicSubmission,
  companyLocalDate,
  validatePublicSchedule,
} from "../../../../../convex/lib/publicRequestSubmission";
import type { CompanyService } from "../../../../../convex/lib/companyServices";
import {
  formatPublicAddOnPrice,
  parsePublicAddOnSelections,
} from "@/lib/publicAddOnPresentation";
import { StructuredIntakeDetails } from "@/components/owner/StructuredIntakeDetails";
type Service = Pick<
  CompanyService,
  "id" | "name" | "category" | "icon" | "description"
>;
type AddOn = {
  addOnId: string;
  name: string;
  description: string | null;
  pricingMethod: "flat" | "starting_at" | "per_unit";
  priceCents: number;
  unitLabel: string | null;
  selectionVersion: string;
};
const icons = {
  home: Home,
  sparkles: Sparkles,
  building: Building2,
  key: KeyRound,
  box: Package,
  laundry: Shirt,
};
export function GuidedPublicRequest({
  token,
  services,
  timezone,
  available = true,
  branded = false,
}: {
  token: string;
  services: Service[];
  timezone: string;
  available?: boolean;
  branded?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? i18n.language).startsWith("es")
    ? "es"
    : "en";
  const params = new URLSearchParams(location.search);
  const hint = params.get("service") ?? "";
  const idHint = params.get("serviceId");
  const [choice, setChoice] = useState(() =>
    idHint
      ? (services.find((s) => s.id === idHint)?.id ?? "")
      : services.filter(
            (s) => s.name.toLocaleLowerCase() === hint.toLocaleLowerCase(),
          ).length === 1
        ? services.find(
            (s) => s.name.toLocaleLowerCase() === hint.toLocaleLowerCase(),
          )!.id
        : services.length
          ? ""
          : "__custom",
  );
  const [recovery, setRecovery] = useState<{
    services: Service[];
    addOns: AddOn[];
  }>();
  const service = (recovery?.services ?? services).find((s) => s.id === choice);
  const category: Category = service?.category ?? "custom";
  const [answers, setAnswers] = useState<GuidedInput["answers"]>([]);
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [preferences, setPreferences] = useState<GuidedInput["preferences"]>({
    dateFlexibility: "unsure",
    frequency: "unknown",
  });
  const [interests, setInterests] = useState<GuidedInput["interests"]>([]);
  const [date, setDate] = useState("");
  const [window, setWindow] = useState("");
  const [contact, setContact] = useState({
    name: "",
    email: "",
    phone: "",
    city: "",
    postalCode: "",
    address: "",
    method: "email" as "email" | "phone",
    notes: "",
  });
  const [selected, setSelected] = useState<
    Record<string, { selectionVersion: string; quantity?: number }>
  >(() =>
    Object.fromEntries(
      parsePublicAddOnSelections(location.search)
        .slice(0, 20)
        .map((s) => [
          s.companyAddOnId,
          { selectionVersion: s.selectionVersion, quantity: s.quantity },
        ]),
    ),
  );
  const { refreshKey } = usePublicRefresh();
  const liveCatalog = useQuery((api as any).queries.companyAddOns.listPublic, {
    publicRequestToken: token,
    refreshKey,
  }) as AddOn[] | undefined;
  const catalog = recovery?.addOns ?? liveCatalog;
  const submit = useMutation(
    api.mutations.clientRequests.createClientRequestByToken,
  );
  type Submission = FunctionArgs<
    typeof api.mutations.clientRequests.createClientRequestByToken
  >;
  const frozen = useRef<Submission | null>(null),
    sending = useRef(false);
  const [pending, setPending] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [success, setSuccess] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    heading.current?.focus();
  }, [step, success]);
  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);
  const questions = applicableQuestions(category, answers);
  const byId = new Map((catalog ?? []).map((a) => [a.addOnId, a]));
  const stale = Object.keys(selected).filter(
    (id) =>
      !byId.has(id) ||
      byId.get(id)!.selectionVersion !== selected[id].selectionVersion,
  );
  const price = (a: AddOn) =>
    formatPublicAddOnPrice(a, i18n.language, {
      startingAt: (p) => t("publicSite.addOns.startingAt", { price: p }),
      perUnit: (p, u) => t("publicSite.addOns.perUnit", { price: p, unit: u }),
    });
  const draft: GuidedInput = {
    version: 1,
    answers: compatibleAnswers(category, answers),
    contact: {
      city: contact.city,
      postalCode: contact.postalCode,
      method: contact.method,
    },
    preferences,
    interests,
  };
  const changeAnswer = (
    id: string,
    value: string | number | null | undefined,
  ) =>
    setAnswers((previous) =>
      compatibleAnswers(category, [
        ...previous.filter((a) => a.questionId !== id),
        ...(value === undefined ? [] : [{ questionId: id, value }]),
      ]),
    );
  const choose = (id: string) => {
    const next = services.find((s) => s.id === id)?.category ?? "custom";
    setChoice(id);
    setAnswers((old) => compatibleAnswers(next, old));
    setInterests((old) =>
      old.filter((x) => allowedInterests(next).includes(x)),
    );
    if (
      preferences.frequency === "quarterly" &&
      !["commercial", "carpet", "custom"].includes(next)
    )
      setPreferences((p) => ({ ...p, frequency: "unknown" }));
    setError("");
  };
  const go = (next: number) => {
    setError("");
    setStep(next);
  };
  function validateStep() {
    if (step === 0) {
      const missing = questions.find(
        (q) =>
          q.required &&
          !answers.some(
            (a) =>
              a.questionId === q.id &&
              a.value !== null &&
              (typeof a.value !== "string" || a.value.trim()),
          ),
      );
      if (missing) {
        setError("guided.answerError");
        document.getElementById("guided-" + missing.id)?.focus();
        return false;
      }
    }
    if (step === 2) {
      try {
        normalizePublicSubmission({
          requesterName: contact.name,
          requesterEmail: contact.email,
          requesterPhone: contact.phone,
        });
        snapshotGuided(normalizeGuided(draft), category, {
          phone: contact.phone,
          requestedDate:
            preferences.dateFlexibility === "preferred" ? date : undefined,
        });
      } catch {
        setError("guided.contactError");
        return false;
      }
    }

    if (step === 0 && (!choice || (choice !== "__custom" && !service))) {
      setError("guided.chooseService");
      return false;
    }
    if (step === 1) {
      if (stale.length) {
        setError("publicSite.addOns.reviewChanged");
        return false;
      }
      try {
        if (preferences.dateFlexibility === "preferred" && !date) throw Error();
        validatePublicSchedule(
          {
            requesterName: "",
            requesterEmail: "",
            requestedDate:
              preferences.dateFlexibility === "preferred" ? date : undefined,
            timeWindow: window,
          },
          timezone,
        );
      } catch {
        setError("publicQuote.invalidDate");
        return false;
      }
    }
    return true;
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (step < 3) {
      if (validateStep()) go(step + 1);
      return;
    }
    setError("");
    if (!frozen.current) {
      try {
        if (
          !available ||
          (choice !== "__custom" && !service) ||
          stale.length ||
          catalog === undefined
        )
          throw Error();
        const normalized = normalizeGuided(draft);
        snapshotGuided(normalized, category, {
          phone: contact.phone,
          requestedDate:
            preferences.dateFlexibility === "preferred" ? date : undefined,
        });
        validatePublicSchedule(
          {
            requesterName: contact.name,
            requesterEmail: contact.email,
            requestedDate:
              preferences.dateFlexibility === "preferred" ? date : undefined,
            timeWindow: window,
          },
          timezone,
        );
        setRecovery({ services, addOns: catalog });
        frozen.current = {
          token,
          submissionKey: crypto.randomUUID(),
          requesterName: contact.name,
          requesterEmail: contact.email,
          requesterPhone: contact.phone || undefined,
          propertySnapshot: { address: contact.address || undefined },
          requestedServiceId: service?.id,
          requestedService: service?.name,
          requestedDate:
            preferences.dateFlexibility === "preferred" ? date : undefined,
          timeWindow: window || undefined,
          notes: contact.notes || undefined,
          guidedIntake: normalized,
          requestedAddOns: Object.entries(selected).map(
            ([companyAddOnId, s]) => ({
              companyAddOnId: companyAddOnId as any,
              ...s,
            }),
          ),
        };
      } catch {
        setError("guided.reviewError");
        return;
      }
    }
    sending.current = true;
    setPending(true);
    setUncertain(true);
    try {
      await submit(frozen.current);
      setSuccess(true);
      setUncertain(false);
    } catch (e) {
      const data = e instanceof ConvexError ? e.data : undefined;
      if (
        data &&
        typeof data === "object" &&
        "code" in data &&
        data.code === "PUBLIC_REQUEST_REJECTED"
      ) {
        frozen.current = null;
        setRecovery(undefined);
        setUncertain(false);
        setError("guided.reviewError");
      } else setError("guided.uncertain");
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  if (success)
    return (
      <section className="card space-y-4 text-center py-10">
        <Check
          className="mx-auto h-12 w-12 text-primary-600"
          aria-hidden="true"
        />
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold">
          {t("publicQuote.received")}
        </h2>
        <p>{t("guided.success")}</p>
      </section>
    );
  if (!available && !uncertain)
    return (
      <section className="card">
        <h2>{t("publicQuote.expired")}</h2>
        <p>{t("publicQuote.expiredHelp")}</p>
      </section>
    );
  return (
    <div className="space-y-6">
      <p className="text-gray-600">{t("guided.intro")}</p>
      <nav aria-label={t("guided.progress")}>
        <ol className="grid grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((n) => (
            <li
              key={n}
              aria-current={n === step ? "step" : undefined}
              style={
                branded && n <= step
                  ? { borderTopColor: "var(--site-brand)" }
                  : undefined
              }
              className={`min-w-0 border-t-4 pt-2 text-xs sm:text-sm ${n <= step ? "border-primary-600 text-primary-700" : "border-gray-300 text-gray-600"}`}
            >
              <span className="block font-semibold">{n + 1}</span>
              {t(`guided.steps.${n}`)}
            </li>
          ))}
        </ol>
      </nav>
      <h2
        ref={heading}
        tabIndex={-1}
        className="text-2xl font-bold outline-offset-4"
      >
        {t(`guided.steps.${step}`)}
      </h2>
      {error && (
        <p
          ref={errorMessage}
          tabIndex={-1}
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-800"
        >
          {t(error)}
        </p>
      )}
      <form
        ref={form}
        onSubmit={send}
        className="card min-w-0 space-y-6"
        aria-busy={pending}
        onInvalid={(event) => {
          const field = event.target as HTMLInputElement;
          field.setCustomValidity(
            t(
              field.validity.valueMissing
                ? "publicQuote.required"
                : field.type === "email"
                  ? "publicQuote.invalidEmail"
                  : field.type === "date"
                    ? "publicQuote.invalidDate"
                    : "guided.numberError",
            ),
          );
        }}
        onInput={(event) => {
          const field = event.target as HTMLInputElement;
          if (typeof field.setCustomValidity === "function")
            field.setCustomValidity("");
        }}
      >
        <fieldset disabled={pending || uncertain} className="min-w-0 space-y-5">
          <legend className="sr-only">{t(`guided.steps.${step}`)}</legend>
          {step === 0 && (
            <>
              <fieldset className="space-y-3">
                <legend className="mb-3 font-semibold">
                  {t("guided.chooseService")}
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    ...services,
                    {
                      id: "__custom",
                      name: t("guided.custom"),
                      description: t("guided.customHelp"),
                      category: "custom" as const,
                      icon: "sparkles" as const,
                    },
                  ].map((s) => {
                    const Icon = icons[s.icon] ?? Sparkles;
                    return (
                      <label
                        key={s.id}
                        style={
                          branded
                            ? {
                                backgroundColor:
                                  choice === s.id
                                    ? "var(--site-tint)"
                                    : "var(--site-surface)",
                                color: "var(--site-text)",
                                borderColor:
                                  choice === s.id
                                    ? "var(--site-brand)"
                                    : "var(--site-border)",
                              }
                            : undefined
                        }
                        className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border-2 p-4 ${choice === s.id ? "border-primary-600 bg-primary-50" : "border-gray-300 bg-white"}`}
                      >
                        <input
                          className="mt-1 shrink-0"
                          required
                          type="radio"
                          name="guided-service"
                          value={s.id}
                          checked={choice === s.id}
                          onChange={() => choose(s.id)}
                        />
                        <span className="min-w-0">
                          <Icon
                            className="mb-2 h-6 w-6 text-primary-700"
                            aria-hidden="true"
                          />
                          <span className="block break-words font-semibold">
                            {s.name}
                          </span>
                          {s.description && (
                            <span className="mt-1 block break-words text-sm text-gray-600">
                              {s.description}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              {!!choice && (
                <fieldset className="space-y-4">
                  <legend className="mb-3 font-semibold">
                    {t("guided.property")}
                  </legend>
                  <p className="text-sm text-gray-600">
                    {t("guided.propertyHelp")}
                  </p>
                  {questions.map((q) => {
                    const value = answers.find(
                      (a) => a.questionId === q.id,
                    )?.value;
                    return (
                      <div key={q.id}>
                        <label
                          htmlFor={`guided-${q.id}`}
                          className="mb-1 block text-sm font-medium"
                        >
                          {q.label[lang]}
                          {q.unit ? ` (${t("guided.sqFt")})` : ""}
                          {q.required ? ` · ${t("guided.required")}` : ""}
                        </label>
                        {q.type === "select" ? (
                          <select
                            id={`guided-${q.id}`}
                            className="input-field"
                            required={q.required}
                            value={typeof value === "string" ? value : ""}
                            onChange={(e) => {
                              const fieldValue = e.currentTarget.value;
                              return changeAnswer(
                                q.id,
                                fieldValue || undefined,
                              );
                            }}
                          >
                            <option value="">{t("guided.choose")}</option>
                            {q.options?.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label[lang]}
                              </option>
                            ))}
                          </select>
                        ) : q.type === "text" ? (
                          <textarea
                            id={`guided-${q.id}`}
                            className="input-field"
                            required={q.required}
                            maxLength={1000}
                            rows={3}
                            value={typeof value === "string" ? value : ""}
                            onChange={(e) => {
                              const fieldValue = e.currentTarget.value;
                              return changeAnswer(
                                q.id,
                                fieldValue || undefined,
                              );
                            }}
                          />
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <input
                              id={`guided-${q.id}`}
                              className="input-field min-w-0 flex-1"
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={q.max}
                              step={q.step}
                              value={typeof value === "number" ? value : ""}
                              onChange={(e) => {
                                const fieldValue = e.currentTarget.value;
                                return changeAnswer(
                                  q.id,
                                  fieldValue === ""
                                    ? undefined
                                    : Number(fieldValue),
                                );
                              }}
                            />
                            <button
                              type="button"
                              className="btn-secondary min-h-11"
                              aria-pressed={value === null}
                              onClick={() => changeAnswer(q.id, null)}
                            >
                              {t("guided.unknown")}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </fieldset>
              )}
            </>
          )}
          {step === 1 && (
            <>
              <label className="block text-sm font-medium">
                {t("guided.dateChoice")}
                <select
                  className="input-field mt-1"
                  value={preferences.dateFlexibility}
                  onChange={(e) => {
                    const fieldValue = e.currentTarget.value;
                    setPreferences((p) => ({
                      ...p,
                      dateFlexibility:
                        fieldValue as GuidedInput["preferences"]["dateFlexibility"],
                    }));
                    setDate("");
                  }}
                >
                  {["preferred", "flexible", "unsure"].map((x) => (
                    <option key={x} value={x}>
                      {t(`guided.flexibility.${x}`)}
                    </option>
                  ))}
                </select>
              </label>
              {preferences.dateFlexibility === "preferred" && (
                <label className="block text-sm font-medium">
                  {t("publicQuote.date")}
                  <input
                    className="input-field mt-1"
                    type="date"
                    required
                    min={companyLocalDate(timezone)}
                    value={date}
                    onChange={(e) => {
                      const fieldValue = e.currentTarget.value;
                      return setDate(fieldValue);
                    }}
                  />
                </label>
              )}
              <p className="text-sm text-gray-600">{t("guided.dateHelp")}</p>
              <label className="block text-sm font-medium">
                {t("publicQuote.timeWindow")}
                <select
                  className="input-field mt-1"
                  value={window}
                  onChange={(e) => {
                    const fieldValue = e.currentTarget.value;
                    return setWindow(fieldValue);
                  }}
                >
                  <option value="">{t("publicQuote.windows.any")}</option>
                  {["morning", "afternoon", "evening"].map((x) => (
                    <option key={x} value={x}>
                      {t(`publicQuote.windows.${x}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                {t("guided.frequencyTitle")}
                <select
                  className="input-field mt-1"
                  value={preferences.frequency}
                  onChange={(e) => {
                    const fieldValue = e.currentTarget.value;
                    return setPreferences((p) => ({
                      ...p,
                      frequency:
                        fieldValue as GuidedInput["preferences"]["frequency"],
                      frequencyNotes: undefined,
                    }));
                  }}
                >
                  {frequencies
                    .filter(
                      (f) =>
                        f !== "quarterly" ||
                        ["commercial", "carpet", "custom"].includes(category),
                    )
                    .map((f) => (
                      <option key={f} value={f}>
                        {t(`guided.frequency.${f}`)}
                      </option>
                    ))}
                </select>
              </label>
              {preferences.frequency === "other" && (
                <label className="block text-sm font-medium">
                  {t("guided.frequencyNotes")}
                  <input
                    className="input-field mt-1"
                    required
                    maxLength={300}
                    value={preferences.frequencyNotes ?? ""}
                    onChange={(e) => {
                      const fieldValue = e.currentTarget.value;
                      return setPreferences((p) => ({
                        ...p,
                        frequencyNotes: fieldValue,
                      }));
                    }}
                  />
                </label>
              )}
              <p className="text-sm text-gray-600">
                {t("guided.frequencyHelp")}
              </p>
              <fieldset className="space-y-3">
                <legend className="mb-2 font-semibold">
                  {t("guided.extras")}
                </legend>
                {catalog === undefined ? (
                  <p role="status">{t("publicQuote.loading")}</p>
                ) : (
                  catalog.map((a) => (
                    <div
                      key={a.addOnId}
                      className="rounded-lg border border-gray-300 p-3"
                    >
                      <label className="flex min-h-11 gap-3">
                        <input
                          type="checkbox"
                          checked={!!selected[a.addOnId]}
                          onChange={(e) => {
                            const fieldChecked = e.currentTarget.checked;
                            return setSelected((old) => {
                              const next = { ...old };
                              if (fieldChecked)
                                next[a.addOnId] = {
                                  selectionVersion: a.selectionVersion,
                                  quantity:
                                    a.pricingMethod === "per_unit"
                                      ? 1
                                      : undefined,
                                };
                              else delete next[a.addOnId];
                              return next;
                            });
                          }}
                        />
                        <span className="min-w-0">
                          <span className="block break-words font-medium">
                            {a.name}
                          </span>
                          <span className="block break-words text-sm">
                            {a.description}
                          </span>
                          <span className="block text-sm text-gray-600">
                            {price(a)}
                          </span>
                        </span>
                      </label>
                      {selected[a.addOnId] &&
                        a.pricingMethod === "per_unit" && (
                          <label className="block text-sm">
                            {t("guided.quantity")} · {a.unitLabel}
                            <input
                              className="input-field mt-1"
                              type="number"
                              min={1}
                              max={999}
                              step={1}
                              required
                              value={selected[a.addOnId].quantity ?? 1}
                              onChange={(e) => {
                                const fieldValue = e.currentTarget.value;
                                return setSelected((old) => ({
                                  ...old,
                                  [a.addOnId]: {
                                    ...old[a.addOnId],
                                    quantity: Number(fieldValue),
                                  },
                                }));
                              }}
                            />
                          </label>
                        )}
                    </div>
                  ))
                )}
                {stale.length > 0 && (
                  <div role="alert">
                    <p>{t("publicSite.addOns.reviewChanged")}</p>
                    <button
                      type="button"
                      className="btn-secondary min-h-11"
                      onClick={() =>
                        setSelected((old) =>
                          Object.fromEntries(
                            Object.entries(old).filter(
                              ([id]) => !stale.includes(id),
                            ),
                          ),
                        )
                      }
                    >
                      {t("guided.removeUnavailable")}
                    </button>
                  </div>
                )}
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="mb-2 font-semibold">
                  {t("guided.interestsTitle")}
                </legend>
                {allowedInterests(category).map((x) => (
                  <label key={x} className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={interests.includes(x)}
                      onChange={(e) => {
                        const fieldChecked = e.currentTarget.checked;
                        return setInterests((old) =>
                          fieldChecked
                            ? [...old, x]
                            : old.filter((i) => i !== x),
                        );
                      }}
                    />
                    {t(`guided.interests.${x}`)}
                  </label>
                ))}
                <p className="text-sm text-gray-600">
                  {t("guided.interestsHelp")}
                </p>
              </fieldset>
            </>
          )}
          {step === 2 && (
            <>
              {(
                [
                  ["name", "guided.fullName", "text", "name"],
                  ["email", "publicQuote.email", "email", "email"],
                  ["phone", "publicQuote.phone", "tel", "tel"],
                  ["city", "guided.city", "text", "address-level2"],
                  ["postalCode", "guided.postalCode", "text", "postal-code"],
                  ["address", "guided.address", "text", "street-address"],
                ] as const
              ).map(([key, label, type, auto]) => (
                <label key={key} className="block text-sm font-medium">
                  {t(label)}
                  {key === "address" ? ` · ${t("guided.optional")}` : ""}
                  <input
                    id={`guided-${key}`}
                    className="input-field mt-1"
                    type={type}
                    autoComplete={auto}
                    required={
                      ["name", "email", "city", "postalCode"].includes(key) ||
                      (key === "phone" && contact.method === "phone")
                    }
                    maxLength={
                      key === "postalCode"
                        ? 24
                        : key === "city"
                          ? 120
                          : key === "address"
                            ? 500
                            : key === "phone"
                              ? 80
                              : 200
                    }
                    value={contact[key]}
                    onChange={(e) => {
                      const fieldValue = e.currentTarget.value;
                      return setContact((p) => ({ ...p, [key]: fieldValue }));
                    }}
                  />
                </label>
              ))}
              <label className="block text-sm font-medium">
                {t("guided.contactMethod")}
                <select
                  className="input-field mt-1"
                  value={contact.method}
                  onChange={(e) => {
                    const fieldValue = e.currentTarget.value;
                    return setContact((p) => ({
                      ...p,
                      method: fieldValue as "email" | "phone",
                    }));
                  }}
                >
                  {["email", "phone"].map((m) => (
                    <option key={m} value={m}>
                      {t(`guided.method.${m}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                {t("common.notes")}
                <textarea
                  className="input-field mt-1"
                  rows={3}
                  maxLength={2000}
                  value={contact.notes}
                  onChange={(e) => {
                    const fieldValue = e.currentTarget.value;
                    return setContact((p) => ({ ...p, notes: fieldValue }));
                  }}
                />
              </label>
              <p className="text-sm text-gray-600">{t("guided.privacy")}</p>
            </>
          )}
          {step === 3 && (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-semibold break-words">
                  {service?.name ?? t("guided.custom")}
                </h3>
                <button
                  type="button"
                  className="min-h-11 shrink-0 text-primary-700 underline"
                  onClick={() => go(0)}
                >
                  {t("guided.editService")}
                </button>
              </div>
              <StructuredIntakeDetails
                includePreferences={false}
                includeContact={false}
                intake={{
                  ...draft,
                  category,
                  configurationVersion: 1,
                  questions: questions
                    .filter((q) =>
                      draft.answers.some((a) => a.questionId === q.id),
                    )
                    .map((q) => ({
                      id: q.id,
                      label: q.label,
                      unit: q.unit,
                      options: q.options ?? [],
                    })),
                  propertyFacts: {
                    source: "customer_reported",
                    approximate: true,
                  },
                }}
              />
              <section className="space-y-2">
                <h3 className="font-semibold">{t("guided.preferences")}</h3>
                <p>{t(`guided.flexibility.${preferences.dateFlexibility}`)}</p>
                <p>{t(`guided.frequency.${preferences.frequency}`)}</p>
                {preferences.frequencyNotes && (
                  <p className="break-words">{preferences.frequencyNotes}</p>
                )}
                {preferences.dateFlexibility === "preferred" && <p>{date}</p>}
                {window && <p>{t(`publicQuote.windows.${window}`)}</p>}
                {Object.entries(selected).map(([id, s]) => (
                  <p key={id} className="break-words">
                    {byId.get(id)?.name ?? t("guided.removeUnavailable")}{" "}
                    {s.quantity ? `× ${s.quantity}` : ""}{" "}
                    {byId.has(id) ? price(byId.get(id)!) : ""}
                  </p>
                ))}
                <button
                  type="button"
                  className="min-h-11 text-primary-700 underline"
                  onClick={() => go(1)}
                >
                  {t("guided.editPreferences")}
                </button>
              </section>
              <section className="space-y-2 break-words">
                <h3 className="font-semibold">{t("guided.contactTitle")}</h3>
                <p>
                  {t("guided.contactBy")} {t(`guided.method.${contact.method}`)}
                </p>
                <p>{contact.name}</p>
                <p>{contact.email}</p>
                <p>{contact.phone}</p>
                <p>{contact.address}</p>
                <p>
                  {contact.city} {contact.postalCode}
                </p>
                <p className="whitespace-pre-wrap">{contact.notes}</p>
                <button
                  type="button"
                  className="min-h-11 text-primary-700 underline"
                  onClick={() => go(2)}
                >
                  {t("guided.editContact")}
                </button>
              </section>
              <p className="text-sm text-gray-600">{t("guided.quoteHelp")}</p>
            </div>
          )}
        </fieldset>
        <div className="flex flex-wrap justify-between gap-3">
          {step > 0 && (
            <button
              type="button"
              className="btn-secondary min-h-11"
              disabled={pending || uncertain}
              onClick={() => go(step - 1)}
            >
              {t("guided.back")}
            </button>
          )}
          <button
            type="submit"
            className="btn-primary min-h-11 flex-1 sm:flex-none"
            disabled={pending || (step === 1 && catalog === undefined)}
          >
            {t(
              pending
                ? "publicQuote.submitting"
                : uncertain
                  ? "guided.retry"
                  : step === 3
                    ? "publicQuote.submit"
                    : "guided.continue",
            )}
          </button>
        </div>
        {uncertain && !pending && (
          <button
            type="button"
            className="btn-secondary min-h-11 w-full"
            onClick={() => {
              if (globalThis.confirm(t("publicQuote.startAgainWarning"))) {
                frozen.current = null;
                setUncertain(false);
                setError("");
              }
            }}
          >
            {t("publicQuote.editAfterFailure")}
          </button>
        )}
      </form>
    </div>
  );
}

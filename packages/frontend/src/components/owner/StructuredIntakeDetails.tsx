import { useTranslation } from "react-i18next";
import type { GuidedSnapshot } from "../../../../../convex/lib/guidedIntake";
export function StructuredIntakeDetails({
  intake,
  includePreferences = true,
  includeContact = true,
}: {
  intake: GuidedSnapshot;
  includePreferences?: boolean;
  includeContact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage ?? i18n.language).startsWith("es")
    ? "es"
    : "en";
  return (
    <section className="min-w-0 space-y-4" aria-label={t("guided.reported")}>
      <div>
        <h3 className="font-semibold">{t("guided.reported")}</h3>
        <p className="text-sm text-gray-600">{t("guided.unverified")}</p>
      </div>
      <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
        {intake.answers.map((a) => {
          const q = intake.questions.find((q) => q.id === a.questionId);
          if (!q) return null;
          const option = q.options.find((o) => o.id === a.value);
          return (
            <div key={q.id} className="min-w-0">
              <dt className="text-sm text-gray-600">{q.label[lang]}</dt>
              <dd className="whitespace-pre-wrap break-words font-medium">
                {a.value === null
                  ? t("guided.unknown")
                  : option
                    ? option.label[lang]
                    : typeof a.value === "number"
                      ? new Intl.NumberFormat(lang).format(a.value)
                      : a.value}
                {q.unit ? ` ${t("guided.sqFt")}` : ""}
              </dd>
            </div>
          );
        })}
      </dl>
      {(includePreferences || includeContact) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {includePreferences && (
            <div>
              <h4 className="font-medium">{t("guided.preferences")}</h4>
              <p>
                {t(`guided.flexibility.${intake.preferences.dateFlexibility}`)}
              </p>
              <p>{t(`guided.frequency.${intake.preferences.frequency}`)}</p>
              <p className="break-words">{intake.preferences.frequencyNotes}</p>
            </div>
          )}
          {includeContact && (
            <div>
              <h4 className="font-medium">{t("guided.location")}</h4>
              <p className="break-words">
                {intake.contact.city} · {intake.contact.postalCode}
              </p>
              <p>
                {t("guided.contactBy")}{" "}
                {t(`guided.method.${intake.contact.method}`)}
              </p>
            </div>
          )}
        </div>
      )}
      {!!intake.interests.length && (
        <div>
          <h4 className="font-medium">{t("guided.interestsTitle")}</h4>
          <p>
            {intake.interests.map((x) => t(`guided.interests.${x}`)).join(", ")}
          </p>
          <p className="text-sm text-gray-600">{t("guided.interestsHelp")}</p>
        </div>
      )}
    </section>
  );
}

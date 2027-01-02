import { useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  WorkView,
  Observations,
  workEstimate,
} from "../../../../../convex/lib/estimatingWorkspaceModel";
import {
  factFields,
  type RequestFactUse,
} from "../../../../../convex/lib/guidedIntake";
import type { Infer } from "convex/values";
import { StructuredIntakeDetails } from "./StructuredIntakeDetails";
type Estimate = Infer<typeof workEstimate>;
export function ReportedFactReview({
  row,
  estimate,
  observations,
  disabled,
  onEstimate,
  onObservations,
}: {
  row: WorkView;
  estimate: Estimate;
  observations: Observations;
  disabled: boolean;
  onEstimate: (e: Estimate) => void;
  onObservations: (o: Observations) => void;
}) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<string[]>([]);
  const intake = row.reportedIntake;
  if (!intake || !row.reportedRequestId) return null;
  const display = (
    field: (typeof factFields)[number],
    value: number | undefined,
  ) =>
    value === undefined
      ? t("guided.unknown")
      : new Intl.NumberFormat(i18n.language).format(
          field === "areaHundredths"
            ? value / 100
            : field === "bathHalves"
              ? value / 2
              : value,
        );
  const fields = factFields.filter(
    (f) => intake.propertyFacts[f] !== undefined,
  );
  const chosen = fields.filter((f) => selected.includes(f));
  const use = (previous: RequestFactUse | undefined): RequestFactUse => ({
    requestId: row.reportedRequestId!,
    fields: [
      ...new Set([
        ...(previous && previous.requestId === row.reportedRequestId
          ? previous.fields
          : []),
        ...chosen,
      ]),
    ],
  });
  return (
    <section className="card min-w-0 space-y-4">
      <StructuredIntakeDetails intake={intake} />
      <h3 className="font-semibold">{t("guided.applyTitle")}</h3>
      <p className="text-sm text-gray-600">{t("guided.applyHelp")}</p>
      {fields.map((field) => (
        <label
          key={field}
          className="block min-w-0 rounded-lg border border-gray-300 p-3"
        >
          <span className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              checked={selected.includes(field)}
              disabled={disabled}
              onChange={(e) => {
                const fieldChecked = e.currentTarget.checked;
                return setSelected((old) =>
                  fieldChecked
                    ? [...old, field]
                    : old.filter((f) => f !== field),
                );
              }}
            />
            <span className="font-medium">
              {t(`guided.facts.${field}`)}:{" "}
              {display(field, intake.propertyFacts[field])}
            </span>
          </span>
          <span className="block text-sm text-gray-600">
            {t("guided.currentEstimate")}:{" "}
            {display(field, estimate.input[field])} · {t("guided.existingFact")}
            : {display(field, row.facts[field]?.value)}
            {row.facts[field]?.alternative
              ? ` / ${display(field, row.facts[field]?.alternative?.value)}`
              : ""}
          </span>
          <span className="block text-sm text-gray-600">
            {t("guided.currentWalkthrough")}:{" "}
            {display(
              field,
              field === "areaHundredths"
                ? observations.squareFootage === undefined
                  ? undefined
                  : Math.round(observations.squareFootage * 100)
                : field === "bathHalves"
                  ? observations.bathrooms === undefined
                    ? undefined
                    : Math.round(observations.bathrooms * 2)
                  : observations.bedrooms,
            )}
          </span>
        </label>
      ))}
      {!!fields.length && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="btn-secondary min-h-11"
            disabled={disabled || !chosen.length}
            onClick={() => {
              const input = { ...estimate.input };
              for (const f of chosen) input[f] = intake.propertyFacts[f];
              onEstimate({
                ...estimate,
                input,
                customerFactUse: use(estimate.customerFactUse),
              });
              setSelected([]);
            }}
          >
            {t("guided.applyEstimate")}
          </button>
          <button
            type="button"
            className="btn-secondary min-h-11"
            disabled={disabled || !chosen.length}
            onClick={() => {
              const next = { ...observations };
              for (const f of chosen) {
                const value = intake.propertyFacts[f]!;
                if (f === "areaHundredths") next.squareFootage = value / 100;
                else if (f === "bathHalves") next.bathrooms = value / 2;
                else next.bedrooms = value;
              }
              onObservations({
                ...next,
                customerFactUse: use(observations.customerFactUse),
              });
              setSelected([]);
            }}
          >
            {t("guided.applyWalkthrough")}
          </button>
        </div>
      )}
      <p className="text-sm text-gray-600">{t("guided.frequencyHelp")}</p>
    </section>
  );
}

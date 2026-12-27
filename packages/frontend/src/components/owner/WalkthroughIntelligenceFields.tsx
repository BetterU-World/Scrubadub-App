import { useTranslation } from "react-i18next";
import {
  groupsForPropertyIntelligenceType,
  propertyTypeFromWalkthroughType,
  PROPERTY_INTELLIGENCE_FIELD_SET_VERSION,
  type StructuredPropertyResponse,
} from "./propertyTypeFieldDefinitions";
import type { Observations } from "../../../../../convex/lib/estimatingWorkspaceModel";
// These keys already belong to a linked property's canonical record.
export const linkedPropertyIntelligenceKeys = new Set([
  "bedCount",
  "amenities",
  "accessInstructions",
  "pillowCount",
  "sheetSets",
  "towelCount",
  "restroomCount",
  "trashCanCount",
]);
export function WalkthroughIntelligenceFields({
  value,
  onChange,
  linkedProperty,
}: {
  value: Observations;
  onChange: (value: Observations) => void;
  linkedProperty: boolean;
}) {
  const { t } = useTranslation();
  const groups = groupsForPropertyIntelligenceType(
    propertyTypeFromWalkthroughType(value.walkthroughType ?? "custom"),
  );
  function set(response: StructuredPropertyResponse) {
    onChange({
      ...value,
      fieldSetVersion: PROPERTY_INTELLIGENCE_FIELD_SET_VERSION,
      structuredResponses: [
        ...(value.structuredResponses ?? []).filter(
          (item) => item.key !== response.key,
        ),
        response,
      ],
    });
  }
  return (
    <details>
      <summary className="cursor-pointer min-h-11 py-3 font-medium">
        {t("propertyIntelligence.title")}
      </summary>
      <div className="space-y-4">
        {groups.map((group) => (
          <section key={group.key} className="space-y-3">
            <h3 className="text-sm font-semibold">{t(group.titleKey)}</h3>
            {group.fields
              .filter(
                (field) =>
                  !linkedProperty ||
                  !linkedPropertyIntelligenceKeys.has(field.key),
              )
              .map((field) => {
                const response = value.structuredResponses?.find(
                  (item) => item.key === field.key,
                );
                const base = {
                  key: field.key,
                  groupKey: field.groupKey,
                  valueType: field.valueType,
                };
                if (field.valueType === "boolean")
                  return (
                    <label
                      key={field.key}
                      className="flex min-h-11 items-center gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={response?.booleanValue ?? false}
                        onChange={(e) =>
                          set({ ...base, booleanValue: e.target.checked })
                        }
                      />
                      {t(field.labelKey)}
                    </label>
                  );
                if (field.valueType === "multi_select")
                  return (
                    <fieldset key={field.key}>
                      <legend className="text-sm">{t(field.labelKey)}</legend>
                      <div className="flex flex-wrap gap-2">
                        {field.options?.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={
                              response?.stringValues?.includes(option.value) ??
                              false
                            }
                            className="btn-secondary min-h-11"
                            onClick={() =>
                              set({
                                ...base,
                                stringValues: response?.stringValues?.includes(
                                  option.value,
                                )
                                  ? response.stringValues.filter(
                                      (v) => v !== option.value,
                                    )
                                  : [
                                      ...(response?.stringValues ?? []),
                                      option.value,
                                    ],
                              })
                            }
                          >
                            {t(option.labelKey)}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  );
                if (field.valueType === "select")
                  return (
                    <label key={field.key} className="block text-sm">
                      {t(field.labelKey)}
                      <select
                        className="input-field mt-1"
                        value={response?.stringValues?.[0] ?? ""}
                        onChange={(e) =>
                          set({
                            ...base,
                            stringValues: e.target.value
                              ? [e.target.value]
                              : [],
                          })
                        }
                      >
                        <option value="">{t("workspace.optional")}</option>
                        {field.options?.map((option) => (
                          <option key={option.value} value={option.value}>
                            {t(option.labelKey)}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                return (
                  <label key={field.key} className="block text-sm">
                    {t(field.labelKey)}
                    <input
                      className="input-field mt-1"
                      type={field.valueType === "number" ? "number" : "text"}
                      min={0}
                      maxLength={4000}
                      value={
                        field.valueType === "number"
                          ? (response?.numberValue ?? "")
                          : (response?.textValue ?? "")
                      }
                      onChange={(e) =>
                        set({
                          ...base,
                          ...(field.valueType === "number"
                            ? {
                                numberValue:
                                  e.target.value === ""
                                    ? undefined
                                    : Number(e.target.value),
                              }
                            : { textValue: e.target.value }),
                        })
                      }
                    />
                  </label>
                );
              })}
          </section>
        ))}
      </div>
    </details>
  );
}

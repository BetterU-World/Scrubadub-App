import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { OrderButtons } from "../../pages/owner/MiniSiteSectionEditor";
type Selection = Id<"clientFeedback">[] | undefined;
export function TestimonialPicker({
  sessionToken,
  value,
  onChange,
}: {
  sessionToken: string | null | undefined;
  value: Selection;
  onChange: (value: Selection) => void;
}) {
  const { t } = useTranslation();
  const data = useQuery(
    api.testimonialSelections.options,
    sessionToken ? { sessionToken, selected: value } : "skip",
  );
  const items = data?.items ?? [],
    manual = value !== undefined;
  return (
    <div className="space-y-3 min-w-0" data-testimonial-picker>
      <p className="text-sm text-gray-600">{t("testimonialPicker.help")}</p>
      <label className="block text-sm font-medium">
        {t("testimonialPicker.mode")}
        <select
          className="input-field mt-1"
          disabled={!data || (!manual && !data.available)}
          value={manual ? "selected" : "automatic"}
          onChange={(e) =>
            onChange(
              e.target.value === "automatic"
                ? undefined
                : items.slice(0, 6).map((r) => r.id),
            )
          }
        >
          <option value="automatic">{t("testimonialPicker.automatic")}</option>
          <option value="selected">{t("testimonialPicker.selected")}</option>
        </select>
      </label>
      {!data ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          {!data.available && (
            <p role="status">{t("testimonialPicker.unavailable")}</p>
          )}
          {manual && (
            <>
              <p className="text-sm">{t("testimonialPicker.orderHelp")}</p>
              <button
                type="button"
                className="btn-secondary touch-target"
                onClick={() => onChange([])}
              >
                {t("testimonialPicker.clear")}
              </button>
              {!value.length && (
                <p role="status">{t("testimonialPicker.empty")}</p>
              )}
              <ol className="space-y-2">
                {value.map((id, index) => {
                  const row = items.find((r) => r.id === id);
                  return (
                    <li
                      key={id}
                      className="rounded-lg border p-3 space-y-2 min-w-0"
                    >
                      <p className="break-words">
                        {row
                          ? `${row.displayName} · ${row.rating}/5`
                          : t("testimonialPicker.withdrawn")}
                      </p>
                      {row?.comment && (
                        <p className="text-sm break-words line-clamp-3">
                          {row.comment}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 items-center">
                        <OrderButtons
                          label={
                            row?.displayName ?? t("testimonialPicker.withdrawn")
                          }
                          index={index}
                          count={value.length}
                          onMove={(offset) => {
                            const next = [...value];
                            [next[index], next[index + offset]] = [
                              next[index + offset],
                              next[index],
                            ];
                            onChange(next);
                          }}
                        />
                        <button
                          type="button"
                          className="btn-secondary touch-target"
                          aria-label={t("testimonialPicker.removeNamed", {
                            name:
                              row?.displayName ??
                              t("testimonialPicker.withdrawn"),
                          })}
                          onClick={() =>
                            onChange(value.filter((item) => item !== id))
                          }
                        >
                          {t("testimonialPicker.remove")}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
          {data.available && (
            <p className="text-sm text-gray-600">
              {t("testimonialPicker.bounded")}
            </p>
          )}
          {!items.length && data.available && (
            <p role="status">{t("testimonialPicker.noEligible")}</p>
          )}
          {manual && (
            <ul className="space-y-2">
              {items
                .filter((row) => !value.includes(row.id))
                .map((row) => (
                  <li key={row.id}>
                    <label className="flex items-start gap-3 rounded-lg border p-3 min-h-11">
                      <input
                        type="checkbox"
                        disabled={value.length >= 24}
                        checked={false}
                        onChange={() => onChange([...value, row.id])}
                      />
                      <span className="min-w-0 break-words">
                        <strong>
                          {row.displayName} · {row.rating}/5
                        </strong>
                        {row.comment && (
                          <span className="block text-sm line-clamp-3">
                            {row.comment}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

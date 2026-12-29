import { useTranslation } from "react-i18next";
import type { QuoteBreakdown } from "../../../../../convex/lib/estimateAddOns";

export function EstimateQuoteBreakdown({
  quote,
  basis,
  locale,
}: {
  quote: QuoteBreakdown;
  basis: "per_service" | "one_time" | "monthly";
  locale?: "en" | "es";
}) {
  const { t: translate, i18n } = useTranslation();
  const t = (key: string) => translate(key, { lng: locale ?? i18n?.language });
  const money = (n: number) =>
    new Intl.NumberFormat(locale ?? i18n.language, {
      style: "currency",
      currency: "USD",
    }).format(n / 100);
  const amount = (b: QuoteBreakdown["extras"]["one_time"]) =>
    b.pendingCount
      ? t("estimateExtras.atLeast") + " " + money(b.lowerBoundCents)
      : money(b.knownCents);
  return (
    <div
      className="space-y-2 text-sm"
      aria-label={t("estimateExtras.breakdown")}
    >
      <p className="font-semibold">{t("estimateExtras.breakdown")}</p>
      <p>
        {t("workspace.baseOnly")}:{" "}
        {quote.baseComplete
          ? money(quote.baseCents!)
          : t("workspace.incomplete")}{" "}
        · {t("workspace.basis." + basis)}
      </p>
      {(["per_service", "one_time", "monthly"] as const).map((b) => (
        <p key={b}>
          {t("estimateExtras.buckets." + b)}: {amount(quote.extras[b])}
        </p>
      ))}
      {quote.baseComplete && (
        <p className="font-semibold">
          {t("estimateExtras.totalForBasis")}: {amount(quote.totals[basis])} ·{" "}
          {t("workspace.basis." + basis)}
        </p>
      )}
      {!!quote.unresolvedCount && (
        <p role="status" className="text-amber-800">
          {t("estimateExtras.provisional")}
        </p>
      )}
      {quote.firstService && quote.baseComplete && (
        <div className="border-t pt-2">
          <p>
            {t("estimateExtras.firstTotal")}: {amount(quote.firstService.first)}
          </p>
          <p>
            {t("estimateExtras.subsequentTotal")}:{" "}
            {amount(quote.firstService.subsequent)}
          </p>
          <p>
            {t("estimateExtras.separateOnce")}:{" "}
            {amount(quote.firstService.separateOneTime)}
          </p>
        </div>
      )}
      <p className="text-xs text-gray-600">{t("estimateExtras.periodHelp")}</p>
    </div>
  );
}

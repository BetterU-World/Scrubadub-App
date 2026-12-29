import { useTranslation } from "react-i18next";
import type { Infer } from "convex/values";
import type { recurringProposalQuote } from "../../../../../convex/lib/proposalWorkspaceModel";
import { proposalAddOnLineAmount } from "../../../../../convex/lib/proposalAddOnLineItems";
import { EstimateQuoteBreakdown } from "./EstimateQuoteBreakdown";
export type RecurringProposalQuote = Infer<typeof recurringProposalQuote>;
export function ProposalRecurringQuote({ quote, locale }: { quote: RecurringProposalQuote; locale?: "en" | "es" }) {
  const { t: translate, i18n } = useTranslation();
  const t = (key: string) => translate(key, { lng: locale ?? i18n?.language });
  const money = (n: number | null) => n === null ? t("estimateExtras.pending") : new Intl.NumberFormat(locale ?? i18n?.language, { style: "currency", currency: "USD" }).format(n / 100);
  return <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
    <h3 className="font-semibold">{t("proposalDelivery.recurringPreview")}</h3><p>{t("proposalDelivery.missing.recurring")}</p>
    <EstimateQuoteBreakdown quote={quote.quote} basis={quote.basis} locale={locale} />
    <ul className="space-y-1">{quote.selections.map(selection => <li key={selection.line.lineItemId}>{selection.line.name} · {money(proposalAddOnLineAmount(selection.line))} · {t(`workspace.basis.${selection.chargeBasis}`)}{selection.firstService ? ` · ${t("proposalDelivery.firstOnly")}` : ""}</li>)}</ul>
  </section>;
}

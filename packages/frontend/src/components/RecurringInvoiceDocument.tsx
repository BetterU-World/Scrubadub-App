import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { printProposalDocument } from "./printProposalDocument";
export type RecurringInvoiceSummary = { kind: "service" | "monthly"; scope: string; address: string; timezone: string;
  serviceDate?: string; periodStart?: string; periodEndExclusive?: string; lines: { name: string; cents: number }[] };
/** Only explicitly projected, frozen public fields enter the print/PDF copy. */
export function RecurringInvoiceDocument({ summary, number, customer, totalCents }: { summary: RecurringInvoiceSummary; number: string; customer: string; totalCents: number }) {
  const { t, i18n } = useTranslation(), ref = useRef<HTMLElement>(null), [blocked, setBlocked] = useState(false);
  const locale = i18n?.language?.startsWith("es") ? "es" : "en";
  const money = (cents: number) => new Intl.NumberFormat(locale === "es" ? "es-US" : "en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const end = summary.periodEndExclusive ? new Date(Date.parse(`${summary.periodEndExclusive}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : "";
  return <div className="min-w-0 space-y-3"><article ref={ref} lang={locale} className="min-w-0 space-y-3 rounded-xl border border-gray-300 bg-white p-4 text-gray-900">
    <h2 className="break-words text-lg font-semibold">{t("invoices.invoice")} {number}</h2><p className="break-words">{customer}</p><p className="break-words">{summary.address}</p>
    <p>{t(summary.kind === "monthly" ? "recurringOperations.monthlyDocument" : "recurringOperations.serviceDocument")}</p>
    <p>{summary.kind === "monthly" ? `${summary.periodStart} – ${end}` : summary.serviceDate} · {summary.timezone}</p>
    <p className="whitespace-pre-wrap break-words">{summary.scope}</p>
    <dl className="space-y-2">{summary.lines.map((l, i) => <div key={i} className="flex flex-wrap justify-between gap-x-4"><dt className="break-words">{l.name}</dt><dd>{money(l.cents)}</dd></div>)}
      <div className="flex justify-between gap-4 border-t pt-2 font-semibold"><dt>{t("invoices.total")}</dt><dd>{money(totalCents)}</dd></div></dl>
  </article><button type="button" className="btn-secondary min-h-11 print:hidden" onClick={() => setBlocked(!ref.current || !printProposalDocument(ref.current, number, locale))}>{t("proposalDelivery.print")}</button>
    {blocked && <p role="alert">{t("proposals.branded.printBlocked")}</p>}</div>;
}

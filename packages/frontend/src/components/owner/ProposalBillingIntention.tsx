import { useTranslation } from "react-i18next";
import { prepareRecurringContract, recurringBreakdown, type BillingIntention, type RecurringFinancialContract } from "../../../../../convex/lib/recurringFinancialContract";

export function FinancialContractSummary({ contract, locale }: { contract: RecurringFinancialContract; locale?: string }) {
  const { t: translate, i18n } = useTranslation();
  const t = (key: string, values = {}) => translate(`recurringBilling.${key}`, { lng: locale ?? i18n?.language ?? "en", ...values });
  const money = (n: number) => new Intl.NumberFormat(locale ?? i18n?.language ?? "en", { style: "currency", currency: contract.currency }).format(n / 100);
  const totals = recurringBreakdown(contract);
  return <section className="min-w-0 space-y-3 rounded-xl border border-gray-300 bg-white p-4 text-gray-900">
    <h3 className="font-semibold">{t("summary")}</h3>
    <p>{t("frequency", { value: translate(`leadFrequencies.${contract.frequency}`, { lng: locale ?? i18n?.language ?? "en" }) })}</p>
    <p>{t("independent")}</p>
    <dl className="grid gap-2 sm:grid-cols-2">
      <div><dt>{t("first")}</dt><dd className="font-semibold">{money(totals.first)}</dd></div>
      <div><dt>{t("subsequent")}</dt><dd className="font-semibold">{money(totals.subsequent)}</dd></div>
      {totals.monthly > 0 && <div><dt>{t("monthly")}</dt><dd className="font-semibold">{money(totals.monthly)}</dd></div>}
    </dl>
    <ul>{contract.lines.map(l => <li className="break-words" key={l.lineId}>{l.lineId === "base" ? t("base") : l.name} · {money(l.amountCents)} · {t(l.period)}</li>)}</ul>
    <p>{t("serviceTiming")}</p>
    {totals.monthly > 0 && <><p>{t("monthlyTiming", { timezone: contract.timezone })}</p><p>{t("pauseTerms")}</p>
      <p>{t("partialTerms", { first: t(contract.firstPartialPeriod), final: t(contract.finalPartialPeriod) })}</p></>}
  </section>;
}
export function ProposalBillingIntention({ value, onChange, lines, frequency }: {
  value: string; onChange: (value: string) => void; lines: any[]; frequency: string;
}) {
  const { t } = useTranslation();
  const label = (key: string) => t(`recurringBilling.${key}`);
  const b: BillingIntention | undefined = value ? JSON.parse(value) : undefined;
  const update = (patch: Partial<BillingIntention>) => onChange(JSON.stringify({ ...b, ...patch }));
  const result = b ? prepareRecurringContract({ billingIntention: b, serviceFrequency: frequency, addOnLineItems: lines }) : null;
  const monthly = b?.extras.some(l => l.period === "monthly");
  return <div className="min-w-0 space-y-4">
    <label className="block space-y-1"><span>{label("basis")}</span><select className="input-field min-h-11 w-full" value={b ? "per_service" : "existing"}
      onChange={e => onChange(e.target.value === "existing" ? "" : JSON.stringify({ version: 1, basis: "per_service", extras: [] }))}>
      <option value="existing">{label("existing")}</option><option value="per_service">{label("per_service")}</option>
    </select></label>
    {b && <><p className="text-sm">{label("independent")}</p><p className="text-sm text-amber-900">{label("draftOnly")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span>{label("base")}</span><input className="input-field min-h-11 w-full" type="number" min="0" step="0.01" value={b.baseCents === undefined ? "" : b.baseCents / 100}
          onChange={e => update({ baseCents: e.target.value === "" ? undefined : Math.round(Number(e.target.value) * 100) })} /></label>
        <label><span>{label("timezone")}</span><input className="input-field min-h-11 w-full" placeholder="America/New_York" value={b.timezone ?? ""} onChange={e => update({ timezone: e.target.value || undefined })} /></label>
      </div>
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={!!b.serviceInvoiceTiming} onChange={e => update({ serviceInvoiceTiming: e.target.checked ? "after_approval" : undefined })} />{label("serviceTiming")}</label>
      {lines.map(line => <label className="block space-y-1" key={line.lineItemId}><span>{line.name}</span>
        <select className="input-field min-h-11 w-full" value={b.extras.find(l => l.lineId === line.lineItemId)?.period ?? ""} onChange={e => update({ extras: [...b.extras.filter(l => l.lineId !== line.lineItemId && lines.some(x => x.lineItemId === l.lineId)), ...(e.target.value ? [{ lineId: line.lineItemId, period: e.target.value as "initial" | "monthly" | "per_service" }] : [])] })}>
          <option value="">{label("choosePeriod")}</option>{(line.billingCadence === "monthly" ? ["monthly"] : ["per_service", "initial"]).map(period => <option key={period} value={period}>{label(period)}</option>)}
        </select></label>)}
      {monthly && <div className="space-y-3 rounded-lg border border-gray-300 p-3">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={!!b.monthlyInvoiceTiming} onChange={e => update({ monthlyInvoiceTiming: e.target.checked ? "calendar_month_arrears" : undefined })} />{label("monthlyTimingShort")}</label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={!!b.pause} onChange={e => update({ pause: e.target.checked ? "suspend_future_months" : undefined })} />{label("pauseTerms")}</label>
        {(["firstPartialPeriod", "finalPartialPeriod"] as const).map(key => <label className="block space-y-1" key={key}><span>{label(key)}</span>
          <select className="input-field min-h-11 w-full" value={b[key] ?? ""} onChange={e => update({ [key]: e.target.value || undefined })}><option value="">{label("choosePeriod")}</option>
            <option value="full">{label("full")}</option><option value="omit">{label("omit")}</option></select></label>)}
        <p className="text-sm">{label("noProration")}</p>
      </div>}
      {result?.missing.length ? <div role="status" className="space-y-1 rounded-lg bg-amber-50 p-3 text-amber-900"><p>{label("incomplete")}</p><ul>{[...new Set(result.missing)].map(key => <li key={key}>{label(`missing.${key}`)}</li>)}</ul></div> : null}
      {result?.contract && <FinancialContractSummary contract={result.contract} />}
    </>}
  </div>;
}

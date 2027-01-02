import { useTranslation } from "react-i18next";
import type { EstimateInput } from "../../../../../convex/lib/smartEstimatePricing";
import type { EstimateFacts } from "../../../../../convex/lib/estimatePropertyFacts";
const strategies: EstimateInput["strategy"][] = ["flat", "square_feet", "rooms", "hourly"];

export function changeEstimateStrategy(input: EstimateInput, strategy: EstimateInput["strategy"]): EstimateInput {
  const { cadence, minimumCents, areaHundredths, bedrooms, bathHalves, laborMinutes } = input;
  return { strategy, cadence, minimumCents, areaHundredths, bedrooms, bathHalves, laborMinutes };
}

export function EstimateNumber({ label, value, scale, onChange, hint, alignLabel = false }: {
  label: string; value?: number; scale: number; onChange: (value?: number) => void; hint?: string; alignLabel?: boolean;
}) {
  const { t } = useTranslation();
  return <label className="block min-w-0 text-sm font-medium">
    <span className={alignLabel ? "block min-h-10" : "block"}>{t(label)}</span>
    <input className="input-field mt-1" inputMode={scale === 1 ? "numeric" : "decimal"} type="number"
      min={0} max={1e9 / scale} step={1 / scale} value={value === undefined ? "" : value / scale}
      onChange={event => {
        const scaled = Number(event.target.value) * scale;
        const rounded = Math.round(scaled);
        onChange(event.target.value === "" || !Number.isFinite(scaled) || Math.abs(rounded - scaled) > 1e-6 || rounded < 0 || rounded > 1e9 ? undefined : rounded);
      }} />
    {hint && <span className="mt-1 block text-xs font-normal text-gray-600">{hint}</span>}
  </label>;
}

export function SmartEstimateFields({ input, onChange, facts, calculator = false }: {
  input: EstimateInput; onChange: (input: EstimateInput, reportedField?: keyof EstimateFacts) => void; facts?: EstimateFacts; calculator?: boolean;
}) {
  const { t, i18n } = useTranslation();
  function number(field: Exclude<keyof EstimateInput, "strategy" | "cadence">, scale: number) {
    const isPropertyFact = field === "areaHundredths" || field === "bedrooms" || field === "bathHalves";
    const suggestion = isPropertyFact ? facts?.[field] : undefined;
    const format = (value: number) => new Intl.NumberFormat(i18n.language).format(value / scale);
    const hint = suggestion ? t("smartEstimates.prefill", {
      value: format(suggestion.value), source: t(`smartEstimates.sources.${suggestion.source}`),
    }) : isPropertyFact && facts && !calculator ? t(`smartEstimates.missingFacts.${field}`) : undefined;
    const alternative = suggestion?.alternative;
    return <div className="min-w-0" key={field}>
      <EstimateNumber alignLabel={calculator} label={field === "baseCents" && input.strategy === "flat" ? "smartEstimates.fields.flatBase" : `smartEstimates.fields.${field}`} value={input[field]} scale={scale} hint={hint}
        onChange={value => onChange({ ...input, [field]: value })} />
      {suggestion && input[field] !== undefined && input[field] !== suggestion.value &&
        <p className="mt-1 text-xs text-gray-600">{t("smartEstimates.quoteFactDiffers")}</p>}
      {field === "areaHundredths" && suggestion && <p className="mt-1 text-xs text-gray-600">{t("smartEstimates.areaHelp")}</p>}
      {field === "bedrooms" && suggestion?.source === "property" && <p className="mt-1 text-xs text-gray-600">{t("smartEstimates.roomListHelp")}</p>}
      {alternative && <button type="button" className="btn-secondary mt-2 w-full whitespace-normal text-xs sm:w-auto"
        disabled={input[field] === alternative.value} onClick={() => alternative.source === "customer_reported" ? onChange({ ...input, [field]: alternative.value }, field as keyof EstimateFacts) : onChange({ ...input, [field]: alternative.value })}>
        {t(alternative.source === "customer_reported" ? "guided.useReportedValue" : "smartEstimates.useWalkthroughFact", { value: format(alternative.value) })}
      </button>}
      {calculator && suggestion && <div className="mt-2 flex flex-wrap gap-2">
        <span className="text-xs text-gray-600">{t("workspace.keepAssumption")}</span>
        <button type="button" className="btn-secondary min-h-11 text-xs" disabled={input[field] === suggestion.value} onClick={() => suggestion.source === "customer_reported" ? onChange({ ...input, [field]: suggestion.value }, field as keyof EstimateFacts) : onChange({ ...input, [field]: suggestion.value })}>{t(suggestion.source === "property" ? "workspace.useProperty" : suggestion.source === "customer_reported" ? "guided.useReported" : "workspace.useObservation")}</button>
      </div>}
    </div>;
  }
  return <div className="grid gap-3 sm:grid-cols-2">
    {calculator && <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-3">{number("bedrooms", 1)}{number("bathHalves", 2)}{number("areaHundredths", 100)}</div>}
    {calculator ? <fieldset className="sm:col-span-2"><legend className="mb-2 text-sm font-semibold">{t("smartEstimates.strategy")}</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{strategies.map(strategy => <button key={strategy} type="button" aria-pressed={input.strategy === strategy} className={`min-h-11 ${input.strategy === strategy ? "btn-primary" : "btn-secondary"}`} onClick={() => onChange({ ...input, strategy })}>{t(`workspace.methods.${strategy}`)}</button>)}</div></fieldset> : <>
    <label className="block text-sm font-medium">{t("smartEstimates.strategy")}
      <select className="input-field mt-1" value={input.strategy} onChange={e => onChange(changeEstimateStrategy(input, e.target.value as EstimateInput["strategy"]))}>
        {strategies.map(strategy => <option key={strategy} value={strategy}>{t(`smartEstimates.strategies.${strategy}`)}</option>)}
      </select>
    </label>
    <label className="block text-sm font-medium">{t("smartEstimates.cadence")}
      <select className="input-field mt-1" value={input.cadence} onChange={e => onChange({ ...input, cadence: e.target.value as EstimateInput["cadence"] })}>
        <option value="one_time">{t("smartEstimates.oneTime")}</option><option value="monthly">{t("smartEstimates.monthly")}</option>
      </select>
    </label>
    </>}
    {(input.strategy === "flat" || input.strategy === "rooms") && number("baseCents", 100)}
    {input.strategy === "square_feet" && <>{!calculator && number("areaHundredths", 100)}{number("areaRateHundredthCents", 10000)}</>}
    {input.strategy === "hourly" && <>
      {number("laborMinutes", 1)}{number("hourlyRateCents", 100)}
      <p className="text-xs text-gray-600 sm:col-span-2">{t("smartEstimates.laborHelp")}</p>
    </>}
    {input.strategy === "rooms" && <>{!calculator && number("bedrooms", 1)}{number("bedroomRateCents", 100)}{!calculator && number("bathHalves", 2)}{number("bathroomRateCents", 100)}</>}
    {!calculator && number("minimumCents", 100)}
  </div>;
}

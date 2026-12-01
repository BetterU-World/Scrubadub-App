import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { track } from "@vercel/analytics";
import { calculateTimeValue, homepagePlans, planDisplayName, planPrice, type ScrubPlan } from "./timeValue";

export function TimeValueCalculator() {
  const { t, i18n } = useTranslation();
  const [hours, setHours] = useState(5);
  const [hourly, setHourly] = useState(30);
  const [plan, setPlan] = useState<ScrubPlan>("team");
  const engaged = useRef(false);
  const value = calculateTimeValue(hours, hourly, plan);
  const currency = new Intl.NumberFormat(i18n.resolvedLanguage === "es" ? "es-US" : "en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  function engage() { if (!engaged.current) { engaged.current = true; track("homepage_calculator_engaged"); } }
  return <section id="time-value" className="home-section home-time-value" aria-labelledby="time-value-heading"><div className="home-wrap">
    <p className="home-kicker">SCRUB</p><h2 id="time-value-heading" className="home-heading">{t("homeConversion.calculator")}</h2>
    <p className="home-lede">{t("homeConversion.calculatorIntro")}</p>
    <div className="home-calculator-layout">
      <div className="home-calculator-controls" onChange={engage}>
        <label htmlFor="time-hours">{t("homeConversion.hours")} <output htmlFor="time-hours">{hours}</output></label>
        <input id="time-hours" type="range" min="0" max="20" step="0.5" value={hours} onChange={event => setHours(Number(event.target.value))} />
        <label htmlFor="time-hourly">{t("homeConversion.hourly")} <output htmlFor="time-hourly">{currency.format(hourly)}</output></label>
        <input id="time-hourly" type="range" min="10" max="150" step="5" value={hourly} onChange={event => setHourly(Number(event.target.value))} />
        <label htmlFor="time-plan">{t("homeConversion.plan")}</label>
        <select id="time-plan" value={plan} onChange={event => { const next = event.target.value as ScrubPlan; if (next !== plan) { setPlan(next); track("homepage_calculator_plan_selected", { plan: next }); } }}>
          {homepagePlans.map(key => <option key={key} value={key}>{planDisplayName(key)} — {planPrice(key)}{t("homeConversion.perMonth")}</option>)}
        </select>
        <p>{t("homeConversion.all")}</p><p className="home-calculator-note">{t("homeConversion.basis")}</p>
      </div>
      <div className="home-calculator-results">
        <p>{t("homeConversion.breakEven")}</p><p className="home-break-even">{t("homeConversion.minutes", { count: value.breakEven })}</p>
        <dl>{(["monthly", "annual", "netMonthly", "netAnnual"] as const).map(key => <div key={key}><dt>{t(`homeConversion.${key}`)}</dt><dd>{currency.format(value[key])}</dd></div>)}</dl>
        {value.netMonthly < 0 && <p className="home-calculator-negative">{t("homeConversion.negative")}</p>}
        <a className="home-button home-button-solid" data-conversion-tracked="true" href={`/get-started?plan=${plan}`} onClick={() => track("homepage_calculator_trial_clicked", { plan })}>{t("homeConversion.trial")}</a>
      </div>
    </div>
    <p className="home-calculator-note">{t("homeConversion.disclaimer")}</p>
  </div></section>;
}

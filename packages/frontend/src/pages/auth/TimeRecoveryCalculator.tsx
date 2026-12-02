import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { track } from "@vercel/analytics";
import { cleanerLimit, subscriptionPlans, planDisplayName, planPrice, standardMonthlyPrice, type ScrubPlan } from "../../lib/subscriptionPlans";
import { calculateTimeRecovery, defaultWorkload, reductionScenarios, workloadTasks, type ReductionScenario, type WorkloadTask } from "./timeRecovery";

const analyticsVersion = { calculator_version: "time_recovery_v2" };

export function TimeRecoveryCalculator() {
  const { t, i18n } = useTranslation();
  const [workload, setWorkload] = useState(() => ({ ...defaultWorkload }));
  const [reduction, setReduction] = useState<ReductionScenario>(25);
  const [plan, setPlan] = useState<ScrubPlan>("team");
  const [announcedValue, setAnnouncedValue] = useState<ReturnType<typeof calculateTimeRecovery> | null>(null);
  const engaged = useRef(false);
  const value = calculateTimeRecovery(workload, reduction, standardMonthlyPrice(plan));
  const locale = i18n.resolvedLanguage === "es" ? "es-US" : "en-US";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const comparisonNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const comparisonHours = (amount: number) => t("timeRecovery.hours", { count: Number(amount.toFixed(2)), value: comparisonNumber.format(amount) });
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const quantity = (key: string, amount: number) => t(`timeRecovery.${key}`, { count: Number(amount.toFixed(1)), value: number.format(amount) });
  function engage() {
    if (engaged.current) return;
    engaged.current = true;
    track("homepage_calculator_engaged", analyticsVersion);
  }
  function announce(result = value) { setAnnouncedValue(result); }
  function updateTask(task: WorkloadTask, hours: number) {
    setWorkload(previous => ({ ...previous, [task]: hours }));
    engage();
  }
  function chooseScenario(next: ReductionScenario) {
    if (next === reduction) return;
    setReduction(next); engage();
    track("homepage_calculator_scenario_selected", { ...analyticsVersion, reduction_percentage: next });
    announce(calculateTimeRecovery(workload, next, standardMonthlyPrice(plan)));
  }
  function choosePlan(next: ScrubPlan) {
    if (next === plan) return;
    setPlan(next); engage();
    track("homepage_calculator_plan_selected", { ...analyticsVersion, plan: next });
    announce(calculateTimeRecovery(workload, reduction, standardMonthlyPrice(next)));
  }

  return <section id="time-value" className="home-section home-time-recovery" aria-labelledby="time-recovery-heading">
    <div className="home-wrap home-recovery-layout">
      <div className="home-recovery-controls">
        <p className="home-kicker">{t("timeRecovery.eyebrow")}</p>
        <h2 id="time-recovery-heading" className="home-heading">{t("timeRecovery.heading")}</h2>
        <p className="home-lede">{t("timeRecovery.intro")}</p>
        <div className="home-recovery-structure">
          <p><strong>{t("timeRecovery.structureHeading")}</strong></p>
          <p>{t("timeRecovery.structureBody")}</p>
          <p>{t("timeRecovery.valueContext")}</p>
        </div>
        <h3 className="home-recovery-input-heading">{t("timeRecovery.inputsHeading")}</h3>
        <p id="recovery-quality-note" className="home-recovery-note">{t("timeRecovery.qualityNote")}</p>
        <div className="home-recovery-sliders">
          {workloadTasks.map(task => <div className="home-recovery-task" key={task}>
            <label htmlFor={`recovery-${task}`}>{t(`timeRecovery.tasks.${task}`)}</label>
            <output htmlFor={`recovery-${task}`}>{quantity("hoursPerWeek", workload[task])}</output>
            <input id={`recovery-${task}`} type="range" min="0" max="15" step="0.5" value={workload[task]}
              aria-valuetext={quantity("hoursPerWeek", workload[task])}
              aria-describedby={task === "quality" ? "recovery-quality-note" : undefined}
              onChange={event => updateTask(task, Number(event.target.value))}
              onPointerUp={() => announce()} onBlur={() => announce()} />
          </div>)}
        </div>
        <div className="home-recovery-workload"><p>{t("timeRecovery.workload")}</p><strong data-weekly-workload>{quantity("hoursPerWeek", value.weeklyAdministrativeHours)}</strong></div>
        <p className="home-recovery-note">{t("timeRecovery.defaultsNote")}</p>
        <div className="home-recovery-possibilities">
          <p className="home-recovery-note">{t("timeRecovery.possibilitiesIntro")}</p>
          <dl>{["moments", "growth", "yourself"].map(key => <div key={key}><dt>{t(`timeRecovery.possibilities.${key}.heading`)}</dt><dd>{t(`timeRecovery.possibilities.${key}.body`)}</dd></div>)}</dl>
        </div>
      </div>
      <div className="home-recovery-results">
        <fieldset className="home-recovery-scenarios">
          <legend>{t("timeRecovery.reductionHeading")}</legend>
          <div className="home-recovery-options">{reductionScenarios.map(scenario => <button key={scenario} type="button" aria-pressed={reduction === scenario} onClick={() => chooseScenario(scenario)}><span>{scenario}%</span><small>{t("timeRecovery.lessAdmin")}</small></button>)}</div>
          <p className="home-recovery-comparison" data-workload-explanation>{t("timeRecovery.comparison", { percentage: reduction, before: comparisonHours(value.weeklyAdministrativeHours), after: comparisonHours(value.remainingWeeklyHours) })}</p>
          <div className="home-recovery-visual" role="img" aria-label={value.weeklyAdministrativeHours === 0 ? t("timeRecovery.emptyWorkload") : t("timeRecovery.comparisonAccessible", { remaining: comparisonHours(value.remainingWeeklyHours), recovered: comparisonHours(value.weeklyHoursRecovered) })}>
            <div className="home-recovery-bar" aria-hidden="true" data-empty={value.weeklyAdministrativeHours === 0}>
              <span data-workload-remaining style={{ width: `${value.weeklyAdministrativeHours === 0 ? 0 : 100 - reduction}%` }} />
              <span data-workload-recovered style={{ width: `${value.weeklyAdministrativeHours === 0 ? 0 : reduction}%` }} />
            </div>
            <div className="home-recovery-legend" aria-hidden="true"><span>{t("timeRecovery.remainingWork")}</span><span>{t("timeRecovery.recoveredTime")}</span></div>
            {value.weeklyAdministrativeHours === 0 && <p className="home-recovery-note" aria-hidden="true">{t("timeRecovery.emptyWorkload")}</p>}
          </div>
          <p className="home-recovery-note">{t("timeRecovery.scenarioNote")}</p>
        </fieldset>
        <h3 className="home-recovery-results-heading">{t("timeRecovery.resultsHeading")}</h3>
        <p className="home-recovery-monthly"><strong data-recovered-monthly>{number.format(value.monthlyHoursRecovered)}</strong> {t("timeRecovery.hoursUnit", { count: Number(value.monthlyHoursRecovered.toFixed(1)) })}</p>
        <p>{t("timeRecovery.perMonth", { count: Number(value.monthlyHoursRecovered.toFixed(1)) })}</p>
        <p className="home-recovery-note">{t("timeRecovery.monthlySentiment")}</p>
        <dl className="home-recovery-detail">
          <div><dt>{t("timeRecovery.perWeek", { count: Number(value.weeklyHoursRecovered.toFixed(1)) })}</dt><dd data-recovered-weekly>{quantity("hours", value.weeklyHoursRecovered)}</dd></div>
          <div><dt>{t("timeRecovery.perYear", { count: Number(value.annualHoursRecovered.toFixed(1)) })}</dt><dd data-recovered-annual>{quantity("hours", value.annualHoursRecovered)}</dd></div>
        </dl>
        <div className="home-recovery-days"><strong data-recovered-days>{quantity("days", value.eightHourDaysRecovered)}</strong><p>{t("timeRecovery.daysLabel", { count: Number(value.eightHourDaysRecovered.toFixed(1)) })}</p></div>
        <p className="home-recovery-note">{t("timeRecovery.daysNote")}</p>
        <p className="home-recovery-emphasis">{t("timeRecovery.daysSentiment")}</p>
        <label htmlFor="time-plan" className="home-recovery-plan-label">{t("timeRecovery.planHeading")}</label>
        <p id="time-plan-capacity" data-plan-capacity className="home-recovery-selected-capacity">{cleanerLimit(plan) === null ? t("homeConversion.unlimited") : t(plan === "solo" ? "homeConversion.capacity" : "homeConversion.capacityPlural", { count: cleanerLimit(plan)! })}</p>
        <select id="time-plan" aria-describedby="time-plan-capacity" value={plan} onChange={event => choosePlan(event.target.value as ScrubPlan)}>
          {subscriptionPlans.map(key => <option key={key} value={key}>{planDisplayName(key)} — {planPrice(key)}{t("homeConversion.perMonth")}</option>)}
        </select>
        <p className="home-recovery-parity">{t("timeRecovery.planParity")}</p>
        <div className="home-recovery-cost"><p>{t("timeRecovery.costLabel")}</p><strong data-recovery-cost>{value.subscriptionCostPerRecoveredHour === null ? <span aria-label={t("timeRecovery.unavailable")}>—</span> : currency.format(value.subscriptionCostPerRecoveredHour)}</strong></div>
        <p className="home-recovery-note">{t("timeRecovery.priceBasis")}</p>
        <p className="home-recovery-disclaimer">{t("timeRecovery.disclaimer")}</p>
        <p className="home-recovery-conclusion">{t("timeRecovery.conversionMessage")}</p>
        <a className="home-button home-button-solid" data-conversion-tracked="true" href={`/get-started?plan=${plan}`} onClick={() => track("homepage_calculator_trial_clicked", { ...analyticsVersion, plan })}>{t("homeConversion.trial")}</a>
      </div>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announcedValue && t("timeRecovery.announcement", {
        monthly: quantity("hours", announcedValue.monthlyHoursRecovered),
        days: quantity("days", announcedValue.eightHourDaysRecovered),
        cost: announcedValue.subscriptionCostPerRecoveredHour === null ? t("timeRecovery.unavailable") : currency.format(announcedValue.subscriptionCostPerRecoveredHour),
      })}</p>
    </div>
  </section>;
}

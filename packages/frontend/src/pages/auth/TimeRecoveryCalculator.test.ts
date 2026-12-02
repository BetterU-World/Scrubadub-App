// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { calculateTimeRecovery, defaultWorkload, workloadTasks } from "./timeRecovery";
import { subscriptionPlans, standardMonthlyPrice, cleanerLimit } from "../../lib/subscriptionPlans";
import { TimeRecoveryCalculator } from "./TimeRecoveryCalculator";
import { LandingPage } from "./LandingPage";
const track = vi.hoisted(() => vi.fn());
vi.mock("@vercel/analytics", () => ({ track }));
let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => {
  if (root) { await act(async () => root!.unmount()); root = undefined; container.remove(); }
  track.mockClear(); vi.unstubAllGlobals();
});
async function provider(lang = "en") {
  const i18n = createInstance();
  await i18n.init({ lng: lang, fallbackLng: "en", defaultNS: "common", resources: { en: { common: en }, es: { common: es } } });
  return (child: ReturnType<typeof createElement>) => createElement(I18nextProvider, { i18n, children: child });
}
async function mount(lang = "en", page = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const wrap = await provider(lang); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  container.addEventListener("click", event => { if ((event.target as Element).closest("a")) event.preventDefault(); });
  await act(async () => root!.render(wrap(createElement(page ? LandingPage : TimeRecoveryCalculator))));
}
async function setHours(task: string, hours: number) {
  const input = container.querySelector<HTMLInputElement>(`#recovery-${task}`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(hours)); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function choosePlan(plan: string) {
  await act(async () => { const select = container.querySelector<HTMLSelectElement>("#time-plan")!; select.value = plan; select.dispatchEvent(new Event("change", { bubbles: true })); });
}
const text = (selector: string) => container.querySelector(selector)?.textContent;
const scenario = (percent: number) => [...container.querySelectorAll<HTMLButtonElement>(".home-recovery-scenarios button")].find(button => button.querySelector("span")?.textContent === percent + "%")!;

it("calculates the approved default scenario with unrounded intermediate values", () => {
  const value = calculateTimeRecovery(defaultWorkload, 25, standardMonthlyPrice("team"));
  expect(value.weeklyAdministrativeHours).toBe(10); expect(value.weeklyHoursRecovered).toBe(2.5);
  expect(value.annualHoursRecovered).toBe(130); expect(value.monthlyHoursRecovered).toBeCloseTo(10.8333333333333);
  expect(value.eightHourDaysRecovered).toBe(16.25);
  expect(value.subscriptionCostPerRecoveredHour).toBeCloseTo(64.99 / (130 / 12), 10);
});
it.each([[10, 12.15, 1.35], [25, 10.125, 3.375], [50, 6.75, 6.75]] as const)("preserves the unrounded 13.5-hour comparison at %s%%", (reduction, remaining, recovered) => {
  const result = calculateTimeRecovery({ ...defaultWorkload, scheduling: 6.5 }, reduction, 64.99);
  expect(result.remainingWeeklyHours).toBeCloseTo(remaining, 12);
  expect(result.weeklyHoursRecovered).toBeCloseTo(recovered, 12);
  expect(result.remainingWeeklyHours + result.weeklyHoursRecovered).toBe(13.5);
});
it.each(["en", "es"])("explains and visualizes changing workload in %s without additional live announcements", async lang => {
  await mount(lang);
  const copy = lang === "es" ? es.timeRecovery : en.timeRecovery;
  expect(text('.home-recovery-scenarios legend')).toBe(copy.reductionHeading);
  for (const percent of [10, 25, 50]) expect(scenario(percent).querySelector('small')?.textContent).toBe(copy.lessAdmin);
  for (const task of workloadTasks) {
    await setHours(task, defaultWorkload[task] + .5);
    expect(text('[data-workload-explanation]')).toContain(String(10 + (workloadTasks.indexOf(task) + 1) * .5));
  }
  await setHours('scheduling', 4.5); // 13.5 total after the five independent updates
  for (const [percent, remaining] of [[10, '12.15'], [25, '10.13'], [50, '6.75']] as const) {
    await act(async () => scenario(percent).click());
    expect(text('[data-workload-explanation]')).toContain('13.5');
    expect(text('[data-workload-explanation]')).toContain(remaining);
    expect(container.querySelector<HTMLElement>('[data-workload-remaining]')?.style.width).toBe(`${100 - percent}%`);
    expect(container.querySelector<HTMLElement>('[data-workload-recovered]')?.style.width).toBe(`${percent}%`);
    expect(container.querySelector('.home-recovery-visual')?.getAttribute('aria-label')).toContain(remaining);
  }
  for (const task of workloadTasks) await setHours(task, 0);
  expect(container.querySelector('.home-recovery-bar')?.getAttribute('data-empty')).toBe('true');
  expect(container.querySelector<HTMLElement>('[data-workload-recovered]')?.style.width).toBe('0%');
  expect(container.querySelector('.home-recovery-visual')?.getAttribute('aria-label')).toBe(copy.emptyWorkload);
  expect(text('[data-recovered-monthly]')).toBe('0');
  for (const task of workloadTasks) await setHours(task, task === 'scheduling' ? 2 : 0);
  expect(text('[data-workload-explanation]')).toContain(lang === 'es' ? '1 hora por semana' : '1 hour per week');
  expect(container.querySelectorAll('[aria-live]')).toHaveLength(1);
});
it.each([[10, 1, 52], [25, 2.5, 130], [50, 5, 260]] as const)("uses the hypothetical %s%% scenario", (reduction, weekly, annual) => {
  const result = calculateTimeRecovery(defaultWorkload, reduction, 64.99);
  expect(result.weeklyHoursRecovered).toBe(weekly); expect(result.annualHoursRecovered).toBe(annual);
  expect(result.monthlyHoursRecovered).toBe(annual / 12); expect(result.eightHourDaysRecovered).toBe(annual / 8);
});
it("handles zero, fractional and maximum workloads and sums independent task updates", () => {
  const zero = Object.fromEntries(workloadTasks.map(task => [task, 0])) as typeof defaultWorkload;
  expect(calculateTimeRecovery(zero, 25, 64.99)).toEqual({ weeklyAdministrativeHours: 0, weeklyHoursRecovered: 0, remainingWeeklyHours: 0, monthlyHoursRecovered: 0, annualHoursRecovered: 0, eightHourDaysRecovered: 0, subscriptionCostPerRecoveredHour: null });
  const fractional = Object.fromEntries(workloadTasks.map(task => [task, .5])) as typeof defaultWorkload;
  expect(calculateTimeRecovery(fractional, 25, 64.99).weeklyHoursRecovered).toBe(.625);
  const maximum = Object.fromEntries(workloadTasks.map(task => [task, 15])) as typeof defaultWorkload;
  const max = calculateTimeRecovery(maximum, 50, 64.99);
  expect(max.weeklyAdministrativeHours).toBe(75); expect(max.weeklyHoursRecovered).toBe(37.5);
  expect(max.monthlyHoursRecovered).toBe(162.5); expect(max.annualHoursRecovered).toBe(1950); expect(max.eightHourDaysRecovered).toBe(243.75);
  for (const task of workloadTasks) expect(calculateTimeRecovery({ ...defaultWorkload, [task]: defaultWorkload[task] + .5 }, 25, 64.99).weeklyAdministrativeHours).toBe(10.5);
});
it("changes only subscription cost for each canonical plan", () => {
  const values = subscriptionPlans.map(plan => calculateTimeRecovery(defaultWorkload, 25, standardMonthlyPrice(plan)));
  expect(values.map(value => value.subscriptionCostPerRecoveredHour!.toFixed(2))).toEqual(["3.23", "6.00", "13.85"]);
  const timeOnly = ({ subscriptionCostPerRecoveredHour: _, ...value }: ReturnType<typeof calculateTimeRecovery>) => value;
  for (const result of values) expect(timeOnly(result)).toEqual(timeOnly(values[0]));
  expect(subscriptionPlans.map(cleanerLimit)).toEqual([1, 5, null]);
});
it.each(["en", "es"])("renders complete %s default content without obsolete monetary savings or break-even claims", async lang => {
  const wrap = await provider(lang); const page = document.createElement("div"); page.innerHTML = renderToString(wrap(createElement(LandingPage)));
  const copy = lang === "es" ? es.timeRecovery : en.timeRecovery;
  expect(page.querySelector("#time-recovery-heading")?.textContent).toBe(copy.heading);
  const section = page.querySelector('#time-value')!;
  for (const message of [copy.eyebrow, copy.intro, copy.structureHeading, copy.structureBody, copy.valueContext, copy.resultsHeading, copy.monthlySentiment, copy.daysSentiment, copy.possibilitiesIntro, copy.conversionMessage]) expect(section.textContent).toContain(message);
  for (const example of Object.values(copy.possibilities)) {
    expect(section.textContent).toContain(example.heading);
    expect(section.textContent).toContain(example.body);
  }
  expect(section.querySelector('.home-recovery-structure')!.compareDocumentPosition(section.querySelector('.home-recovery-input-heading')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(section.querySelector('.home-recovery-conclusion')?.nextElementSibling?.getAttribute('href')).toBe('/get-started?plan=team');
  expect(page.querySelectorAll('#time-value input[type="range"]')).toHaveLength(5);
  expect(page.querySelectorAll("#time-value")).toHaveLength(1);
  for (const task of workloadTasks) {
    const input = page.querySelector<HTMLInputElement>(`#recovery-${task}`)!;
    expect([input.min, input.max, input.step, input.value]).toEqual(["0", "15", "0.5", String(defaultWorkload[task])]);
    expect(page.querySelector(`label[for="recovery-${task}"]`)?.textContent).toBe(copy.tasks[task]);
  }
  expect(page.querySelector('[data-recovered-monthly]')?.textContent).toBe("10.8");
  expect(page.querySelector('[data-recovered-weekly]')?.textContent).toBe(lang === "es" ? "2.5 horas" : "2.5 hours");
  expect(page.querySelector('[data-recovered-days]')?.textContent).toBe(lang === "es" ? "16.3 días" : "16.3 days");
  expect(page.querySelector('[data-recovery-cost]')?.textContent).toBe(new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US", { style: "currency", currency: "USD" }).format(64.99 / (130 / 12)));
  expect(page.querySelector('#time-value')?.textContent).toContain(copy.disclaimer);
  expect(page.querySelector('#time-value')?.textContent).toContain(copy.planParity);
  expect(page.querySelector('#time-value')?.textContent).not.toMatch(/break.even|hourly value|value after subscription|financial savings|punto de equilibrio/i);
  expect(page.querySelector('#time-value')?.textContent).not.toContain("timeRecovery.");
  for (const plan of subscriptionPlans) expect(page.querySelector(`#pricing a[href="/get-started?plan=${plan}"]`)).not.toBeNull();
});
it("updates each slider independently and handles zero with a localized unavailable cost", async () => {
  await mount("es");
  for (const task of workloadTasks) {
    await setHours(task, defaultWorkload[task] + .5);
    expect(text('[data-weekly-workload]')).toContain(String(10 + (workloadTasks.indexOf(task) + 1) * .5));
  }
  for (const task of workloadTasks) await setHours(task, 0);
  expect(text('[data-recovered-monthly]')).toBe("0"); expect(text('[data-recovery-cost]')).toBe("—");
  expect(container.textContent).toContain(es.timeRecovery.structureBody);
  expect(container.textContent).toContain(es.timeRecovery.valueContext);
  expect(container.querySelector('a')?.getAttribute('href')).toBe('/get-started?plan=team');
  expect(container.querySelector('[data-recovery-cost] span')?.getAttribute('aria-label')).toBe(es.timeRecovery.unavailable);
  expect(container.textContent).not.toMatch(/NaN|Infinity|\$0\.00/);
  expect(track.mock.calls.filter(([name]) => name === "homepage_calculator_engaged")).toHaveLength(1);
  expect(container.querySelector('[role="status"]')?.textContent).toBe(""); // no live-region noise on every movement
});
it("keeps scenario/plan controls accessible, preserves time estimates and records bounded intent only", async () => {
  await mount();
  await act(async () => scenario(10).click()); expect(text('[data-recovered-weekly]')).toBe("1 hour");
  await act(async () => scenario(50).click()); await act(async () => scenario(50).click());
  expect(scenario(50).getAttribute('aria-pressed')).toBe("true");
  const recovered = text('[data-recovered-monthly]');
  for (const plan of subscriptionPlans) { await choosePlan(plan); expect(text('[data-recovered-monthly]')).toBe(recovered); expect(container.querySelector('a')?.getAttribute('href')).toBe(`/get-started?plan=${plan}`); }
  await choosePlan('pro'); // reselecting the current plan must not create another intent event
  await act(async () => container.querySelector<HTMLAnchorElement>('a')!.click());
  const events = (name: string) => track.mock.calls.filter(([event]) => event === name);
  expect(events('homepage_calculator_engaged')).toHaveLength(1);
  expect(events('homepage_calculator_scenario_selected').map(([, props]) => props.reduction_percentage)).toEqual([10, 50]);
  expect(events('homepage_calculator_plan_selected')).toHaveLength(3);
  expect(events('homepage_calculator_trial_clicked')).toEqual([["homepage_calculator_trial_clicked", { calculator_version: "time_recovery_v2", plan: "pro" }]]);
  for (const [, props] of track.mock.calls) { expect(props.calculator_version).toBe("time_recovery_v2"); expect(Object.keys(props).every(key => ["calculator_version", "plan", "reduction_percentage"].includes(key))).toBe(true); }
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Potential recovery');
});
it("hydrates deterministic defaults without interaction events or result announcements", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); const wrap = await provider();
  const child = wrap(createElement(StrictMode, null, createElement(TimeRecoveryCalculator)));
  container = document.createElement("div"); document.body.append(container); container.innerHTML = renderToString(child);
  const recover = vi.fn(); root = hydrateRoot(container, child, { onRecoverableError: recover });
  await act(async () => {}); expect(recover).not.toHaveBeenCalled(); expect(track).not.toHaveBeenCalled();
  expect(text('[data-recovered-monthly]')).toBe("10.8"); expect(text('[role="status"]')).toBe("");
});
it("keeps calculator trial analytics separate from delegated homepage clicks", async () => {
  await mount("en", true); await act(async () => container.querySelector<HTMLAnchorElement>('#time-value a')!.click());
  expect(track.mock.calls).toEqual([["homepage_calculator_trial_clicked", { calculator_version: "time_recovery_v2", plan: "team" }]]);
});

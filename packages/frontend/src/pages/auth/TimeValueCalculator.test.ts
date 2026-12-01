// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { calculateTimeValue, homepagePlans, monthlyPrice, cleanerLimit } from "./timeValue";
import { planPrice } from "../../../../../convex/lib/plans";
import { TimeValueCalculator } from "./TimeValueCalculator";
import { LandingPage } from "./LandingPage";
const track = vi.hoisted(() => vi.fn());
vi.mock("@vercel/analytics", () => ({ track }));
afterEach(() => { track.mockClear(); vi.unstubAllGlobals(); });
async function provider(lang = "en") {
  const i18n = createInstance();
  await i18n.init({ lng: lang, fallbackLng: "en", defaultNS: "common", resources: { en: { common: en }, es: { common: es } } });
  return (child: ReturnType<typeof createElement>) => createElement(I18nextProvider, { i18n, children: child });
}
it("calculates hypothetical defaults, zero and negative value without suppressing losses", () => {
  expect(calculateTimeValue()).toEqual({ monthly: 650, annual: 7800, netMonthly: 585.01, netAnnual: 7020.12, breakEven: 30 });
  const zero = calculateTimeValue(0, 30);
  expect(zero.monthly).toBe(0); expect(zero.netMonthly).toBe(-64.99);
  expect(calculateTimeValue(.5, 10, "pro").netAnnual).toBeLessThan(0);
  for (const plan of homepagePlans) {
    expect(monthlyPrice(plan)).toBe(Number(planPrice(plan).slice(1)));
    expect(calculateTimeValue(5, 30, plan).breakEven).toBe(Math.ceil(monthlyPrice(plan) * 12 / 52 / 30 * 60));
  }
  expect(homepagePlans.map(cleanerLimit)).toEqual([1, 5, null]);
});
it("renders translated calculator and equal feature access, capacity and signup destinations", async () => {
  for (const lang of ["en", "es"]) {
    const wrap = await provider(lang); const page = document.createElement("div");
    page.innerHTML = renderToString(wrap(createElement(LandingPage)));
    const copy = lang === "es" ? es.homeConversion : en.homeConversion;
    expect(page.querySelector("h1")?.textContent).toBe(copy.headline);
    expect(page.querySelector("#time-value")?.textContent).toContain(copy.disclaimer);
    expect(page.querySelectorAll("#pricing article")).toHaveLength(3);
    for (const article of page.querySelectorAll("#pricing article")) expect(article.textContent).toContain(copy.all);
    for (const plan of homepagePlans) expect(page.querySelector(`#pricing a[href="/get-started?plan=${plan}"]`)).not.toBeNull();
    expect(page.querySelectorAll(".home-hero .home-conversion-links a")[1].getAttribute("href")).toBe("/showcase");
  }
});
it("hydrates default estimates, tracks engagement once and preserves selected plan", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const wrap = await provider(); const child = wrap(createElement(StrictMode, null, createElement(TimeValueCalculator)));
  const container = document.createElement("div"); document.body.append(container);
  container.innerHTML = renderToString(child); const recover = vi.fn();
  const root = hydrateRoot(container, child, { onRecoverableError: recover });
  try {
    await act(async () => {}); expect(recover).not.toHaveBeenCalled(); expect(track).not.toHaveBeenCalled();
    const select = container.querySelector("select")!;
    for (const plan of ["solo", "pro", "team"]) {
      await act(async () => { select.value = plan; select.dispatchEvent(new Event("change", { bubbles: true })); });
      expect(container.querySelector("a")?.getAttribute("href")).toBe(`/get-started?plan=${plan}`);
    }
    expect(track.mock.calls.filter(([name]) => name === "homepage_calculator_engaged")).toHaveLength(1);
    expect(track.mock.calls.filter(([name]) => name === "homepage_calculator_plan_selected")).toHaveLength(3);
    expect(track.mock.calls.every(call => !JSON.stringify(call).includes("hourly"))).toBe(true);
  } finally { await act(async () => root.unmount()); container.remove(); }
});
it("tracks one intent per link and leaves journey and calculator events with their owners", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const wrap = await provider(); const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  container.addEventListener("click", event => event.preventDefault());
  try {
    await act(async () => root.render(wrap(createElement(LandingPage))));
    await act(async () => container.querySelector<HTMLAnchorElement>(".home-hero a")!.click());
    expect(track.mock.calls).toEqual([["homepage_trial_clicked", { placement: "hero" }]]); track.mockClear();
    await act(async () => container.querySelector<HTMLAnchorElement>("#time-value a")!.click());
    expect(track.mock.calls).toEqual([["homepage_calculator_trial_clicked", { plan: "team" }]]); track.mockClear();
    await act(async () => container.querySelector<HTMLAnchorElement>(".journey-panel a")!.click());
    expect(track.mock.calls.some(([name]) => name.startsWith("homepage_"))).toBe(false);
  } finally { await act(async () => root.unmount()); container.remove(); }
});

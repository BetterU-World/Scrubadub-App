import en from "../../i18n/en/common.json";
// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

const flags = vi.hoisted(() => ({ assessment: true }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@vercel/analytics", () => ({ track }));
vi.mock("../../lib/assessmentFeature", () => ({
  get isOperationsAssessmentEnabled() { return flags.assessment; },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => { const value = key.split(".").reduce<any>((v, k) => v?.[k], en); return typeof value === "string" ? value.replace(/{{(.*?)}}/g, (_, k) => String(options?.[k] ?? "")) : options?.defaultValue ?? key; }, i18n: { resolvedLanguage: "es" } }),
}));

import { LandingPage } from "./LandingPage";
import { ConnectedJourney } from "./ConnectedJourney";
import { faqs, journeyStages, pillars } from "./homepageContent";

function renderPage() {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = renderToString(createElement(LandingPage));
  return wrapper;
}

afterEach(() => {
  flags.assessment = true;
  track.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("follows the approved section, pillar and seven-stage order in the initial document", () => {
  const page = renderPage();
  const headings = [...page.querySelectorAll("main > section")].map((section) => section.querySelector("h1, h2")?.textContent);
  expect(headings).toEqual([
    "Run your cleaning business. Don't let it run you.",
    "Your business shouldn't depend on you remembering everything.",
    "More than managing jobs.",
    "Three experiences. One connected business.",
    "From first impressions to lasting relationships.",
    "Different services. One connected operation.",
    "Build a business worth scaling.",
    "We didn’t study cleaning businesses from the outside. We built one.",
    "You built a business to create a better life. Not to spend your life managing a business.",
    "One platform. Every feature. Your team size.",
    "Before you grow, understand where you stand.",
    "Get to know SCRUB.",
    "Build the cleaning business you want to run.",
  ]);
  expect(page.querySelectorAll("h1")).toHaveLength(1);
  expect([...page.querySelectorAll(".home-pillar-list h3")].map((item) => item.textContent)).toEqual(pillars.map(([title]) => title));
  expect([...page.querySelectorAll(".journey-panel h3")].map((item) => item.textContent)).toEqual([
    "Attract", "Convert", "Organize", "Deliver", "Verify", "Get paid", "Grow",
  ]);
  for (const stage of journeyStages) expect(page.textContent).toContain(stage.narrative);
  expect(page.textContent).toContain("Illustrative product experience using fictional business data.");
  expect(page.textContent).toContain("BrightSide Cleaning Co.");
  expect(page.textContent).toContain("Sarah Johnson");
  expect(page.textContent).toContain("Elena");
  expect(page.textContent).toContain("Riverstone Retreat");
  expect(page.querySelectorAll("#platform article")).toHaveLength(6);
  expect(page.querySelectorAll("#solutions article")).toHaveLength(3);
  expect(page.querySelectorAll(".home-experience-grid article")).toHaveLength(3);
});

it("preserves live destinations, safe Showcase fallbacks and native FAQ disclosures", () => {
  vi.stubEnv("VITE_ENABLE_DEMO_MODE", "false");
  const page = renderPage();
  for (const href of ["/get-started", "/showcase", "/login", "/privacy", "/terms", "/contact", "#product-proof", "#pricing"]) {
    expect(page.querySelector(`a[href="${href}"]`)).not.toBeNull();
  }
  expect(page.querySelector('a[href^="/internal/demo/"]')).toBeNull();
  expect(page.querySelector('a[href^="/platform/"], a[href^="/solutions/"]')).toBeNull();
  expect([...page.querySelectorAll("#faq details")].map((detail) => [
    detail.querySelector("summary")?.textContent, detail.querySelector("p")?.textContent,
  ])).toEqual([...faqs, [en.homeConversion.faqQuestion, en.homeConversion.faqAnswer]]);
  expect(page.querySelector("#faq details[open]")).toBeNull();

  vi.stubEnv("VITE_ENABLE_DEMO_MODE", "true");
  const demo = renderPage();
  expect([...demo.querySelectorAll(".journey-panel a")].map((link) => link.getAttribute("href"))).toEqual([
    "/showcase", "/internal/demo/owner/requests", "/internal/demo/owner/jobs",
    "/internal/demo/worker/jobs", "/showcase", "/internal/demo/owner/financials", "/internal/demo/client",
  ]);
});

it("respects assessment rollout and retains standard and localized promotion pricing", () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-02-01T00:00:00Z"));
  const page = renderPage();
  expect(page.querySelector('main a[href="/assessment"]')?.textContent).toContain("Take the free Operations Assessment");
  for (const price of ["$34.99", "$64.99", "$149.99"]) expect(page.querySelector("#pricing")?.textContent).toContain(price);
  for (const plan of ["solo", "team", "pro"]) expect(page.querySelector(`a[href="/get-started?plan=${plan}"]`)).not.toBeNull();
  expect(page.textContent).not.toContain("SCRUBHOLIDAY");

  flags.assessment = false;
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-15T00:00:00Z"));
  const activeCampaign = renderPage();
  expect(activeCampaign.querySelector('a[href="/assessment"]')).toBeNull();
  expect(activeCampaign.textContent).toContain("SCRUBHOLIDAY");
  expect(activeCampaign.textContent).toContain(new Intl.NumberFormat("es-US", { style: "currency", currency: "USD" }).format(34.99 * .5));
});

it("supports keyboard-ready stage navigation, restart and deduplicated intent analytics in Strict Mode", async () => {
  vi.stubEnv("VITE_ENABLE_DEMO_MODE", "false");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const selected = () => container.querySelector('[aria-current="step"]')?.textContent;
  const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === label)!;
  const choose = (index: number) => container.querySelectorAll<HTMLButtonElement>(".journey-navigation button")[index];
  const click = async (element: HTMLElement) => act(async () => element.click());
  const events = (name: string) => track.mock.calls.filter(([event]) => event === name);

  try {
    await act(async () => root.render(createElement(StrictMode, null, createElement(ConnectedJourney))));
    expect(track).not.toHaveBeenCalled();
    expect(selected()).toContain("Attract");
    expect(button(" Previous").disabled).toBe(true);
    expect(choose(0).getAttribute("aria-controls")).toBe("journey-panel-attract");

    await click(choose(6));
    await click(choose(6));
    expect(selected()).toContain("Grow");
    expect(events("connected_journey_started")).toHaveLength(1);
    expect(events("connected_journey_stage_viewed").map(([, props]) => props.stage_id)).toEqual(["grow"]);
    expect(events("connected_journey_completed")).toEqual([[
      "connected_journey_completed", { navigation_method: "direct", sequential: false },
    ]]);

    await click(button(" Previous"));
    expect(selected()).toContain("Get paid");
    await click(button("Continue "));
    expect(selected()).toContain("Grow");
    expect(events("connected_journey_completed")).toHaveLength(1);

    const stageLink = container.querySelector<HTMLAnchorElement>('.journey-panel[data-current="true"] a')!;
    stageLink.addEventListener("click", (event) => event.preventDefault());
    await click(stageLink);
    expect(events("connected_journey_showcase_clicked")[0][1]).toEqual({
      stage_id: "grow", destination_id: "showcase",
    });

    await click(button("Restart "));
    expect(selected()).toContain("Attract");
    expect(events("connected_journey_restarted")).toHaveLength(1);
    for (let index = 1; index < journeyStages.length; index++) await click(button("Continue "));
    expect(events("connected_journey_completed")[1][1].sequential).toBe(true);
    expect(events("connected_journey_started")).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("hydrates the deterministic journey from its server markup without duplicate events", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  container.innerHTML = renderToString(createElement(ConnectedJourney));
  const initialHeading = container.querySelector("#journey-title-attract");
  const onRecoverableError = vi.fn();
  const root = hydrateRoot(container, createElement(ConnectedJourney), { onRecoverableError });
  try {
    await act(async () => {});
    expect(container.querySelector("#journey-title-attract")).toBe(initialHeading);
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
  }
});

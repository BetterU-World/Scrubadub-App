// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "../../i18n";
import { cleanerLimit, planDisplayName, planPrice, type ScrubPlan } from "../../../../../convex/lib/plans";
import { GetStartedPage } from "./GetStartedPage";
import { SubscribePage } from "../owner/SubscribePage";
import { TimeRecoveryCalculator } from "../auth/TimeRecoveryCalculator";
import { HomepagePricing } from "../auth/HomepagePricing";

const mocks = vi.hoisted(() => ({ checkout: vi.fn(), status: "canceled", feedback: vi.fn() }));
vi.mock("convex/react", () => ({ useAction: () => mocks.checkout, useQuery: () => ({ subscriptionStatus: mocks.status, planName: "Team" }) }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "owner", companyId: "company" }, sessionToken: "session" }), getStaffSessionToken: () => "session" }));
vi.mock("../../components/ui/FeedbackProvider", () => ({ useFeedback: () => ({ error: mocks.feedback }) }));
vi.mock("@vercel/analytics", () => ({ track: vi.fn() }));

let root: Root | undefined;
let container: HTMLDivElement;
const plans: ScrubPlan[] = ["solo", "team", "pro"];
async function mount(Component = GetStartedPage) {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(createElement(Component)));
}
async function unmount() { if (root) { await act(async () => root!.unmount()); root = undefined; container.remove(); } }
const selected = () => container.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!;
function capacity(plan: ScrubPlan) {
  return cleanerLimit(plan) === null ? i18n.t("homeConversion.unlimited") : i18n.t(plan === "solo" ? "homeConversion.capacity" : "homeConversion.capacityPlural", { count: cleanerLimit(plan)! });
}
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); mocks.checkout.mockReset().mockResolvedValue(undefined); mocks.status = "canceled";
  window.history.replaceState({}, "", "/get-started"); await i18n.changeLanguage("en");
});
afterEach(async () => { await unmount(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each(["en", "es"])("shows equal platform access and canonical capacity/pricing for every signup selection in %s", async language => {
  await i18n.changeLanguage(language);
  let shared: string | undefined;
  for (const plan of plans) {
    window.history.replaceState({}, "", `/get-started?plan=${plan}`); await mount();
    expect(selected().textContent).toContain(planDisplayName(plan));
    expect(selected().textContent).toContain(planPrice(plan));
    expect(selected().textContent).toContain(capacity(plan));
    for (const button of container.querySelectorAll('[aria-pressed]')) expect(button.textContent).toContain(i18n.t("homeConversion.all"));
    expect(container.querySelector(".card")?.textContent).toContain(i18n.t("homeConversion.all"));
    const included = container.querySelector("[data-shared-features]")!.textContent!;
    if (shared) expect(included).toBe(shared); else shared = included;
    expect(included).toContain(i18n.t("signupPricing.features.financials"));
    expect(container.textContent).not.toContain("signupPricing.");
    const home = document.createElement("div"); home.innerHTML = renderToString(createElement(HomepagePricing));
    const card = [...home.querySelectorAll("article")].find(article => article.querySelector("h3")?.textContent === planDisplayName(plan))!;
    expect(card.textContent).toContain(planPrice(plan)); expect(card.textContent).toContain(capacity(plan)); expect(card.textContent).toContain(i18n.t("homeConversion.all"));
    await unmount();
  }
});

it("retains default and invalid-query fallback and passes each chosen plan to unchanged public checkout", async () => {
  window.history.replaceState({}, "", "/get-started?plan=invalid&canceled=true"); await mount();
  expect(selected().textContent).toContain("Team"); expect(container.textContent).toContain(i18n.t("signupPricing.canceled"));
  const input = container.querySelector<HTMLInputElement>('input[type="email"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "pricing-test@example.com");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  for (const plan of plans) {
    const button = [...container.querySelectorAll<HTMLButtonElement>("[aria-pressed]")].find(button => button.textContent?.startsWith(planDisplayName(plan)))!;
    await act(async () => button.click());
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mocks.checkout).toHaveBeenLastCalledWith({ email: "pricing-test@example.com", plan, checkoutAttemptId: expect.any(String) });
  }
});

it.each(plans)("preserves %s from calculator through the existing signup query", async plan => {
  await mount(TimeRecoveryCalculator);
  const select = container.querySelector("select")!;
  await act(async () => { select.value = plan; select.dispatchEvent(new Event("change", { bubbles: true })); });
  const destination = container.querySelector("a")!.getAttribute("href")!;
  await unmount(); window.history.replaceState({}, "", destination); await mount();
  expect(selected().textContent).toContain(planDisplayName(plan));
});

it.each(["en", "es"])("aligns adjacent subscription selection in %s without changing checkout or the active billing branch", async language => {
  await i18n.changeLanguage(language); await mount(SubscribePage);
  for (const plan of plans) {
    const button = [...container.querySelectorAll<HTMLButtonElement>("[aria-pressed]")].find(button => button.textContent?.startsWith(planDisplayName(plan)))!;
    await act(async () => button.click());
    expect(selected().textContent).toContain(capacity(plan));
    expect(container.querySelector(".card")?.textContent).toContain(planPrice(plan));
    expect(container.querySelector(".card")?.textContent).toContain(i18n.t("homeConversion.all"));
    await act(async () => container.querySelector<HTMLButtonElement>(".card button")!.click());
    expect(mocks.checkout).toHaveBeenLastCalledWith({ userId: "owner", sessionToken: "session", tier: "cleaning_owner", plan });
  }
  await unmount(); mocks.status = "active"; await mount(SubscribePage);
  expect(container.querySelector('[aria-pressed]')).toBeNull();
  expect(container.textContent).toContain("Manage Billing");
});

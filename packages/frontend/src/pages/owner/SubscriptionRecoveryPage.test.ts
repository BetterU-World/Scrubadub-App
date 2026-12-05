// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "../../i18n";
import { SubscriptionRecoveryPage } from "./SubscriptionRecoveryPage";
const mocks = vi.hoisted(() => ({ get: vi.fn(), checkout: vi.fn(), portal: vi.fn(), resume: vi.fn(), close: vi.fn(), invalidate: vi.fn(), user: { _id: "owner", role: "owner", companyName: "Original company" } as any, token: "verified-session" }));
vi.mock("convex/react", () => ({ useAction: (ref: any) => ({ "actions/subscriptionRecovery:getBillingRecovery": mocks.get, "actions/billing:createCheckoutSession": mocks.checkout, "actions/billing:createBillingPortalSession": mocks.portal, "actions/subscriptionRecovery:resumeAutomaticRenewal": mocks.resume, "actions/subscriptionRecovery:closePendingCheckout": mocks.close } as any)[getFunctionName(ref)] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user, sessionToken: mocks.token, signOut: vi.fn() }) }));
vi.mock("@/lib/staffSession", () => ({ invalidateStaffSession: (...args: any[]) => mocks.invalidate(...args) }));
const initial = () => ({ kind: "checkout", companyName: "Original company", trial: "unknown", trialDays: 0, graceExpiresAt: null, endsAt: null, restored: false, canManage: true, canResume: false, canCheckout: true, canCloseCheckout: false, pendingPlan: null, plans: [{ plan: "solo", amount: 3499, currency: "usd", allowed: false }, { plan: "team", amount: 6499, currency: "usd", allowed: true }, { plan: "pro", amount: 14999, currency: "usd", allowed: true }] });
let root: Root, host: HTMLDivElement;
beforeEach(async () => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.clearAllMocks(); mocks.user = { _id: "owner", role: "owner" }; mocks.token = "verified-session"; mocks.get.mockResolvedValue(initial()); mocks.checkout.mockResolvedValue(null); mocks.portal.mockResolvedValue(null); mocks.close.mockResolvedValue(null); mocks.resume.mockResolvedValue(null); window.history.replaceState({}, "", "/billing/recovery"); await i18n.changeLanguage("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function mount(props = {}) { const location = memoryLocation({ path: window.location.pathname, record: true }); await act(async () => root.render(createElement(Router, { hook: location.hook, children: createElement(SubscriptionRecoveryPage, props) }))); return location; }
function button(key: string) { return [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === i18n.t(`billingRecovery.${key}`))!; }
it.each(["en", "es"])("renders actual server pricing, capacity and no-repeat-trial disclosure in %s", async language => {
  await i18n.changeLanguage(language); await mount(); expect(host.textContent).toContain("Original company"); expect(host.textContent).toContain(i18n.t("billingRecovery.noTrial"));
  const solo = host.querySelector<HTMLButtonElement>('[aria-pressed="false"]')!; expect(solo.disabled).toBe(true);
  expect(host.textContent).toContain(new Intl.NumberFormat(language, { style: "currency", currency: "usd" }).format(64.99)); expect(host.textContent).not.toContain("billingRecovery.");
  await act(async () => button("reactivate").click()); expect(mocks.checkout).toHaveBeenCalledWith({ userId: "owner", sessionToken: "verified-session", tier: "cleaning_owner", plan: "team" });
});
it.each(["manage", "scheduled", "past_due", "unpaid", "incomplete", "verify", "support", "complimentary"])("renders the server-selected %s state without inventing purchase eligibility", async kind => {
  mocks.get.mockResolvedValue({ ...initial(), kind, canCheckout: false, plans: [], canResume: kind === "scheduled", graceExpiresAt: kind === "past_due" ? Date.now() + 3600000 : null });
  await mount(); expect(host.querySelector("h1")?.textContent).toBe(i18n.t(`billingRecovery.states.${kind}.title`)); expect(host.querySelector('[aria-pressed]')).toBeNull(); expect(button("reactivate")).toBeUndefined();
  if (kind === "scheduled") { await act(async () => button("resume").click()); expect(mocks.resume).toHaveBeenCalledWith({ userId: "owner", sessionToken: "verified-session" }); }
});
it("bounds return polling, never treats a success URL as proof, and creates no Checkout while polling", async () => {
  vi.useFakeTimers(); window.history.replaceState({}, "", "/billing/success?session_id=untrusted"); mocks.get.mockResolvedValue({ ...initial(), kind: "incomplete", canCheckout: false, plans: [] });
  const location = await mount({ verifyReturn: true });
  for (let i = 0; i < 6; i++) await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  expect(mocks.get).toHaveBeenCalledTimes(5); expect(mocks.get).toHaveBeenCalledWith({ userId: "owner", sessionToken: "verified-session", sessionId: "untrusted" }); expect(location.history).not.toContain("/"); expect(mocks.checkout).not.toHaveBeenCalled();
});
it("shows verified restoration guidance before the owner chooses to return to the workspace", async () => {
  mocks.get.mockResolvedValue({ ...initial(), kind: "manage", restored: true, canCheckout: false, plans: [] }); const location = await mount({ verifyReturn: true }); expect(location.history.at(-1)).toBe("/billing/recovery"); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.restoredTitle")); expect(host.querySelector('a[href="/"]')).not.toBeNull();
});
it("does not expire an abandoned Checkout from cancel navigation; closing it requires the explicit owner action", async () => {
  mocks.get.mockResolvedValue({ ...initial(), kind: "pending", canCheckout: false, plans: [], pendingPlan: "solo", canCloseCheckout: true }); await mount({ canceled: true });
  expect(mocks.close).not.toHaveBeenCalled(); expect(host.textContent).toContain(i18n.t("billingRecovery.checkoutCanceled"));
  await act(async () => button("closeCheckout").click()); expect(mocks.close).toHaveBeenCalledWith({ userId: "owner", sessionToken: "verified-session" });
});
it("prevents repeated submissions while an operation is in flight", async () => {
  let finish!: (x: null) => void; mocks.checkout.mockImplementation(() => new Promise(resolve => { finish = resolve; })); await mount();
  await act(async () => { button("reactivate").click(); button("reactivate").click(); }); expect(mocks.checkout).toHaveBeenCalledTimes(1); await act(async () => finish(null));
});
it("uses existing session invalidation and an understandable retry state on expired authentication", async () => {
  mocks.get.mockRejectedValue(new Error("A verified session is required. Please sign in again.")); await mount(); expect(mocks.invalidate).toHaveBeenCalledWith("verified-session"); expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(button("verify").disabled).toBe(false);
});
it.each(["manager", "cleaner", "affiliate", "client"])("never queries recovery or offers management to a %s", async role => {
  mocks.user = { _id: "other", role }; await mount(); expect(mocks.get).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(button("manage")).toBeUndefined();
});

it("uses current server guidance after access changes instead of retaining an old restored result", async () => {
  mocks.get.mockResolvedValue({ ...initial(), kind: "manage", restored: true, canCheckout: false, plans: [] });
  const guidance = { kind: "restricted", deadlineAt: Date.parse("2026-12-04T12:00:00Z"), nextEvaluationAt: null, timezone: "UTC", enforced: true, operationsAvailable: false, verifiedAvailable: false, complimentary: false };
  await mount({ guidance }); expect(host.querySelector("h1")?.textContent).toBe(i18n.t("subscriptionGuidance.states.restricted.title"));
  expect(host.textContent).not.toContain(i18n.t("subscriptionGuidance.restoredTitle")); expect(host.textContent).toContain(i18n.t("subscriptionGuidance.states.restricted.body"));
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calculateEstimate, type EstimateInput } from "../../../../../convex/lib/smartEstimatePricing";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { QuickEstimateForm, QuickEstimatePage } from "./QuickEstimatePage";
import { estimatePreview } from "../../components/owner/EstimateControls";

const mocks = vi.hoisted(() => ({ language: "en", allowed: true, restricted: false,
  save: vi.fn(), navigate: vi.fn(), query: vi.fn(), customers: [] as Array<{ _id: string; displayName: string; email?: string }> }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children), useLocation: () => ["/estimates/quick", mocks.navigate] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "owner", companyId: "company", role: "owner" }, sessionToken: "synthetic" }) }));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({ useWorkspaceRestriction: () => ({ restricted: mocks.restricted }) }));
vi.mock("convex/react", () => ({ useMutation: () => mocks.save, useQuery: (reference: Parameters<typeof getFunctionName>[0], args: unknown) => {
  const name = getFunctionName(reference); mocks.query(name, args);
  if (args === "skip") return undefined;
  if (name.endsWith(":quickAccess")) return mocks.allowed;
  if (name.endsWith(":listForSelect")) return mocks.customers;
  return [];
} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: mocks.language }, t: (key: string) =>
  key.split(".").reduce<any>((obj, part) => obj?.[part], mocks.language === "es" ? es : en) ?? key }) }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.language = "en"; mocks.allowed = true; mocks.restricted = false; mocks.customers = []; vi.clearAllMocks();
  mocks.save.mockReset();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === text)!;
const change = async (labelText: string, value: string) => {
  const label = Array.from(container.querySelectorAll("label")).find(item => item.textContent?.startsWith(labelText))!;
  const input = label.querySelector("input,select") as HTMLInputElement;
  await act(async () => { input.value = value; Simulate.change(input); });
};
const render = async () => act(async () => root.render(createElement(QuickEstimateForm, { auth: { userId: "owner" as any, sessionToken: "synthetic" },
  profiles: [], save: mocks.save, onSaved: mocks.navigate })));

describe("Quick Estimate transient UI", () => {
  it.each(["en", "es"])("calculates Flat immediately without writes, then cancels intake without losing inputs (%s)", async language => {
    mocks.language = language; const copy = language === "es" ? es : en;
    await render();
    expect(button(copy.quickEstimate.save).disabled).toBe(true);
    expect(container.querySelector('input[type="email"]')).toBeNull();
    await change(copy.smartEstimates.fields.flatBase, "0");
    expect(button(copy.quickEstimate.save).disabled).toBe(false);
    const money = (amount: number) => new Intl.NumberFormat(language, { style: "currency", currency: "USD" }).format(amount);
    expect(container.querySelector("output")?.textContent).toBe(money(0));
    await change(copy.smartEstimates.fields.flatBase, "205.25");
    expect(container.querySelector("output")?.textContent).toBe(money(205.25));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.query.mock.calls.every(([, args]) => args === "skip")).toBe(true);
    await act(async () => button(copy.quickEstimate.save).click());
    expect(document.activeElement?.id).toBe("quick-estimate-customer");
    expect(container.textContent).toContain(copy.quickEstimate.saveHelp);
    await change(copy.quickEstimate.name, "Real Prospect");
    await act(async () => button(copy.common.cancel).click());
    expect(container.querySelector("output")?.textContent).toBe(money(205.25));
    await act(async () => button(copy.quickEstimate.save).click());
    expect((container.querySelector('input[autocomplete="name"]') as HTMLInputElement).value).toBe("Real Prospect");
    expect(mocks.save).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("quickEstimate.");
  });

  it("preserves calculation, contact and operation key on failure and completes a retry that had not committed", async () => {
    mocks.save.mockRejectedValueOnce(new Error("network failure")).mockResolvedValueOnce({ requestId: "request", estimateId: "estimate", recovered: false });
    await render(); await change(en.smartEstimates.fields.flatBase, "200");
    await act(async () => button(en.quickEstimate.save).click());
    await change(en.quickEstimate.name, "Real"); await change(en.quickEstimate.email, "real@test.dev");
    await act(async () => Simulate.submit(container.querySelector("form")!));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(en.quickEstimate.saveFailed);
    expect(document.activeElement).toBe(container.querySelector('[role="alert"]'));
    expect(container.querySelector("output")?.textContent).toContain("200.00");
    expect((container.querySelector('input[type="email"]') as HTMLInputElement).value).toBe("real@test.dev");
    await act(async () => Simulate.submit(container.querySelector("form")!));
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[0][0].idempotencyKey).toBe(mocks.save.mock.calls[1][0].idempotencyKey);
    expect(mocks.save.mock.calls[0][0]).toMatchObject({ input: { baseCents: 20000 }, customer: { kind: "prospect", name: "Real", email: "real@test.dev" } });
    expect(mocks.navigate).toHaveBeenCalledWith({ requestId: "request", estimateId: "estimate", recovered: false });
  });

  it("continues directly after an ordinary first save", async () => {
    mocks.save.mockResolvedValueOnce({ requestId: "request", estimateId: "estimate", recovered: false });
    await render(); await change(en.smartEstimates.fields.flatBase, "200");
    await act(async () => button(en.quickEstimate.save).click());
    await change(en.quickEstimate.name, "Real"); await change(en.quickEstimate.email, "real@test.dev");
    await act(async () => Simulate.submit(container.querySelector("form")!));
    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith({ requestId: "request", estimateId: "estimate", recovered: false });
    expect(container.textContent).not.toContain(en.quickEstimate.recoveredTitle);
  });

  it.each(["en", "es"])("keeps revised pricing/contact visible and announces recovered work instead of silently navigating (%s)", async locale => {
    mocks.language = locale; const copy = locale === "es" ? es : en;
    mocks.save.mockRejectedValueOnce(new Error("Response lost after commit"))
      .mockResolvedValueOnce({ requestId: "original-request", estimateId: "original-estimate", recovered: true });
    await render(); await change(copy.smartEstimates.fields.flatBase, "200");
    await act(async () => button(copy.quickEstimate.save).click());
    await change(copy.quickEstimate.name, "Original"); await change(copy.quickEstimate.email, "original@test.dev");
    await act(async () => Simulate.submit(container.querySelector("form")!));
    await change(copy.smartEstimates.fields.flatBase, "250");
    await change(copy.quickEstimate.name, "Revised"); await change(copy.quickEstimate.email, "revised@test.dev");
    await act(async () => Simulate.submit(container.querySelector("form")!));
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[0][0].idempotencyKey).toBe(mocks.save.mock.calls[1][0].idempotencyKey);
    expect(mocks.save.mock.calls[1][0]).toMatchObject({ input: { baseCents: 25000 }, customer: { name: "Revised", email: "revised@test.dev" } });
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(container.textContent).toContain(copy.quickEstimate.recoveredTitle);
    expect(container.textContent).toContain(copy.quickEstimate.recoveredHelp);
    const recovery = container.querySelector('section[aria-labelledby="quick-estimate-recovery"]')!;
    expect(document.activeElement).toBe(recovery);
    const review = recovery.querySelector("a")!;
    expect(review.href).toContain("/requests/original-request?estimate=1");
    expect(review.target).toBe("_blank");
    expect(review.rel).toContain("noopener");
    expect((container.querySelector('input[type="email"]') as HTMLInputElement).value).toBe("revised@test.dev");
    expect(container.querySelector("output")?.textContent).toContain(locale === "es" ? "250,00" : "250.00");
    expect(button(copy.quickEstimate.confirmSave)).toBeUndefined();
    await act(async () => Simulate.submit(container.querySelector("form")!));
    expect(mocks.save).toHaveBeenCalledTimes(2);
  });

  it.each(["en", "es"])("shows customers without email as unavailable and explains the limitation without duplicate/fake-contact workarounds (%s)", async locale => {
    mocks.language = locale; const copy = locale === "es" ? es : en;
    mocks.customers = [{ _id: "missing", displayName: "Customer without email" }, { _id: "spaces", displayName: "Whitespace email", email: " " },
      { _id: "available", displayName: "Existing", email: "real@test.dev" }];
    await render(); await change(copy.smartEstimates.fields.flatBase, "200");
    await act(async () => button(copy.quickEstimate.save).click());
    for (const id of ["missing", "spaces"]) {
      const option = container.querySelector(`option[value="${id}"]`) as HTMLOptionElement;
      expect(option).not.toBeNull(); expect(option.disabled).toBe(true);
      expect(option.textContent).toContain(copy.quickEstimate.emailMissing);
    }
    expect((container.querySelector('option[value="available"]') as HTMLOptionElement).disabled).toBe(false);
    expect(container.textContent).toContain(copy.quickEstimate.emailMissingHelp);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("renders all four methods with canonical live results, half baths and appropriate numeric scales", async () => {
    await render();
    await change(en.smartEstimates.strategy, "square_feet");
    await change(en.smartEstimates.fields.areaHundredths, "1000.25");
    await change(en.smartEstimates.fields.areaRateHundredthCents, "0.10");
    expect(container.querySelector("output")?.textContent).toContain("100.03");
    await change(en.smartEstimates.strategy, "hourly");
    await change(en.smartEstimates.fields.laborMinutes, "90"); await change(en.smartEstimates.fields.hourlyRateCents, "60");
    expect(container.querySelector("output")?.textContent).toContain("90.00");
    expect(container.textContent).toContain(en.smartEstimates.laborHelp);
    await change(en.smartEstimates.strategy, "rooms");
    for (const [key, value] of [["baseCents", "100"], ["bedrooms", "2"], ["bedroomRateCents", "25"], ["bathHalves", "1.5"], ["bathroomRateCents", "20"]]) {
      await change(en.smartEstimates.fields[key as keyof typeof en.smartEstimates.fields], value);
    }
    expect(container.querySelector("output")?.textContent).toContain("180.00");
    const bathLabel = Array.from(container.querySelectorAll("label")).find(item => item.textContent?.startsWith(en.smartEstimates.fields.bathHalves))!;
    expect(bathLabel.querySelector("input")?.getAttribute("step")).toBe("0.5");
    await change(en.smartEstimates.fields.bathHalves, "");
    expect(button(en.quickEstimate.save).disabled).toBe(true);
  });

  it("enforces minimum override reasons and never treats an override as the missing base", async () => {
    await render(); await change(en.smartEstimates.fields.override, "150");
    expect(button(en.quickEstimate.save).disabled).toBe(true);
    await change(en.smartEstimates.fields.flatBase, "200"); await change(en.smartEstimates.fields.minimumCents, "180");
    expect(container.textContent).toContain(en.smartEstimates.overrideReasonRequired);
    await change(en.smartEstimates.overrideReason, "Reviewed scope");
    expect(button(en.quickEstimate.save).disabled).toBe(false);
    expect(container.querySelector("output")?.textContent).toContain("150.00");
  });

  it("does not expose the route form when authoring or workspace access is denied", async () => {
    mocks.allowed = false;
    await act(async () => root.render(createElement(QuickEstimatePage)));
    expect(container.textContent).toContain(en.quickEstimate.unavailable);
    expect(container.querySelector("output")).toBeNull();
    expect(mocks.save).not.toHaveBeenCalled();
    mocks.allowed = true; mocks.restricted = true;
    await act(async () => root.render(createElement(QuickEstimatePage)));
    expect(container.querySelector("output")).toBeNull();
  });
});

it.each<EstimateInput>([
  { strategy: "flat", cadence: "one_time", baseCents: 0 },
  { strategy: "square_feet", cadence: "one_time", areaHundredths: 100025, areaRateHundredthCents: 1000 },
  { strategy: "hourly", cadence: "monthly", laborMinutes: 91, hourlyRateCents: 6001 },
  { strategy: "rooms", cadence: "one_time", baseCents: 10000, bedrooms: 2, bedroomRateCents: 2500, bathHalves: 3, bathroomRateCents: 2000 },
])("shares authoritative preview behavior for $strategy", input => {
  expect(estimatePreview(input).calculation).toEqual(calculateEstimate(input, []));
});

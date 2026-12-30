// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ locale: "en", calls: [] as any[] }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key.split(".").reduce((v: any, k) => v?.[k], state.locale === "es" ? es : en) ?? key }) }));
vi.mock("wouter", () => ({ Link: ({ href, children }: any) => createElement("a", { href }, children) }));
vi.mock("convex/react", () => ({
  useQuery: () => ({ revision: 10, digest: "review", emailMissing: ["email"], linkMissing: ["customer", "location"], portalMissing: ["portal"],
    content: {}, status: "draft", pending: false, issueNumber: null, operationalRequestRequired: false }),
  usePaginatedQuery: () => ({ results: [], status: "Exhausted" }),
  useAction: () => async (args: any) => state.calls.push(args),
  useMutation: () => async (args: any) => state.calls.push(args),
}));
vi.mock("../ProposalContentView", () => ({ ProposalContentView: () => null }));
import { ProposalDeliveryPanel } from "./ProposalDeliveryPanel";
import { focusProposalField } from "./proposalFieldNavigation";
describe("real dialog blocker navigation", () => {
  it.each(["en", "es"])("closes the focus trap, expands the section and focuses customer/location/email in %s", async locale => {
    state.locale = locale; state.calls = []; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const copy = locale === "es" ? es : en, host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host);
    const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === text)!;
    try {
      await act(async () => root.render(createElement("div", null,
        createElement(ProposalDeliveryPanel, { auth: { userId: "owner" as any, sessionToken: "owner" }, proposalId: "proposal" as any,
          dirty: false, onChanged: vi.fn(), onResolve: focusProposalField }),
        createElement("details", null, createElement("summary", null, "Customer"),
          createElement("button", { "data-proposal-field": "customer" }, "Select customer"),
          createElement("input", { "data-proposal-field": "propertyAddress", defaultValue: "Unsaved location" }),
          createElement("input", { "data-proposal-field": "preliminaryEmail", defaultValue: "entered@example.test" })))));
      for (const [code, field] of [["customer", "customer"], ["location", "propertyAddress"], ["email", "preliminaryEmail"]]) {
        host.querySelector("details")!.open = false;
        await act(async () => button(copy.proposalDelivery.review).click());
        if (code === "email") await act(async () => {
          const select = document.querySelector("select")!; select.value = "email"; select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await act(async () => {
          button(copy.proposalDelivery.missing[code as "customer" | "location" | "email"]).click();
        });
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(host.querySelector("details")!.open).toBe(true);
        expect(document.activeElement).toBe(host.querySelector(`[data-proposal-field="${field}"]`));
      }
      expect((host.querySelector('[data-proposal-field="propertyAddress"]') as HTMLInputElement).value).toBe("Unsaved location");
      expect(state.calls).toEqual([]);
    } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
  });
});

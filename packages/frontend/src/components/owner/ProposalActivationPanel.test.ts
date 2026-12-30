// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ locale: "en", plan: null as any, calls: [] as any[], respond: undefined as undefined | ((a: any) => Promise<any>) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, args?: any) => {
  const value = key.split(".").reduce((v: any, k) => v?.[k], state.locale === "es" ? es : en);
  return typeof value === "string" ? value.replace(/\{\{(\w+)\}\}/g, (_: any, k: string) => args?.[k] ?? "") : key;
} }) }));
vi.mock("convex/react", () => ({ useQuery: () => state.plan, useMutation: () => async (a: any) => { state.calls.push(a); return state.respond?.(a) ?? { jobId: "job" }; } }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("./ServiceAgreementCard", () => ({ ServiceAgreementCard: () => createElement("p", null, "Agreement") }));
import { ProposalActivationPanel } from "./ProposalActivationPanel";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); state.locale = "en"; state.calls = []; state.respond = undefined;
  state.plan = { issueId: "issue", revision: 1, digest: "review1", customerName: "Accepted Customer", address: "1 Main", publicScope: "Accepted public scope",
    basis: "one_time", amountCents: 16500, timezone: "America/New_York", frequency: "one_time", properties: [{ id: "property", name: "Home", address: "1 Main" }],
    jobTypes: ["standard", "deep_clean"], canCreateProperty: false, actions: [{ intent: "one_time", allowed: true, reason: "", result: null }] };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const copy = () => state.locale === "es" ? es : en;
function button(label: string) { return [...host.querySelectorAll("button")].find(b => b.textContent?.trim() === label)!; }
async function mount() { await act(async () => root.render(createElement(ProposalActivationPanel, { auth: { userId: "owner" as any, sessionToken: "owner" }, proposalId: "proposal" as any }))); }
async function choose() { await act(async () => button(copy().proposalActivation.actions.one_time).click()); }
async function fillDate() {
  await act(async () => {
    const input = host.querySelector('input[type="date"]')!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "2099-01-01");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function confirm() { await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click()); }
describe("activation review", () => {
  it.each(["en", "es"])("shows inherited terms and requires complete explicit confirmation in %s", async locale => {
    state.locale = locale; await mount(); expect(state.calls).toEqual([]);
    expect(host.textContent).toContain(copy().proposalActivation.serviceBilling);
    expect(host.textContent).toContain("Accepted public scope"); await choose();
    expect(button(copy().proposalActivation.activate).disabled).toBe(true);
    await fillDate(); await confirm(); expect(button(copy().proposalActivation.activate).disabled).toBe(false);
    await act(async () => { button(copy().proposalActivation.activate).click(); button(copy().proposalActivation.activate).click(); });
    expect(state.calls).toHaveLength(1); expect(state.calls[0]).toMatchObject({ intent: "one_time", expectedDigest: "review1", confirmed: true, scheduledDate: "2099-01-01" });
    expect(host.textContent).not.toMatch(/\b(QA|fixture|mock|staging|debug|Phase 04)\b/i);
    expect(host.textContent).not.toMatch(/proposal(?:Activation|Workspace)\./);
  });
  it("invalidates confirmation when the reactive plan changes", async () => {
    await mount(); await choose(); await fillDate(); await confirm();
    state.plan = { ...state.plan, digest: "review2" }; await mount();
    expect((host.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
    expect(button(en.proposalActivation.activate).disabled).toBe(true); expect(state.calls).toEqual([]);
  });
  it("retains the exact uncertain mutation for retry and reopens existing results", async () => {
    state.respond = async () => { throw Error("Lost response"); };
    await mount(); await choose(); await fillDate(); await confirm();
    await act(async () => button(en.proposalActivation.activate).click());
    expect(host.textContent).toContain(en.proposalActivation.errors.uncertain);
    await act(async () => button(en.estimateDrafts.retry).click());
    expect(state.calls).toHaveLength(2); expect(state.calls[1]).toEqual(state.calls[0]);
    state.plan = { ...state.plan, actions: [{ intent: "one_time", allowed: true, reason: "", result: { jobId: "existing" } }] }; await mount();
    expect(host.querySelector('a[href="/jobs/existing"]')).not.toBeNull();
    expect(button(en.proposalActivation.actions.one_time)).toBeUndefined();
  });
  it("shows existing monthly billing without inventing invoice timing or actionable unsupported terms", async () => {
    state.plan = { ...state.plan, basis: "fixed_monthly", actions: [{ intent: "commercial", allowed: false, reason: "permission", result: null }] };
    await mount(); expect(host.textContent).toContain(en.proposalActivation.monthlyBilling);
    expect(button(en.proposalActivation.actions.commercial).disabled).toBe(true);
    state.plan = { ...state.plan, basis: "unsupported", actions: [{ intent: "one_time", allowed: false, reason: "unsupported", result: null }] };
    await mount(); expect(host.textContent).toContain(en.proposalActivation.errors.unsupported);
    expect(state.calls).toEqual([]);
  });
});

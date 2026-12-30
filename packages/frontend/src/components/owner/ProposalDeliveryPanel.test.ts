// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ locale: "en", calls: [] as any[], missing: [] as string[], emailMissing: undefined as string[] | undefined, portalMissing: undefined as string[] | undefined,
  revision: 10, digest: "reviewed", recipient: "recipient@example.test", pending: false, canRetryEmail: false, action: undefined as undefined | ((args: any) => Promise<any>), print: vi.fn((..._args: any[]) => true) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, args?: any) => {
  const value = key.split(".").reduce((v: any, part) => v?.[part], ((args?.lng ?? state.locale) === "es" ? es : en) as any);
  return typeof value === "string" ? value.replace(/\{\{(\w+)\}\}/g, (_: any, name: string) => args?.[name] ?? "") : key;
} }) }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("../ui/DialogShell", () => ({ DialogShell: ({ open, children, footer }: any) => open ? createElement("div", { role: "dialog" }, children, footer) : null }));
vi.mock("../printProposalDocument", () => ({ printProposalDocument: (...args: any[]) => state.print(...args) }));
const content = { presentation: { locale: "en" as const }, company: { companyName: "Company" }, clientName: "Sam", proposal: { title: "Cleaning offer", scopeOfWork: "Clean floors", oneTimePriceLabel: "$150.00" } };
vi.mock("convex/react", () => ({
  useQuery: () => ({ revision: state.revision, digest: state.digest, emailMissing: state.emailMissing ?? state.missing, portalMissing: state.portalMissing ?? state.missing, linkMissing: state.missing, content, recipient: state.recipient, pending: state.pending, canRetryEmail: state.canRetryEmail, status: "draft", issueNumber: null, operationalRequestRequired: false }),
  usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  useMutation: (ref: any) => async (args: any) => { state.calls.push({ name: getFunctionName(ref), args }); return null; },
  useAction: (ref: any) => async (args: any) => { state.calls.push({ name: getFunctionName(ref), args }); if (state.action) return state.action(args); return { issueId: "issue", revision: 11, url: args.method === "link" ? "https://app.example.test/proposal/secure" : undefined }; },
}));
import { ProposalDeliveryPanel } from "./ProposalDeliveryPanel";
import { ProposalContentView } from "../ProposalContentView";
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); state.locale = "en"; state.calls = []; state.missing = []; state.emailMissing = undefined; state.portalMissing = undefined; state.revision = 10; state.digest = "reviewed"; state.recipient = "recipient@example.test"; state.pending = false; state.canRetryEmail = false; state.action = undefined; state.print.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
function button(text: string) { return [...host.querySelectorAll("button")].find(node => node.textContent?.trim() === text)!; }
async function mount(props: Partial<Parameters<typeof ProposalDeliveryPanel>[0]> = {}) { await act(async () => root.render(createElement(ProposalDeliveryPanel, { auth: { userId: "owner" as any, sessionToken: "owner" }, proposalId: "proposal" as any, dirty: false, onChanged: vi.fn(), ...props }))); }
async function openEmail() { await mount(); await act(async () => button(en.proposalDelivery.review).click()); await choose("email"); }
async function choose(method: string) { const select = host.querySelector("select")!; await act(async () => { select.value = method; select.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function confirm() { const boxes = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'); await act(async () => boxes[boxes.length - 1].click()); }
function explanations() { return document.getElementById(button(en.proposalDelivery.issue).getAttribute("aria-describedby")!)?.textContent ?? ""; }
describe("review and delivery controls", () => {
  it.each([["en", en], ["es", es]] as const)("prints a clearly private draft without issuing or creating a link in %s", async (locale, copy) => {
    state.locale = locale;
    await act(async () => root.render(createElement(ProposalContentView, { content: { ...content, presentation: { locale } }, draft: true })));
    expect(host.textContent).toContain(copy.proposalDelivery.draft);
    await act(async () => button(copy.proposalDelivery.print).click());
    expect(state.print).toHaveBeenCalledTimes(1); expect((state.print.mock.calls[0]?.[0] as HTMLElement).textContent).toContain(copy.proposalDelivery.draft);
    expect(state.calls).toEqual([]);
  });
  it.each(["link", "portal", "email"] as const)("requires explicit review and invokes only the selected %s method", async method => {
    await mount(); await act(async () => button(en.proposalDelivery.review).click());
    const select = host.querySelector("select")!;
    await act(async () => { select.value = method; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(button(en.proposalDelivery.issue).disabled).toBe(true); expect(state.calls).toEqual([]);
    const checkboxes = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    await act(async () => checkboxes[checkboxes.length - 1].click());
    await act(async () => button(en.proposalDelivery.issue).click());
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0].name).toBe(method === "email" ? "proposalDeliveryActions:sendProposal" : "proposalDeliveryActions:publishProposal");
    if (method !== "email") expect(state.calls[0].args).toMatchObject({ method, reviewed: true, expectedRevision: 10, reviewDigest: "reviewed" });
    else expect(state.calls[0].args).toMatchObject({ expectedReviewDigest: "reviewed", expectedRecipientEmail: "recipient@example.test" });
    expect(host.textContent).not.toMatch(/\b(QA|fixture|mock|staging|debug|deployment|Phase 03)\b/i);
  });
  it("keeps unsupported recurring issuance disabled and gives an actionable explanation", async () => {
    state.missing = ["recurring"]; await mount(); await act(async () => button(en.proposalDelivery.review).click());
    expect(host.textContent).toContain(en.proposalDelivery.missing.recurring);
    expect(button(en.proposalDelivery.issue).disabled).toBe(true); expect(state.calls).toEqual([]);
  });

  it.each([["en", en], ["es", es]] as const)("explains the explicit confirmation beside the disabled action in %s", async (locale, copy) => {
    state.locale = locale; await mount(); await act(async () => button(copy.proposalDelivery.review).click()); await choose("email");
    const issue = button(copy.proposalDelivery.issue); expect(issue.disabled).toBe(true);
    expect(document.getElementById(issue.getAttribute("aria-describedby")!)?.textContent).toContain(copy.proposalDelivery.confirmBeforeIssuing);
    await confirm(); expect(issue.disabled).toBe(false); expect(state.calls).toEqual([]);
    expect(host.textContent).toContain(copy.proposalDelivery.readyToIssue);
  });

  it("lists channel-specific recipient and location requirements without blocking secure-link delivery", async () => {
    state.missing = ["location"]; state.emailMissing = ["email", "location"]; state.recipient = ""; await openEmail(); await confirm();
    expect(explanations()).toContain(en.proposalDelivery.missing.email); expect(explanations()).toContain(en.proposalDelivery.missing.location);
    expect(button(en.proposalDelivery.issue).disabled).toBe(true); await choose("link"); await confirm();
    expect(button(en.proposalDelivery.issue).disabled).toBe(true); expect(explanations()).toContain(en.proposalDelivery.missing.location);
    state.missing = []; state.emailMissing = ["email"]; state.revision = 11; state.digest = "saved address"; await mount({ knownRevision: 11 }); await confirm();
    expect(button(en.proposalDelivery.issue).disabled).toBe(false); expect(explanations()).not.toContain(en.proposalDelivery.missing.email); expect(state.calls).toEqual([]);
  });

  it("keeps portal requirements isolated and becomes ready when the live relationship review changes", async () => {
    state.portalMissing = ["portal"]; await mount(); await act(async () => button(en.proposalDelivery.review).click()); await choose("portal"); await confirm();
    expect(explanations()).toContain(en.proposalDelivery.missing.portal); expect(button(en.proposalDelivery.issue).disabled).toBe(true);
    state.portalMissing = []; state.digest = "new relationship"; await mount();
    expect(host.querySelector("select")?.value).toBe("portal"); expect(explanations()).toContain(en.proposalDelivery.confirmBeforeIssuing);
    await confirm(); expect(button(en.proposalDelivery.issue).disabled).toBe(false); expect(state.calls).toEqual([]);
  });

  it("explains dirty edits and waits for the acknowledged Save revision without losing email selection", async () => {
    await openEmail(); await confirm(); await mount({ dirty: true, knownRevision: 10 });
    expect(explanations()).toContain(en.proposalDelivery.saveBeforeIssuing); expect(button(en.proposalDelivery.issue).disabled).toBe(true);
    await mount({ dirty: false, knownRevision: 11 }); expect(explanations()).toContain(en.proposalDelivery.updatingReview);
    state.revision = 11; state.digest = "saved revision"; await mount({ dirty: false, knownRevision: 11 });
    expect(host.querySelector("select")?.value).toBe("email"); expect(explanations()).not.toContain(en.proposalDelivery.updatingReview);
    await confirm(); expect(button(en.proposalDelivery.issue).disabled).toBe(false); await act(async () => button(en.proposalDelivery.issue).click());
    expect(state.calls).toHaveLength(1); expect(state.calls[0].args.expectedProposalRevision).toBe(11);
  });

  it("explains workspace and pending-result restrictions without calling a delivery action", async () => {
    await openEmail(); await mount({ restricted: true }); expect(explanations()).toContain(en.proposalDelivery.workspaceRestricted);
    expect(button(en.proposalDelivery.issue).disabled).toBe(true); await mount(); state.pending = true; await mount(); await confirm();
    expect(explanations()).toContain(en.proposalDelivery.pending); expect(button(en.proposalDelivery.issue).disabled).toBe(true); expect(state.calls).toEqual([]);
  });

  it("prevents duplicate rapid clicks while explaining an in-flight action", async () => {
    let finish!: (value: any) => void; state.action = () => new Promise(resolve => { finish = resolve; }); await openEmail(); await confirm();
    const issue = button(en.proposalDelivery.issue); await act(async () => { issue.click(); issue.click(); });
    expect(state.calls).toHaveLength(1); expect(host.textContent).toContain(en.proposalDelivery.issuing);
    await act(async () => finish(null)); expect(state.calls).toHaveLength(1);
  });

  it("retries the identical unconfirmed operation rather than starting another delivery", async () => {
    state.action = async () => { throw Error("Connection interrupted"); }; await openEmail(); await confirm(); await act(async () => button(en.proposalDelivery.issue).click());
    const prior = state.calls[0]; expect(host.querySelector("select")?.disabled).toBe(true);
    state.action = async () => null; await act(async () => button(en.estimateDrafts.retry).click());
    expect(state.calls).toHaveLength(2); expect(state.calls[1]).toEqual(prior);
  });

  it("returns to the proposal to resolve requirements without issuing", async () => {
    state.missing = ["customer"]; await openEmail(); await act(async () => button(en.proposalDelivery.backToProposal).click());
    expect(host.querySelector('[role="dialog"]')).toBeNull(); expect(state.calls).toEqual([]);
  });

  it("does not expose an unknown readiness code as product copy", async () => {
    state.missing = ["unrecognized-internal-code"]; await openEmail();
    expect(explanations()).toContain(en.proposalDelivery.resolveDetails); expect(host.textContent).not.toContain("unrecognized-internal-code");
    expect(button(en.proposalDelivery.issue).disabled).toBe(true); expect(state.calls).toEqual([]);
  });
});

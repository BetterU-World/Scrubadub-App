// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ locale: "en", calls: [] as any[], missing: [] as string[], print: vi.fn((..._args: any[]) => true) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, args?: any) => {
  const value = key.split(".").reduce((v: any, part) => v?.[part], ((args?.lng ?? state.locale) === "es" ? es : en) as any);
  return typeof value === "string" ? value.replace(/\{\{(\w+)\}\}/g, (_: any, name: string) => args?.[name] ?? "") : key;
} }) }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("../ui/DialogShell", () => ({ DialogShell: ({ open, children }: any) => open ? createElement("div", { role: "dialog" }, children) : null }));
vi.mock("../printProposalDocument", () => ({ printProposalDocument: (...args: any[]) => state.print(...args) }));
const content = { presentation: { locale: "en" as const }, company: { companyName: "Company" }, clientName: "Sam", proposal: { title: "Cleaning offer", scopeOfWork: "Clean floors", oneTimePriceLabel: "$150.00" } };
vi.mock("convex/react", () => ({
  useQuery: () => ({ revision: 10, digest: "reviewed", emailMissing: state.missing, portalMissing: state.missing, linkMissing: state.missing, content, recipient: "recipient@example.test", pending: false, canRetryEmail: false, status: "draft", issueNumber: null, operationalRequestRequired: false }),
  usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  useMutation: (ref: any) => async (args: any) => { state.calls.push({ name: getFunctionName(ref), args }); return null; },
  useAction: (ref: any) => async (args: any) => { state.calls.push({ name: getFunctionName(ref), args }); return { issueId: "issue", revision: 11, url: args.method === "link" ? "https://app.example.test/proposal/secure" : undefined }; },
}));
import { ProposalDeliveryPanel } from "./ProposalDeliveryPanel";
import { ProposalContentView } from "../ProposalContentView";
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); state.locale = "en"; state.calls = []; state.missing = []; state.print.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
function button(text: string) { return [...host.querySelectorAll("button")].find(node => node.textContent?.trim() === text)!; }
async function mount() { await act(async () => root.render(createElement(ProposalDeliveryPanel, { auth: { userId: "owner" as any, sessionToken: "owner" }, proposalId: "proposal" as any, dirty: false, onChanged: vi.fn() }))); }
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
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { EMPTY_PROPOSAL_FORM } from "../../components/owner/proposalEditorModel";
import { canContinueRecovered, workspaceContent } from "../../components/owner/proposalWorkspaceState";

const state = vi.hoisted(() => ({ locale: "en", row: undefined as any, readiness: undefined as any, calls: [] as any[], lost: false, occupied: false, normalSave: false, deliveryProps: undefined as any, navigate: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, args?: any) => {
  const value = key.split(".").reduce((value: any, part) => value?.[part], ((args?.lng ?? state.locale) === "es" ? es : en) as any);
  return typeof value === "string" ? value.replace(/\{\{(\w+)\}\}/g, (_: string, name: string) => String(args?.[name] ?? "")) : key;
} }) }));
vi.mock("wouter", () => ({ useLocation: () => ["/proposals/new", state.navigate], useRoute: () => [false, null], Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { _id: "owner", role: "owner" }, sessionToken: "owner" }) }));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({ useWorkspaceRestriction: () => ({ restricted: false }) }));
vi.mock("@/components/ui/DialogShell", () => ({ DialogShell: ({ open, title, children, footer, onOpenChange }: any) => open ? createElement("section", { role: "dialog", "aria-label": title }, children, footer, createElement("button", { onClick: () => onOpenChange(false) }, "Close")) : null }));
const preview = { company: { companyName: "Cleaning Company", companyEmail: null, companyPhone: null, companyLogoUrl: null }, clientName: "", presentation: { locale: "en" as const },
  proposal: { title: "", serviceFrequency: null, serviceFrequencyLabel: null, serviceFrequencyNotes: null, businessName: null, propertyAddress: null, scopeOfWork: null, notes: null, monthlyPriceCents: null, oneTimePriceCents: null, monthlyPriceLabel: null, oneTimePriceLabel: null, addOnLineItems: [], totals: { hasMonthlyPricing: false, hasOneTimePricing: false, hasUnfinalizedStartingAt: false, monthlyTotalLabel: null, oneTimeTotalLabel: null, baseMonthlyPriceCents: 0, baseOneTimePriceCents: 0, addOnMonthlyTotalCents: 0, addOnOneTimeTotalCents: 0, monthlyTotalCents: 0, oneTimeTotalCents: 0 } } };
vi.mock("convex/react", () => ({
  useQuery: (reference: any, args: any) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(reference);
    if (name === "proposalWorkspace:get") return state.row;
    if (name === "proposalPublishing:review") return state.readiness;
    if (name === "proposalWorkspace:preview") return { ...preview, clientName: args.values.clientName ?? "", proposal: { ...preview.proposal, title: args.values.title } };
    return [];
  },
  usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  useMutation: (reference: any) => async (args: any) => {
    const name = getFunctionName(reference); state.calls.push({ name, args });
    if (name === "proposalWorkspace:save") {
      if (state.normalSave) return { proposalId: "proposal", revision: 11, status: "saved" };
      if (!state.row) {
        state.row = { proposalId: "proposal", revision: 10, status: "draft", independent: true, archived: false, values: args.values, association: {}, preview };
        if (state.lost) throw Error("Lost committed response");
      }
      return { proposalId: "proposal", revision: state.row.revision, status: "recovered" };
    }
    if (name === "proposalWorkspace:associate" && state.occupied) return { proposalId: "proposal", revision: 10, status: "occupied", occupiedProposalId: "existing" };
    return { proposalId: "proposal", revision: 11, status: "saved" };
  },
}));
vi.mock("@/components/owner/ProposalDeliveryPanel", () => ({ ProposalDeliveryPanel: (props: any) => { state.deliveryProps = props; return null; } }));
vi.mock("@/components/owner/ProposalSalesWork", () => ({ ProposalSalesWork: () => null }));
import { ProposalWorkspace } from "./ProposalsPage";

let root: Root; let host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); state.locale = "en"; state.row = undefined; state.readiness = { linkMissing: ["customer", "location"] }; state.calls = []; state.lost = false; state.occupied = false; state.normalSave = false; state.deliveryProps = undefined; state.navigate.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function mount(initial: any = null) { await act(async () => root.render(createElement(ProposalWorkspace, { auth: { userId: "owner" as any, sessionToken: "owner" }, initial, access: { canManageClients: true, branded: true, salesWorkEnabled: true } }))); }
function button(text: string) { return Array.from(host.querySelectorAll("button")).find(element => element.textContent?.trim() === text)!; }
async function enter(input: HTMLInputElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); }); }

describe("private proposal authoring", () => {
  it.each([
    ["en", "loading", en, undefined], ["en", "partial", en, {}], ["en", "legacy mock", en, []],
    ["es", "loading", es, undefined], ["es", "partial", es, {}], ["es", "legacy mock", es, []],
  ] as const)("retains issuance indicators with %s %s readiness until server confirmation", async (locale, _shape, copy, readiness) => {
    state.locale = locale; state.readiness = readiness;
    state.row = { proposalId: "proposal", revision: 10, status: "draft", independent: true, archived: false,
      customerLabel: "Selected customer", values: workspaceContent(EMPTY_PROPOSAL_FORM, [], true),
      association: { clientRelationshipId: "customer" }, preview };
    await mount(state.row);
    const indicators = () => host.querySelector("#proposal-section-client summary .text-amber-800")!.textContent;
    expect(indicators()).toContain(copy.proposalActivation.customerMissing);
    expect(indicators()).toContain(copy.proposalActivation.locationMissing);
    expect(host.textContent).toContain(copy.proposalActivation.draftOptional);
    expect(state.calls).toEqual([]);
    state.readiness = { linkMissing: ["location"] };
    await mount(state.row);
    expect(indicators()).not.toContain(copy.proposalActivation.customerMissing);
    expect(indicators()).toContain(copy.proposalActivation.locationMissing);
    expect(state.calls).toEqual([]);
  });
  it("passes an acknowledged Save revision to delivery while the live canonical query is still older", async () => {
    state.row = { proposalId: "proposal", revision: 10, status: "draft", independent: true, archived: false,
      values: workspaceContent({ ...EMPTY_PROPOSAL_FORM, title: "Original offer" }, [], true), association: {}, preview };
    state.normalSave = true; await mount(state.row); expect(state.deliveryProps.knownRevision).toBe(10);
    await enter(host.querySelector("input")!, "Saved offer"); expect(state.deliveryProps.dirty).toBe(true);
    await act(async () => button(en.proposals.save).click());
    expect(state.row.revision).toBe(10); expect(state.deliveryProps).toMatchObject({ dirty: false, knownRevision: 11 });
    expect(state.calls.map(call => call.name)).toEqual(["proposalWorkspace:save"]);
  });
  it("previews the frozen issued snapshot rather than current independent form values", async () => {
    state.row = { proposalId: "proposal", revision: 10, status: "sent", independent: true, archived: false, issueNumber: 3, values: workspaceContent({ ...EMPTY_PROPOSAL_FORM, title: "Later draft title" }, [], false), association: {}, preview: { ...preview, presentation: undefined, clientName: "Issued customer", proposal: { ...preview.proposal, title: "Frozen offer" } } };
    await mount(state.row); await act(async () => button(en.proposalWorkspace.preview).click());
    const text = host.querySelector('[role="dialog"]')!.textContent; expect(text).toContain("Frozen offer"); expect(text).toContain("Issued customer"); expect(text).not.toContain("Later draft title"); expect(text).toContain("Proposal version 3"); expect(text).not.toContain(en.proposalDelivery.draft);
  });
  it.each([["en", en], ["es", es]] as const)("opens blank and previews privately with clean %s language", async (locale, copy) => {
    state.locale = locale; await mount();
    expect(state.calls).toEqual([]); expect(host.textContent).toContain(copy.proposalWorkspace.private);
    expect(host.textContent).toContain(copy.proposalWorkspace.optionalHelp);
    await act(async () => button(copy.proposalWorkspace.preview).click());
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(copy.proposalWorkspace.customerUnknown);
    expect(state.calls).toEqual([]);
    expect(host.textContent).not.toMatch(/\b(QA|fixture|mock|staging|debug|deployment|environment|Phase 03)\b/i);
    expect(host.innerHTML).toContain("safe-area-inset-bottom");
    expect(host.querySelector("fieldset")?.disabled).toBe(false);
  });
  it("recovers the original submission while retaining later entries and requires an explicit continuation", async () => {
    state.lost = true; await mount();
    const title = host.querySelector("input")!;
    await enter(title, "Original offer");
    await act(async () => button(en.proposals.save).click());
    expect(state.calls).toHaveLength(1); expect(state.calls[0].args.values.title).toBe("Original offer");
    await enter(title, "Retained edits");
    await act(async () => button(en.estimateDrafts.retry).click());
    expect(state.calls).toHaveLength(2); expect(state.calls[1].args).toEqual(state.calls[0].args);
    expect(title.value).toBe("Retained edits");
    expect(button(en.proposalWorkspace.keepEntries)).toBeTruthy();
    expect(host.querySelector("fieldset")?.disabled).toBe(true);
    await act(async () => button(en.proposalWorkspace.keepEntries).click());
    expect(title.value).toBe("Retained edits"); expect(state.calls).toHaveLength(2);
    expect(host.querySelector("fieldset")?.disabled).toBe(false);
  });
  it("does not rebase recovered entries against a newer canonical revision", () => {
    expect(canContinueRecovered({ status: "recovered", revision: 10 }, { revision: 11, archived: false, independent: true, status: "draft" })).toBe(false);
    expect(canContinueRecovered({ status: "recovered", revision: 10 }, { revision: 10, archived: true, independent: true, status: "draft" })).toBe(false);
  });
  it("cancels an occupied-request association without discarding unsaved proposal entries", async () => {
    state.row = { proposalId: "proposal", revision: 10, status: "draft", independent: true, archived: false,
      values: workspaceContent({ ...EMPTY_PROPOSAL_FORM, title: "Saved offer" }, [], true), association: {}, preview };
    state.occupied = true; await mount(state.row);
    const title = host.querySelector("input")!; await enter(title, "Unsaved scope and offer");
    await act(async () => button(en.proposalActivation.selectCustomer).click());
    await act(async () => button(en.proposalWorkspace.confirmAssociation).click());
    expect(host.querySelector("fieldset")?.disabled).toBe(true);
    await act(async () => button("Close").click());
    expect(title.value).toBe("Unsaved scope and offer");
    expect(host.querySelector("fieldset")?.disabled).toBe(false);
    expect(state.calls.map(call => call.name)).toEqual(["proposalWorkspace:associate"]);
  });
  it("reopens association in selection mode instead of repeating customer creation", async () => {
    state.row = { proposalId: "proposal", revision: 10, status: "draft", independent: true, archived: false,
      values: workspaceContent(EMPTY_PROPOSAL_FORM, [], true), association: {}, preview };
    await mount(state.row);
    await act(async () => button(en.proposalActivation.selectCustomer).click());
    const dialog = host.querySelector('[role="dialog"]')!;
    const mode = dialog.querySelector("select")!;
    await act(async () => { mode.value = "new"; mode.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(dialog.querySelector('input[type="email"]')).not.toBeNull();
    await act(async () => button("Close").click());
    await act(async () => button(en.proposalActivation.selectCustomer).click());
    expect(host.querySelector('[role="dialog"] input[type="email"]')).toBeNull();
    expect(state.calls).toEqual([]);
  });
  it("keeps blank prices absent and preserves intentional zero without period conversion", () => {
    expect(workspaceContent(EMPTY_PROPOSAL_FORM, [], false).oneTimePriceCents).toBeUndefined();
    expect(workspaceContent({ ...EMPTY_PROPOSAL_FORM, oneTimePrice: "0", monthlyPrice: "25" }, [], false)).toMatchObject({ oneTimePriceCents: 0, monthlyPriceCents: 2500 });
    expect(() => workspaceContent({ ...EMPTY_PROPOSAL_FORM, oneTimePrice: "1.005" }, [], false)).toThrow();
  });
});

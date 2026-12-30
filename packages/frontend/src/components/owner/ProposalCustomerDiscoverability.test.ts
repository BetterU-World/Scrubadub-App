// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { EMPTY_PROPOSAL_FORM } from "./proposalEditorModel";
import { focusProposalField } from "./proposalFieldNavigation";
const state = vi.hoisted(() => ({ locale: "en" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key.split(".").reduce((v: any, k) => v?.[k], state.locale === "es" ? es : en) ?? key }) }));
vi.mock("./ProposalCatalogAddOnPicker", () => ({ ProposalCatalogAddOnPicker: () => null }));
import { ProposalEditor } from "./ProposalEditor";
afterEach(() => { vi.unstubAllGlobals(); });
describe("customer discoverability", () => {
  it.each(["en", "es"])("shows collapsed blockers and opens/focuses exact controls without losing draft inputs in %s", async locale => {
    state.locale = locale; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const copy = locale === "es" ? es : en, host = document.createElement("div"); document.body.append(host);
    const root = createRoot(host), save = vi.fn(), change = vi.fn();
    try {
      const noop = vi.fn();
      await act(async () => root.render(createElement(ProposalEditor, {
        privateWorkspace: true, customerMissing: true, proposal: { addOnLineItems: [] },
        associationContent: createElement("button", { "data-proposal-field": "customer" }, "Select"),
        form: { ...EMPTY_PROPOSAL_FORM, title: "Unsaved title", preliminaryEmail: "entered@example.test" },
        dirty: true, saving: false, revision: false, onChange: change, onSave: save, onCancel: noop,
        onAddCatalog: async () => {}, onAddCustom: async () => {}, onUpdateLine: async () => {}, onRemoveLine: async () => {}, onFeedback: noop,
      })));
      const details = host.querySelector("details")!;
      expect(details.open).toBe(false);
      expect(details.querySelector("summary")?.textContent).toContain(copy.proposalActivation.customerMissing);
      expect(details.querySelector("summary")?.textContent).toContain(copy.proposalActivation.locationMissing);
      expect(details.textContent).toContain(copy.proposalActivation.draftOptional);
      expect(details.querySelector("button")).toBe(details.querySelector('[data-proposal-field="customer"]'));
      expect(focusProposalField("customer")).toBe(true); expect(details.open).toBe(true);
      expect(document.activeElement).toBe(details.querySelector("button"));
      details.open = false; expect(focusProposalField("location")).toBe(true);
      expect(document.activeElement).toBe(host.querySelector('[data-proposal-field="propertyAddress"]')); expect(details.open).toBe(true);
      details.open = false; expect(focusProposalField("email")).toBe(true);
      expect(document.activeElement).toBe(host.querySelector('[data-proposal-field="preliminaryEmail"]'));
      expect((document.activeElement as HTMLInputElement).value).toBe("entered@example.test");
      expect((host.querySelector('[data-proposal-field="title"]') as HTMLInputElement).value).toBe("Unsaved title");
      expect(save).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
      expect(focusProposalField("unsupported")).toBe(false);
    } finally { await act(async () => root.unmount()); host.remove(); }
  });
});

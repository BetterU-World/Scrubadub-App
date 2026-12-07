// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { checklistPayload, duplicateSection, makeChecklistDraft, moveTask, newTask, reorder } from "./checklistEditorModel";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: ({ open, title, onConfirm }: { open: boolean; title: string; onConfirm: () => void }) => open ? createElement("button", { onClick: onConfirm, "data-confirm": true }, title) : null }));
import { ChecklistEditor } from "./ChecklistEditor";

const content: ChecklistEdit = { name: "Office", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["office"] }, sections: [
  { key: "section-a", label: "Same name", tasks: [{ key: "task-a", label: "Surfaces", instructions: "Use safe supplies", completionRequired: true, photoRequired: false, notesAllowed: true }] },
  { key: "section-b", label: "Same name", tasks: [{ key: "task-b", label: "Glass", completionRequired: false, photoRequired: true, notesAllowed: false }] },
] };
let host: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (text: string) => Array.from(host.querySelectorAll("button")).find(item => item.textContent === text)!;

describe("checklist editor workflow", () => {
  it("keeps stable server keys across renames, ordering and moves, while copies/new tasks use null", () => {
    const draft = makeChecklistDraft(content); draft.name = "Updated"; draft.sections[0].label = "Kitchen";
    const key = draft.sections[0].tasks[0].clientId;
    const moved = moveTask(draft, draft.sections[0].clientId, key, draft.sections[1].clientId);
    moved.sections = reorder(moved.sections, 1, -1);
    expect(checklistPayload(moved).sections[0].tasks[1].key).toBe("task-a");
    expect(checklistPayload(moved).sections[0].key).toBe("section-b");
    expect(duplicateSection(draft.sections[0]).tasks[0].key).toBeNull();
    expect(newTask()).toMatchObject({ key: null, completionRequired: true, photoRequired: false, notesAllowed: true });
    expect(JSON.stringify(checklistPayload(draft))).not.toContain("clientId");
    expect(content.sections[0].label).toBe("Same name");
  });

  it("preserves a draft after stale-save and validation failures and guards unsaved cancellation", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("Checklist revision changed; refresh before publishing")).mockRejectedValueOnce(new Error("Checklist labels must contain 1–200 characters")).mockResolvedValue(undefined);
    const cancel = vi.fn();
    await act(async () => root.render(createElement(ChecklistEditor, { initial: content, onSave: save, onCancel: cancel })));
    const name = host.querySelector("input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "My edited checklist"); name.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(button("checklists.save").disabled).toBe(false);
    await act(async () => button("checklists.save").click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("checklists.conflict");
    expect(name.value).toBe("My edited checklist");
    await act(async () => button("checklists.save").click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("checklists.validation");
    await act(async () => button("common.cancel").click());
    expect(cancel).not.toHaveBeenCalled();
    expect(host.querySelector("[data-confirm]")?.textContent).toBe("checklists.discardTitle");
    await act(async () => button("checklists.save").click());
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ name: "My edited checklist" }));
    expect(save.mock.calls[2][0].sections[0].tasks[0].key).toBe("task-a");
    await act(async () => (host.querySelector("[data-confirm]") as HTMLButtonElement).click());
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("reveals independent task policies and protects against duplicate save requests", async () => {
    let finish!: () => void;
    const save = vi.fn((_content: ChecklistEdit) => new Promise<void>(resolve => { finish = resolve; }));
    await act(async () => root.render(createElement(ChecklistEditor, { initial: content, onSave: save, onCancel: vi.fn() })));
    const details = Array.from(host.querySelectorAll("details")).find(item => item.querySelector("summary")?.textContent === "checklists.taskSettings")!;
    await act(async () => { (details.querySelector('input[type="checkbox"]') as HTMLInputElement).click(); });
    await act(async () => { button("checklists.save").click(); button("checklists.save").click(); });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].sections[0].tasks[0]).toMatchObject({ completionRequired: false, photoRequired: false });
    expect(host.textContent).toContain("checklists.optionalPhotoHelp");
    await act(async () => finish());
  });

  it("provides complete English and Spanish UI without translating authored content", () => {
    function keys(object: Record<string, unknown>, prefix = ""): string[] { return Object.entries(object).flatMap(([key, value]) => typeof value === "object" ? keys(value as Record<string, unknown>, `${prefix}${key}.`) : [`${prefix}${key}`]); }
    expect(keys(es.checklists).sort()).toEqual(keys(en.checklists).sort());
    expect(es.checklists.conflict).not.toBe(en.checklists.conflict);
    expect(es.checklists.photosRemaining).toContain("{{count}}");
    expect(makeChecklistDraft(content).sections[0].tasks[0].label).toBe("Surfaces");
  });
});

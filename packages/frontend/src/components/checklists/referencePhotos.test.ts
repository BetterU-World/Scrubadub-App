// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getFunctionName } from "convex/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { ChecklistEditor } from "./ChecklistEditor";
import { ExistingEditor } from "../../pages/owner/ChecklistLibraryPage";
import { ReferencePhotos } from "./ReferencePhotos";
import { ChecklistPreview } from "./ChecklistPreview";
import { checklistPayload, duplicateSection, makeChecklistDraft } from "./checklistEditorModel";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en";
const translate = (key: string, args: any = {}) => {
  let value = key.split(".").reduce((obj: any, part) => obj?.[part], locale === "en" ? en : es) ?? key;
  for (const [name, replacement] of Object.entries(args)) value = String(value).split("{{" + name + "}}").join(String(replacement));
  return String(value);
};
const mocks = vi.hoisted(() => ({ begin: vi.fn(), finish: vi.fn(), query: vi.fn(), fetch: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ sessionToken: "verified" }) }));
vi.mock("convex/react", () => ({ useMutation: (reference: any) => getFunctionName(reference) === "referencePhotos:begin" ? mocks.begin : mocks.finish, useQuery: (...args: any[]) => mocks.query(...args) }));
const a = "asset-a" as Id<"referencePhotoAssets">, b = "asset-b" as Id<"referencePhotoAssets">;
const content: ChecklistEdit = { name: "Office", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["office"] }, sections: [{ key: "section", label: "Work", tasks: [{ key: "task", label: "Authored task", instructions: "Authored instruction", completionRequired: true, photoRequired: true, notesAllowed: true }] }] };
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; locale = "en"; vi.clearAllMocks();
  mocks.begin.mockResolvedValue({ assetId: a, intentId: "intent", uploadUrl: "/upload", contentType: "image/png; scrub-attachment=nonce" });
  mocks.finish.mockResolvedValue(a); mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ storageId: "bytes" }) });
  mocks.query.mockImplementation((_reference: any, args: any) => args.assetIds.map((assetId: string) => ({ assetId, url: "/" + assetId + ".png" })));
  vi.stubGlobal("fetch", mocks.fetch); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const button = (key: string) => Array.from(document.querySelectorAll("button")).find(item => item.textContent?.trim() === translate(key, { count: 2 }))!;
const click = async (key: string) => act(async () => button(key).click());
const show = async (props: any = {}) => act(async () => root.render(h(ChecklistEditor, { initial: content, onSave: vi.fn(), onCancel: vi.fn(), ...props })));
async function openControls() {
  await act(async () => { const details = Array.from(host.querySelectorAll("details")).find(item => item.querySelector("summary")?.textContent?.includes(translate("referencePhotos.optional")))!; details.open = true; details.dispatchEvent(new Event("toggle")); });
}
async function select(file = new File(["synthetic"], "reference.png", { type: "image/png" })) {
  await act(async () => { const input = host.querySelector('input[type="file"]')!; Object.defineProperty(input, "files", { configurable: true, value: [file] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
}
function withRefs(ids = [a, b]) { const value = structuredClone(content); value.sections[0].tasks[0].referencePhotoIds = ids; return value; }

describe("optional reference controls", () => {
  it.each(["en", "es"] as const)("uploads, previews, reorders, removes and saves in %s", async language => {
    locale = language; const save = vi.fn(async (_content: ChecklistEdit) => {}); await show({ onSave: save, initial: withRefs([b]), allowUnchangedSave: true });
    expect(mocks.query).not.toHaveBeenCalled(); await openControls(); await select();
    expect(mocks.fetch.mock.calls[0][1].headers["Content-Type"]).toContain("scrub-attachment=nonce");
    expect(mocks.finish).toHaveBeenCalledWith({ sessionToken: "verified", assetId: a, intentId: "intent", storageId: "bytes" });
    expect(host.querySelectorAll("img")).toHaveLength(2);
    await click("referencePhotos.moveLater"); await click("referencePhotos.remove"); await click("checklists.save");
    expect(save.mock.calls[0][0].sections[0].tasks[0].referencePhotoIds).toEqual([b]);
    expect(content.sections[0].tasks[0].referencePhotoIds).toBeUndefined();
  });
  it("blocks publication during upload, supports cancellation, ignores late responses and retries", async () => {
    let resolve: (value: any) => void = () => {}; mocks.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const save = vi.fn(); await show({ onSave: save, allowUnchangedSave: true }); await openControls(); await select();
    expect(button("checklists.save").disabled).toBe(true); expect(host.querySelector("progress")).not.toBeNull();
    await click("referencePhotos.cancelUpload"); expect(button("checklists.save").disabled).toBe(false);
    await act(async () => resolve({ ok: true, json: async () => ({ storageId: "late" }) }));
    expect(mocks.finish).not.toHaveBeenCalled(); await select(); await click("checklists.save");
    expect(save.mock.calls[0][0].sections[0].tasks[0].referencePhotoIds).toEqual([a]);
  });
  it("rejects invalid input, reports failed upload and permits retry without publishing", async () => {
    await show(); await openControls(); await select(new File(["svg"], "bad.svg", { type: "image/svg+xml" }));
    expect(mocks.begin).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')?.textContent).toBe(translate("referencePhotos.invalid"));
    mocks.fetch.mockRejectedValueOnce(Error("network")); await select();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(translate("referencePhotos.uploadFailed"));
    expect(mocks.finish).not.toHaveBeenCalled(); await select(); expect(mocks.finish).toHaveBeenCalledTimes(1);
  });
  it("preserves staged associations on stale conflict, inspection and cancelled reload/discard", async () => {
    const save = vi.fn(async (_content: ChecklistEdit, _expected: Id<"checklistRevisions">) => { throw Error("Checklist revision changed"); }), done = vi.fn();
    const render = async (initial: ChecklistEdit, revisionId: string) => act(async () => root.render(h(ExistingEditor, { initial, revisionId: revisionId as Id<"checklistRevisions">, save, done })));
    await render(content, "old"); await openControls(); await select();
    expect(mocks.query.mock.calls.at(-1)?.[1].context).toEqual({ kind: "configuration", revisionId: "old" });
    await render({ ...withRefs([b]), name: "Other manager" }, "new"); await click("checklists.save");
    expect(save.mock.calls[0][0].sections[0].tasks[0].referencePhotoIds).toEqual([a]);
    expect(save.mock.calls[0][1]).toBe("old"); await click("checklists.inspectLatest");
    expect(host.querySelector('[aria-label="' + translate("checklists.latestReadOnly") + '"]')?.textContent).toContain("Other manager");
    await act(async () => { const latest = host.querySelector('[aria-label="' + translate("checklists.latestReadOnly") + '"]')!; (latest.querySelector("button[aria-expanded]") as HTMLButtonElement).click(); });
    expect(mocks.query.mock.calls.some(call => call[1].context.revisionId === "new" && call[1].assetIds[0] === b)).toBe(true);
    expect(mocks.query.mock.calls.some(call => call[1].context.revisionId === "old" && call[1].assetIds[0] === a)).toBe(true);
    await click("checklists.reloadLatest"); await act(async () => { const dialog = document.querySelector('[role="dialog"]')!; Array.from(dialog.querySelectorAll("button")).find(item => item.textContent === translate("common.cancel"))!.click(); });
    await click("checklists.save"); expect(save.mock.calls[1][0].sections[0].tasks[0].referencePhotoIds).toEqual([a]);
    await click("common.cancel"); expect(done).not.toHaveBeenCalled();
    await act(async () => { const dialog = document.querySelector('[role="dialog"]')!; Array.from(dialog.querySelectorAll("button")).find(item => item.textContent === translate("checklists.discard"))!.click(); });
    expect(done).toHaveBeenCalledOnce();
  });
  it("duplicates task instructions and references without mutating the source", () => {
    const draft = makeChecklistDraft(withRefs()); const copy = duplicateSection(draft.sections[0]);
    expect(copy.tasks[0].referencePhotoIds).toEqual([a,b]); expect(copy.tasks[0].key).toBeNull();
    copy.tasks[0].referencePhotoIds = [b]; expect(checklistPayload(draft).sections[0].tasks[0].referencePhotoIds).toEqual([a,b]);
  });
});

describe("contextual read-only gallery", () => {
  it("does no work for legacy/no-reference tasks and resolves only after optional expansion", async () => {
    await act(async () => root.render(h(ReferencePhotos, { taskLabel: "Legacy" }))); expect(host.textContent).toBe(""); expect(mocks.query).not.toHaveBeenCalled();
    const context = { kind: "form" as const, formId: "form" as Id<"forms"> };
    await act(async () => root.render(h(ReferencePhotos, { taskLabel: "Task", assetIds: [a,b], context })));
    expect(mocks.query).not.toHaveBeenCalled(); await click("referencePhotos.title");
    expect(mocks.query.mock.calls.at(-1)?.[1]).toEqual({ sessionToken: "verified", context, assetIds: [a,b] });
    const opener = host.querySelector('button[aria-label]') as HTMLButtonElement;
    await act(async () => { opener.focus(); opener.click(); }); expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await click("referencePhotos.next"); expect(document.querySelector('[role="dialog"] img')?.getAttribute("src")).toBe("/asset-b.png");
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull(); await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });
  it("handles null URLs and image failures without adding checklist requirements", async () => {
    mocks.query.mockReturnValue([{ assetId: a, url: null }, { assetId: b, url: "/missing.png" }]);
    await act(async () => root.render(h(ReferencePhotos, { taskLabel: "Task", assetIds: [a,b], expanded: true })));
    await act(async () => host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(2); expect(host.querySelector("input")).toBeNull();
  });
  it("passes saved job context distinctly from configuration previews", async () => {
    const context = { kind: "job" as const, jobId: "saved-job" as Id<"jobs"> };
    await act(async () => root.render(h(ChecklistPreview, { sections: withRefs().sections as any, referenceContext: context })));
    await click("referencePhotos.title"); expect(mocks.query.mock.calls.at(-1)?.[1].context).toEqual(context);
  });
});

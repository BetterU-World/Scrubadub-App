// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { getFunctionName } from "convex/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { SavedEstimateEditor } from "./SavedEstimatesPage";
import { QuickEstimateForm } from "./QuickEstimatePage";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
const state = vi.hoisted(() => ({ locale: "en", save: vi.fn(), archive: vi.fn(), restore: vi.fn(), associate: vi.fn() }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => createElement("a", { href, ...props }, children), useLocation: () => ["/estimates/saved/estimate", vi.fn()], useRoute: () => [true, { estimateId: "estimate" }] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({}) }));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({ useWorkspaceRestriction: () => ({ restricted: false }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string) => key.split(".").reduce<any>((v, p) => v?.[p], state.locale === "es" ? es : en) ?? key }) }));
vi.mock("convex/react", () => ({ useQuery: () => [], usePaginatedQuery: () => ({ results: [{ id: "request", name: "Sam", archived: false }], status: "Exhausted" }),
  useMutation: (ref: any) => ({ savePrivate: state.save, archivePrivate: state.archive, restorePrivate: state.restore, associatePrivate: state.associate }[getFunctionName(ref).split(":")[1] as "savePrivate"]) }));
let root: Root; let host: HTMLDivElement;
const auth = { userId: "owner" as any, sessionToken: "synthetic" };
const initial = () => ({ id: "estimate" as any, displayName: undefined, draftRevision: 1, updatedAt: 1, archived: false, override: undefined, profileRevisionId: undefined, clientRequestId: undefined, input: { strategy: "flat" as const, cadence: "one_time" as const, baseCents: 20000 }, prospect: { name: "Sam", email: "sam@example.test" } });
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); state.locale = "en"; for (const f of [state.save, state.archive, state.restore, state.associate]) f.mockReset(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const button = (name: string) => Array.from(host.querySelectorAll("button")).find(b => b.textContent === name)!;
async function change(label: string, value: string) { const field = Array.from(host.querySelectorAll("label")).find(l => l.textContent?.startsWith(label))!.querySelector("input,select") as HTMLInputElement; await act(async () => { field.value = value; Simulate.change(field); }); }
const render = (row = initial()) => act(async () => root.render(createElement(SavedEstimateEditor, { auth, row })));

describe("private estimate draft interaction", () => {
  it.each(["en", "es"])("saves an unfinished Quick Estimate without intake or a calculated price (%s)", async locale => {
    state.locale = locale; const copy = locale === "es" ? es : en;
    const create = vi.fn().mockResolvedValue({ id: "estimate", draftRevision: 1, status: "saved" }); const navigate = vi.fn();
    await act(async () => root.render(createElement(QuickEstimateForm, { auth, profiles: [], save: vi.fn(), onSaved: vi.fn(), savePrivate: create, onPrivateSaved: navigate })));
    expect(button(copy.estimateDrafts.save).disabled).toBe(false);
    await act(async () => button(copy.estimateDrafts.save).click());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ input: { strategy: "flat", cadence: "one_time" }, operationKey: expect.any(String) }));
    expect(navigate).toHaveBeenCalledWith("estimate"); expect(host.querySelector('input[type="email"]')).toBeNull();
  });
  it.each(["en", "es"])("retains revised local price/contact and operation identity after committed-response loss (%s)", async locale => {
    state.locale = locale; const copy = locale === "es" ? es : en;
    state.save.mockRejectedValueOnce(new Error("response discarded after commit")).mockResolvedValueOnce({ id: "estimate", draftRevision: 2, status: "recovered" });
    await render(); await act(async () => button(copy.estimateDrafts.save).click());
    expect(document.activeElement?.getAttribute("role")).toBe("alert");
    await change(copy.smartEstimates.fields.flatBase, "250"); await change(copy.estimateDrafts.name, "Revised Sam");
    await act(async () => button(copy.estimateDrafts.save).click());
    expect(state.save.mock.calls[0][0].operationKey).toBe(state.save.mock.calls[1][0].operationKey);
    expect(state.save.mock.calls[1][0].expectedDraftRevision).toBe(1);
    expect(host.querySelector("output")?.textContent).toContain("250");
    expect((Array.from(host.querySelectorAll("input")).find(i => i.value === "Revised Sam"))).toBeDefined();
    expect(host.textContent).toContain(copy.estimateDrafts.recovered);
    expect(button(copy.estimateDrafts.save)).toBeUndefined();
    expect(host.querySelector('a[target="_blank"]')?.getAttribute("rel")).toBe("noopener noreferrer");
  });
  it("keeps unsaved inputs across reactive updates and requires explicit adoption after a conflict", async () => {
    await render(); await change(en.smartEstimates.fields.flatBase, "250");
    await render({ ...initial(), draftRevision: 2, input: { ...initial().input, baseCents: 30000 } });
    expect(host.querySelector("output")?.textContent).toContain("250"); expect(host.textContent).toContain(en.estimateDrafts.newer);
    state.save.mockResolvedValue({ id: "estimate", draftRevision: 2, status: "conflict" });
    await act(async () => button(en.estimateDrafts.save).click()); expect(host.querySelector("output")?.textContent).toContain("250");
    await act(async () => button(en.estimateDrafts.useSaved).click()); expect(host.querySelector("output")?.textContent).toContain("300");
  });
  it.each(["en", "es"])("explicitly keeps recovered edits and saves them with a fresh operation (%s)", async locale => {
    state.locale = locale; const copy = locale === "es" ? es : en;
    state.save.mockRejectedValueOnce(new Error("response discarded after commit"))
      .mockResolvedValueOnce({ id: "estimate", draftRevision: 2, status: "recovered" })
      .mockResolvedValueOnce({ id: "estimate", draftRevision: 3, status: "saved" });
    await render(); await act(async () => button(copy.estimateDrafts.save).click());
    await render({ ...initial(), draftRevision: 2 });
    await change(copy.smartEstimates.fields.flatBase, "250"); await change(copy.estimateDrafts.name, "Revised Sam");
    await act(async () => button(copy.estimateDrafts.retry).click());
    const original = state.save.mock.calls[0][0].operationKey;
    expect(state.save.mock.calls[1][0].operationKey).toBe(original);
    await act(async () => button(copy.estimateDrafts.continueEditing).click());
    expect(state.save).toHaveBeenCalledTimes(2); // Continuing is not an automatic Save.
    expect(host.querySelector("output")?.textContent).toContain("250");
    expect(host.textContent).toContain(copy.estimateDrafts.unsaved);
    await act(async () => button(copy.estimateDrafts.save).click());
    expect(state.save.mock.calls[2][0]).toMatchObject({ expectedDraftRevision: 2, input: { baseCents: 25000 }, prospect: { name: "Revised Sam" } });
    expect(state.save.mock.calls[2][0].operationKey).not.toBe(original);
  });
  it("does not continue over a newer unseen revision or a changed lifecycle", async () => {
    state.save.mockResolvedValue({ id: "estimate", draftRevision: 2, status: "recovered" });
    await render(); await act(async () => button(en.estimateDrafts.save).click());
    await render({ ...initial(), draftRevision: 3 });
    expect(button(en.estimateDrafts.continueEditing).disabled).toBe(true);
    await render({ ...initial(), draftRevision: 3, archived: true });
    expect(button(en.estimateDrafts.continueEditing)).toBeUndefined();
    await render({ ...initial(), draftRevision: 3, clientRequestId: "request" as any });
    expect(button(en.estimateDrafts.continueEditing)).toBeUndefined();
    expect(state.save).toHaveBeenCalledTimes(1);
  });
  it("does not mark identical recovered values unsaved merely because server field order differs", async () => {
    state.save.mockResolvedValue({ id: "estimate", draftRevision: 2, status: "recovered" });
    await render(); await act(async () => button(en.estimateDrafts.save).click());
    await render({ ...initial(), draftRevision: 2, input: { baseCents: 20000, cadence: "one_time", strategy: "flat" }, prospect: { email: "sam@example.test", name: "Sam" } });
    await act(async () => button(en.estimateDrafts.continueEditing).click());
    expect(host.textContent).not.toContain(en.estimateDrafts.unsaved);
    expect(state.save).toHaveBeenCalledTimes(1);
  });
  it("links only after an explicit action and keeps occupied-request work intact", async () => {
    state.associate.mockResolvedValue({ id: "estimate", draftRevision: 1, status: "occupied", occupiedEstimateId: "other" });
    await render(); expect(state.associate).not.toHaveBeenCalled();
    await act(async () => button(en.estimateDrafts.connect).click());
    await change(en.estimateDrafts.request, "request");
    await act(async () => button(en.estimateDrafts.confirmConnect).click());
    expect(state.associate.mock.calls[0][0].target).toEqual({ kind: "existing", requestId: "request" });
    expect(host.textContent).toContain(en.estimateDrafts.occupied);
    expect(host.querySelector('a[target="_blank"]')?.getAttribute("href")).toBe("/estimates/saved/other");
    expect(host.querySelector("output")?.textContent).toContain("200");
  });
  it("supports archive/restore and prevents association of unsaved changes", async () => {
    state.archive.mockResolvedValue({ id: "estimate", draftRevision: 2, status: "saved" }); state.restore.mockResolvedValue({ id: "estimate", draftRevision: 3, status: "saved" });
    await render(); await change(en.smartEstimates.fields.flatBase, "0"); expect(button(en.estimateDrafts.connect).disabled).toBe(true);
    await change(en.smartEstimates.fields.flatBase, "200"); await act(async () => button(en.estimateDrafts.archive).click());
    await render({ ...initial(), draftRevision: 2, archived: true }); expect(button(en.estimateDrafts.save)).toBeUndefined();
    await act(async () => button(en.estimateDrafts.restore).click()); expect(state.restore).toHaveBeenCalledWith(expect.objectContaining({ expectedDraftRevision: 2 }));
  });
  it("recovers an archive after a reactive update replaces its normal action", async () => {
    state.archive.mockRejectedValueOnce(new Error("response lost")).mockResolvedValueOnce({ id: "estimate", draftRevision: 2, status: "recovered" });
    await render(); await act(async () => button(en.estimateDrafts.archive).click());
    await render({ ...initial(), archived: true, draftRevision: 2 });
    await act(async () => button(en.estimateDrafts.retry).click());
    expect(state.archive.mock.calls[0][0].operationKey).toBe(state.archive.mock.calls[1][0].operationKey);
    expect(host.textContent).toContain(en.estimateDrafts.recovered);
  });
  it("retries the original link after reactive binding while keeping revised local pricing", async () => {
    state.associate.mockRejectedValueOnce(new Error("response lost after commit")).mockResolvedValueOnce({ id: "estimate", draftRevision: 2, clientRequestId: "request", status: "recovered" });
    await render(); await act(async () => button(en.estimateDrafts.connect).click());
    await act(async () => button(en.estimateDrafts.confirmConnect).click());
    await change(en.smartEstimates.fields.flatBase, "250");
    await render({ ...initial(), draftRevision: 2, clientRequestId: "request" as any });
    await act(async () => button(en.estimateDrafts.retry).click());
    expect(state.associate.mock.calls[0][0].operationKey).toBe(state.associate.mock.calls[1][0].operationKey);
    expect(state.associate.mock.calls[1][0].expectedDraftRevision).toBe(1);
    expect(host.querySelector("output")?.textContent).toContain("250");
    expect(host.textContent).toContain(en.estimateDrafts.recovered);
  });
});

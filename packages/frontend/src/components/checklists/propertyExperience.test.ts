// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getFunctionName } from "convex/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en";
let user: any; let effective: any; let saved: any; let preview: any;
const mutations = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
const sections = [{ key: "section", label: "Authored section", tasks: [{ key: "task", label: "Authored task", instructions: "Authored instructions", completionRequired: true, photoRequired: false, notesAllowed: true }] }];
const translate = (key: string, args: any = {}) => {
  let value: any = key.split(".").reduce((object: any, part) => object?.[part], locale === "es" ? es : en) ?? key;
  for (const [name, replacement] of Object.entries(args)) value = String(value).split(`{{${name}}}`).join(String(replacement));
  return value;
};
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate, i18n: { language: locale } }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user, sessionToken: "verified" }) }));
vi.mock("wouter", () => ({ Link: ({ href, children }: any) => h("a", { href }, children) }));
vi.mock("@/components/shared/ErrorBoundary", () => ({ ErrorBoundary: ({ children }: any) => children }));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: ({ open, title, description, onConfirm, onOpenChange, confirmLabel, loading }: any) => open ? h("div", { role: "dialog" }, title, description,
  h("button", { onClick: () => onOpenChange(false) }, "dismiss"), h("button", { disabled: loading, onClick: onConfirm }, confirmLabel)) : null }));
vi.mock("convex/react", () => ({
  usePaginatedQuery: () => ({ results: [{ _id: "property", name: "Configuration-only property", active: true }], status: "Exhausted", loadMore: vi.fn() }),
  useQuery: (reference: any) => {
    switch (getFunctionName(reference)) {
      case "propertyStandards:services": return ["standard", "deep_clean"];
      case "propertyStandards:effective": return effective;
      case "jobRequirements:get": return saved;
      case "jobRequirements:previewRefresh": return preview;
      default: throw Error(getFunctionName(reference));
    }
  },
  useMutation: (reference: any) => mutations.get(getFunctionName(reference)),
}));
import { PropertyStandardsPanel } from "./PropertyStandardsPanel";
import { JobRequirementsPanel } from "./JobRequirementsPanel";
import { PropertyStandardsPage } from "@/pages/owner/PropertyStandardsPage";
let root: Root, host: HTMLDivElement;
const propertyProps = { propertyId: "property" as any, propertyName: "Test property", active: true };
const jobProps = { jobId: "job" as any, status: "scheduled", hasForm: false };
const click = async (label: string, container: ParentNode = host) => { const button = Array.from(container.querySelectorAll("button")).find(item => item.textContent === label)!; expect(button).toBeTruthy(); await act(async () => button.click()); };
const render = async (kind = "property") => { await act(async () => root.render(kind === "property" ? h(PropertyStandardsPanel, propertyProps) : h(JobRequirementsPanel, jobProps))); };
const editName = async (name: string) => { const input = host.querySelector("input")!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name); input.dispatchEvent(new Event("input", { bubbles: true })); }); };
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; locale = "en";
  user = { _id: "owner", role: "owner" }; mutations.clear();
  effective = { source: "company", version: "v1", definitionId: "company-definition", revisionId: "r1", overrideDefinitionId: null, inheritedSource: "company", inheritedName: "Company original", requiresPropertyConditionCheck: true,
    content: { name: "Company original", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["office"] }, sections: structuredClone(sections) } };
  saved = { snapshotId: "snapshot-old", source: "system", capturedAt: 100000, requiresPropertyConditionCheck: true, sections: structuredClone(sections) };
  preview = { reason: null, differs: true, applicable: { source: "company", name: "Current company standard", sections: structuredClone(sections), version: "applicable-v1", requiresPropertyConditionCheck: true } };
  mutations.set("propertyStandards:save", vi.fn(async args => { effective = { ...effective, content: args.content, source: "property", overrideDefinitionId: "property-definition", version: "v2" }; }));
  mutations.set("propertyStandards:reset", vi.fn(async () => { effective = { ...effective, source: "company", overrideDefinitionId: null, version: "v3" }; }));
  mutations.set("jobRequirements:refresh", vi.fn(async () => { saved = { ...saved, snapshotId: "snapshot-new", source: "company" }; preview = { ...preview, differs: false }; }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
describe("property checklist experience", () => {
  it("lets a configuration-only manager select a property without client/directory permissions", async () => {
    user = { _id: "manager", role: "manager", canManageBusinessConfiguration: true };
    await act(async () => root.render(h(PropertyStandardsPage)));
    await click("Configuration-only property"); await click(translate("checklists.customize"));
    expect(host.textContent).toContain("Configuration-only property");
    expect(Array.from(host.querySelectorAll("button")).find(button => button.textContent === translate("checklists.back"))?.disabled).toBe(true);
    await click(translate("common.cancel"));
  });
  it("allows deliberately activating an unchanged independent copy without persisting on open", async () => {
    await render(); await click(translate("checklists.customize"));
    expect(mutations.get("propertyStandards:save")).not.toHaveBeenCalled();
    await click(translate("checklists.save")); expect(mutations.get("propertyStandards:save")).toHaveBeenCalledOnce();
  });
  it.each(["system", "company", "property"])("previews actual %s content without activating customization", async source => {
    effective.source = source; await render(); expect(host.textContent).toContain(translate(`propertyStandards.source.${source}`));
    await click(translate("checklists.preview")); expect(host.textContent).toContain("Authored instructions"); expect(mutations.get("propertyStandards:save")).not.toHaveBeenCalled();
  });
  it("opens read-only, protects a draft on cancel, saves deliberately and reopens the independent copy", async () => {
    await render(); await click(translate("checklists.customize"));
    expect(mutations.get("propertyStandards:save")).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain(translate("checklists.applicability"));
    await editName("Property independent"); await click(translate("common.cancel"));
    expect(host.querySelector('[role="dialog"]')).toBeTruthy(); await click("dismiss"); expect((host.querySelector("input") as HTMLInputElement).value).toBe("Property independent");
    await click(translate("checklists.save"));
    expect(mutations.get("propertyStandards:save")).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: "v1", content: expect.objectContaining({ name: "Property independent" }) }));
    expect(host.textContent).toContain(translate("propertyStandards.saved"));
    await click(translate("checklists.edit")); expect((host.querySelector("input") as HTMLInputElement).value).toBe("Property independent");
  });
  it("discards a changed draft only after confirmation and does not persist it", async () => {
    await render(); await click(translate("checklists.customize")); await editName("Unsaved"); await click(translate("common.cancel")); await click(translate("checklists.discard"));
    expect(mutations.get("propertyStandards:save")).not.toHaveBeenCalled(); expect(host.textContent).toContain("Company original");
  });
  it("preserves the original parent and draft while inspecting and deliberately reloading a conflict", async () => {
    mutations.get("propertyStandards:save")!.mockRejectedValueOnce(Error("Checklist revision changed"));
    await render(); await click(translate("checklists.customize")); await editName("My draft");
    effective = { ...effective, version: "latest", content: { ...effective.content, name: "Another manager saved" } }; await render();
    await click(translate("checklists.save")); expect(mutations.get("propertyStandards:save")).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: "v1" }));
    expect((host.querySelector("input") as HTMLInputElement).value).toBe("My draft");
    await click(translate("checklists.inspectLatest")); expect(host.textContent).toContain("Another manager saved");
    await click(translate("checklists.reloadLatest")); await click("dismiss"); expect((host.querySelector("input") as HTMLInputElement).value).toBe("My draft");
    await click(translate("checklists.reloadLatest")); await click(translate("checklists.reloadLatest"), host.querySelector('[role="dialog"]')!);
    expect((host.querySelector("input") as HTMLInputElement).value).toBe("Another manager saved");
  });
  it("explains fallback and resets deliberately using the reviewed version", async () => {
    effective.invalidOverride = true; effective.overrideDefinitionId = "archived-copy";
    await render(); expect(host.textContent).toContain(translate("propertyStandards.fallback"));
    await click(translate("propertyStandards.reset")); expect(host.textContent).toContain(translate("propertyStandards.resetHistory"));
    await click(translate("propertyStandards.reset"), host.querySelector('[role="dialog"]')!);
    expect(mutations.get("propertyStandards:reset")).toHaveBeenCalledWith(expect.objectContaining({ expectedDefinitionId: "archived-copy", expectedVersion: "v1" }));
  });
  it.each(["cleaner", "manager"])("hides configuration from an unauthorized %s", async role => { user = { role }; await render(); expect(host.textContent).toBe(""); });
  it.each(["en", "es"] as const)("localizes controls in %s while retaining authored content", async language => { locale = language; user = { _id: "manager", role: "manager", canManageBusinessConfiguration: true }; await render(); expect(host.textContent).toContain(translate("propertyStandards.title")); await click(translate("checklists.preview")); expect(host.textContent).toContain("Authored task"); });
});
describe("scheduled job requirements", () => {
  it("shows the saved checklist and deliberately updates against reviewed versions", async () => {
    await render("job"); await click(translate("jobRequirements.viewSaved")); expect(host.textContent).toContain("Authored task");
    await click(translate("jobRequirements.reviewUpdate")); await click(translate("jobRequirements.update"));
    expect(mutations.get("jobRequirements:refresh")).not.toHaveBeenCalled();
    await click(translate("jobRequirements.update"), host.querySelector('[role="dialog"]')!);
    expect(mutations.get("jobRequirements:refresh")).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedSnapshotId: "snapshot-old", expectedApplicableVersion: "applicable-v1", requestId: expect.any(String) }));
    expect(host.textContent).toContain(translate("jobRequirements.updated"));
  });
  it("handles eligibility changing after confirmation was opened", async () => {
    mutations.get("jobRequirements:refresh")!.mockRejectedValueOnce(Error("form created")); await render("job");
    await click(translate("jobRequirements.reviewUpdate")); await click(translate("jobRequirements.update"));
    preview = { reason: "evidence", applicable: null, differs: false }; await render("job");
    await click(translate("jobRequirements.update"), host.querySelector('[role="dialog"]')!);
    expect(host.textContent).toContain(translate("jobRequirements.changed"));
    expect(saved.snapshotId).toBe("snapshot-old"); expect(host.textContent).not.toContain(translate("jobRequirements.reviewUpdate"));
  });
  it.each(["shared", "activity", "evidence", "permission", "subscription"])("does not offer refresh when %s", async reason => {
    preview = { reason, applicable: null, differs: false }; await render("job"); expect(host.textContent).toContain(translate(`jobRequirements.unavailable.${reason}`)); expect(host.textContent).not.toContain(translate("jobRequirements.reviewUpdate"));
  });
  it("describes legacy behavior without fabricating saved requirements", async () => { saved = null; await render("job"); expect(host.textContent).toContain(translate("jobRequirements.legacy")); expect(host.textContent).not.toContain(translate("jobRequirements.viewSaved")); });
});

// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { getFunctionName } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ResourceEntry } from "../../../../../convex/lib/micrositeResourcesModel";
import { MicrositeResourceFields, type PickerResource } from "./MicrositeResourceFields";
import { PDF_REASONS } from "@/lib/micrositePdfDiagnostics";
import { PDF_POLICY_V2, PDF_POLICY_V3 } from "@/lib/micrositePdfContract";
import en from "@/i18n/en/common.json";
import es from "@/i18n/es/common.json";

const { approve, request } = vi.hoisted(() => ({ approve: vi.fn(), request: vi.fn() }));
vi.mock("convex/react", () => ({ useMutation: (ref: Parameters<typeof getFunctionName>[0]) => getFunctionName(ref) === "micrositeResources:approve" ? approve : request, useAction: () => vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: "en" } }) }));
afterEach(() => vi.unstubAllGlobals());

it.each([PDF_POLICY_V2,PDF_POLICY_V3] as const)("offers explicit %s reinspection without uploading, approving or changing entries", async policy => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const resourceId = "existing-pdf" as Id<"companyResources">, onChange = vi.fn();
  const row: PickerResource = { id:resourceId,title:"Existing",filename:"guide.pdf",bytes:200,mime:"application/pdf",eligible:true,designated:true,canRetry:true,state:"rejected",canReinspect:true,reinspectionPolicy:policy };
  const props = {sessionToken:"owner",entries:[{id:"guide",resourceId,title:"Guide",description:"",enabled:false}],published:[],rows:[row],onChange};
  request.mockClear(); approve.mockClear();
  try {
    await act(async()=>root.render(createElement(MicrositeResourceFields,props)));
    const button=[...host.querySelectorAll('button')].find(b=>b.textContent==='miniSiteResources.reinspect')!;
    await act(async()=>button.click());
    expect(request).toHaveBeenCalledWith({sessionToken:"owner",resourceId,designate:true,policy});
    expect(approve).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
    await act(async()=>root.render(createElement(MicrositeResourceFields,{...props,rows:[{...row,canReinspect:false}]})));
    expect(host.textContent).not.toContain('miniSiteResources.reinspectHelp');
  } finally { await act(async()=>root.unmount());host.remove(); }
});

it("sends the V2 identity only after acknowledgment and uses policy-specific safe link guidance", async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const resourceId='v2-pdf' as Id<'companyResources'>;
  const row:PickerResource={id:resourceId,title:'Guide',filename:'guide.pdf',bytes:200,mime:'application/pdf',eligible:true,designated:true,canRetry:true,state:'passed',inspectionPolicy:PDF_POLICY_V2,version:'v2-version'};
  const props={sessionToken:'owner',entries:[{id:'guide',resourceId,title:'Guide',description:'',enabled:true}],published:[],rows:[row],onChange:vi.fn()};
  approve.mockClear();approve.mockResolvedValue('v2-approved');
  try{
    await act(async()=>root.render(createElement(MicrositeResourceFields,props)));
    const button=[...host.querySelectorAll('button')].find(b=>b.textContent==='miniSiteResources.approve')!;
    expect(button.disabled).toBe(true);
    await act(async()=>[...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].at(-1)!.click());
    await act(async()=>button.click());
    expect(approve).toHaveBeenCalledWith({sessionToken:'owner',resourceId,expectedVersion:'v2-version',acknowledged:true,policy:PDF_POLICY_V2});
    await act(async()=>root.render(createElement(MicrositeResourceFields,{...props,rows:[{...row,state:'rejected',reason:'UNSAFE_REFERENCE'}]})));
    expect(host.textContent).toContain('miniSiteResources.v2UnsafeReference');
    for(const locale of [en,es]){expect(locale.miniSiteResources.reinspect.length).toBeGreaterThan(20);expect(locale.miniSiteResources.v2UnsafeReference.length).toBeGreaterThan(100);}
  }finally{await act(async()=>root.unmount());host.remove();}
});

it.each([...PDF_REASONS, undefined])("shows actionable owner guidance for %s without changing approval controls", async reason => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const resourceId = "pdf" as Id<"companyResources">;
  try {
    await act(async () => root.render(createElement(MicrositeResourceFields, {
      sessionToken: "owner", entries: [{ id: "guide", resourceId, title: "Guide", description: "", enabled: true }], published: [], onChange: vi.fn(),
      rows: [{ id: resourceId, title: "Guide", filename: "guide.pdf", bytes: 200, mime: "application/pdf", eligible: true, designated: true,
        canRetry: true, state: "rejected", reason }],
    })));
    expect(host.textContent).toContain("miniSiteResources.reasons." + (reason ?? "LEGACY_REJECTION"));
    expect(host.textContent).not.toContain("miniSiteResources.approve");
    if (reason) for (const locale of [en, es]) expect(locale.miniSiteResources.reasons[reason].length).toBeGreaterThan(30);
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it.each(["passed", "unchecked", "checking", "rejected", "unavailable"] as const)("selects a %s PDF without losing a current public approval or granting a new one", async state => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let selected: ResourceEntry[] = [];
  const row: PickerResource = { id: "resource" as Id<"companyResources">, title: "Welcome", filename: "welcome.pdf", bytes: 200,
    mime: "application/pdf", eligible: true, canRetry: true, designated: true, state, version: "current", approval: "approved-current-version" };
  function Harness() {
    const [entries, setEntries] = useState<ResourceEntry[]>([]);
    selected = entries;
    return createElement(MicrositeResourceFields, { sessionToken: "owner", rows: [row], entries, published: [], onChange: setEntries });
  }
  const click = async (text: string) => act(async () => [...host.querySelectorAll("button")].find(el => el.textContent === text)!.click());
  try {
    await act(async () => root.render(createElement(Harness)));
    await click("miniSiteResources.choose");
    await click("miniSiteResources.select");
    expect(selected).toHaveLength(1);
    expect(selected[0].approval).toBe(state === "passed" ? row.approval : undefined);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("keeps a new PDF private through checking, requires acknowledgment, and saves only the returned approval", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  approve.mockReset().mockResolvedValue("explicit-owner-approval");
  request.mockReset().mockResolvedValue(null);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const resourceId = "new-pdf" as Id<"companyResources">;
  let selected: ResourceEntry[] = [];
  let row: PickerResource = { id: resourceId, title: "Welcome", filename: "welcome.pdf", bytes: 200,
    mime: "application/pdf", eligible: true, canRetry: true, designated: false, state: "unchecked" };
  function Harness() {
    const [entries, setEntries] = useState<ResourceEntry[]>([{ id: "guide", resourceId, enabled: true, title: "Public guide", description: "" }]);
    selected = entries;
    return createElement(MicrositeResourceFields, { sessionToken: "owner", rows: [row], entries, published: [], onChange: setEntries });
  }
  const button = (key: string) => [...host.querySelectorAll("button")].find(el => el.textContent === "miniSiteResources." + key)!;
  try {
    await act(async () => root.render(createElement(Harness)));
    expect(host.querySelectorAll("ol li")).toHaveLength(4);
    await act(async () => button("check").click());
    expect(request).toHaveBeenCalledWith({ sessionToken: "owner", resourceId, designate: true });
    expect(selected[0].approval).toBeUndefined();
    row = { ...row, designated: true, state: "passed", version: "checked-version" };
    await act(async () => root.render(createElement(Harness)));
    expect(button("approve").disabled).toBe(true);
    const acknowledgment = [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(-1)!;
    await act(async () => acknowledgment.click());
    await act(async () => button("approve").click());
    expect(approve).toHaveBeenCalledWith({ sessionToken: "owner", resourceId, expectedVersion: "checked-version", acknowledged: true });
    expect(selected[0].approval).toBe("explicit-owner-approval");
    row = { ...row, state: "unchecked", version: undefined, approval: undefined };
    await act(async () => root.render(createElement(Harness)));
    expect(host.textContent).toContain("miniSiteResources.reapproval");
    expect(host.textContent).not.toContain("miniSiteResources.published");
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

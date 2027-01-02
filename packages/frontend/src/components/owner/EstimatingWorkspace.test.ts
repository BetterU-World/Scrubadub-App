// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { WorkspaceEditor, workFingerprint } from "./EstimatingWorkspace";
import type { WorkView } from "../../../../../convex/lib/estimatingWorkspaceModel";
import { laborMinutesFromVisit } from "../../../../../convex/lib/smartEstimatePricing";
const state = vi.hoisted(() => ({
  locale: "en",
  canonical: undefined as WorkView | undefined,
  save: vi.fn(),
  approve: vi.fn(),
  apply: vi.fn(),
  transfer: vi.fn(),
  workspace: undefined as any,
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { _id: "owner", role: "owner", companyId: "company" },
    sessionToken: "test",
  }),
}));
vi.mock("@/components/shared/RestrictedWorkspace", () => ({
  useWorkspaceRestriction: () => ({ restricted: false }),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: any) =>
    createElement("a", { href, ...props }, children),
  useLocation: () => ["/estimates/quick", vi.fn()],
}));
vi.mock("convex/react", () => ({
  useAction: () => vi.fn(async () => null),
  usePaginatedQuery: () => ({
    results: [],
    status: "Exhausted",
    loadMore: vi.fn(),
  }),
  useMutation: (ref: any) => {
    const name = getFunctionName(ref);
    return name.endsWith(":saveWork")
      ? state.save
      : name.endsWith(":previewApprove")
        ? state.approve
        : name.endsWith(":previewTransfer")
          ? state.transfer
        : name.endsWith(":previewApply")
          ? state.apply
          : vi.fn();
  },
  useQuery: (ref: any, args: any) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    if (name.endsWith(":getWork")) return state.canonical;
    if (name.endsWith(":workspace")) return state.workspace;
    return [];
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: state.locale },
    t: (key: string) =>
      key
        .split(".")
        .reduce<any>(
          (obj, part) => obj?.[part],
          state.locale === "es" ? es : en,
        ) ?? key,
  }),
}));
let root: Root, container: HTMLDivElement;
const auth = { userId: "owner" as any, sessionToken: "test" };
const blank: WorkView = { archived: false, facts: {} };
const saved: WorkView = {
  ...blank,
  estimateId: "estimate" as any,
  estimateRevision: 1,
  estimate: {
    input: { strategy: "flat", cadence: "one_time", baseCents: 20000 },
    context: { quoteBasis: "one_time" },
  },
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.locale = "en";
  state.save.mockReset();
  state.approve.mockReset();
  state.apply.mockReset();
  state.transfer.mockReset();
  state.canonical = undefined;
  state.workspace = undefined;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
const button = (text: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  )!;
async function change(labelText: string, value: string, kind = "input") {
  const label = [...container.querySelectorAll("label")].find((l) =>
    l.textContent?.startsWith(labelText),
  );
  expect(label, labelText).toBeTruthy();
  const input = label!.querySelector(kind) as HTMLInputElement;
  await act(async () => {
    input.value = value;
    Simulate.change(input);
  });
}
async function mount(row = blank, props = {}) {
  await act(async () =>
    root.render(
      createElement(WorkspaceEditor, { auth, row, onSaved: vi.fn(), ...props }),
    ),
  );
}
describe("calculator-first connected workspace", () => {
  it("shows optional facts with flat pricing, retains quantities and rates across all four methods", async () => {
    await mount();
    await change(en.smartEstimates.fields.bedrooms, "3");
    await change(en.smartEstimates.fields.bathHalves, "2.5");
    await change(en.smartEstimates.fields.areaHundredths, "1000");
    await change(en.smartEstimates.fields.flatBase, "200");
    await act(async () => button(en.workspace.methods.square_feet).click());
    await change(en.smartEstimates.fields.areaRateHundredthCents, ".12");
    expect(container.textContent).toContain("120.00");
    await act(async () => button(en.workspace.methods.rooms).click());
    await change(en.smartEstimates.fields.bedroomRateCents, "10");
    await change(en.smartEstimates.fields.bathroomRateCents, "20");
    expect(container.textContent).toContain("280.00");
    await act(async () => button(en.workspace.methods.flat).click());
    expect(container.textContent).toContain("200.00");
    await act(async () => button(en.workspace.methods.square_feet).click());
    expect(container.textContent).toContain("120.00");
    await act(async () => button(en.workspace.save).click());
    expect(state.save).toHaveBeenCalledWith(
      expect.objectContaining({
        estimate: expect.objectContaining({
          input: expect.objectContaining({
            baseCents: 20000,
            bedrooms: 3,
            bathHalves: 5,
            areaHundredths: 100000,
            areaRateHundredthCents: 1200,
          }),
        }),
      }),
    );
  });
  it("uses cleaner × visit minutes explicitly, never multiplies canonical labor again", async () => {
    await mount();
    await act(async () => button(en.workspace.methods.hourly).click());
    await change(en.workspace.cleaners, "2");
    await change(en.workspace.visitMinutes, "180");
    await change(en.smartEstimates.fields.hourlyRateCents, "30");
    await act(async () => button(en.workspace.useLaborPlan).click());
    expect(container.textContent).toContain("180.00");
    await act(async () => button(en.workspace.useLaborPlan).click());
    expect(container.textContent).toContain("180.00");
    expect(laborMinutesFromVisit(2, 180)).toBe(360);
    expect(() => laborMinutesFromVisit(1.5, 60)).toThrow();
  });
  it("saves a blank private estimate, and opening observations creates no walkthrough", async () => {
    await mount();
    const details = [...container.querySelectorAll("details")].find((d) =>
      d.textContent?.includes(en.workspace.observationHelp),
    )!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(state.save).not.toHaveBeenCalled();
    await act(async () => button(en.workspace.save).click());
    expect(state.save).toHaveBeenCalledWith(
      expect.objectContaining({
        estimate: expect.objectContaining({
          input: { strategy: "flat", cadence: "one_time" },
        }),
        observations: undefined,
      }),
    );
  });
  it("walkthrough-first persists observations and private contact without inventing an estimate", async () => {
    await mount(blank, { startWalkthrough: true });
    await change(
      en.walkthroughs.fields.scopeNotes,
      "Inspect the kitchen",
      "textarea",
    );
    await change(en.workspace.prospect.name, "Prospect only");
    await act(async () => button(en.workspace.save).click());
    expect(state.save).toHaveBeenCalledWith(
      expect.objectContaining({
        estimate: undefined,
        observations: expect.objectContaining({
          scopeNotes: "Inspect the kitchen",
          contactName: "Prospect only",
        }),
      }),
    );
  });
  it.each(["en", "es"])(
    "retains revised local values after recovered commit, then uses a fresh Save (%s)",
    async (locale) => {
      state.locale = locale;
      const labels = locale === "es" ? es : en;
      state.canonical = saved;
      state.save
        .mockRejectedValueOnce(
          Error("Successful response discarded at test transport"),
        )
        .mockResolvedValueOnce({
          estimateId: saved.estimateId,
          estimateRevision: 1,
          status: "recovered",
        })
        .mockResolvedValueOnce({
          estimateId: saved.estimateId,
          estimateRevision: 2,
          status: "saved",
        });
      await mount();
      await change(labels.smartEstimates.fields.flatBase, "200");
      await act(async () => button(labels.workspace.save).click());
      const originalKey = state.save.mock.calls[0][0].operationKey;
      await change(labels.smartEstimates.fields.flatBase, "250");
      await change(labels.workspace.prospect.name, "Revised contact");
      await act(async () => button(labels.estimateDrafts.retry).click());
      expect(state.save.mock.calls[1][0].operationKey).toBe(originalKey);
      expect(button(labels.workspace.save).disabled).toBe(true);
      expect(container.textContent).toContain(labels.estimateDrafts.recovered);
      await act(async () =>
        button(labels.estimateDrafts.continueEditing).click(),
      );
      expect(state.save).toHaveBeenCalledTimes(2);
      expect(container.querySelector('input[value="250"]')).toBeTruthy();
      await act(async () => button(labels.workspace.save).click());
      expect(state.save.mock.calls[2][0]).toMatchObject({
        estimateId: saved.estimateId,
        expectedEstimateRevision: 1,
        estimate: {
          input: { baseCents: 25000 },
          prospect: { name: "Revised contact" },
        },
      });
      expect(state.save.mock.calls[2][0].operationKey).not.toBe(originalKey);
      expect(state.save.mock.calls[2][0]).not.toHaveProperty("facts");
    },
  );
  it("does not allow continuation over a newer unseen canonical revision", async () => {
    state.canonical = { ...saved, estimateRevision: 3 };
    state.save.mockResolvedValue({
      estimateId: saved.estimateId,
      estimateRevision: 1,
      status: "recovered",
    });
    await mount();
    await act(async () => button(en.workspace.save).click());
    expect(button(en.estimateDrafts.continueEditing)).toBeUndefined();
  });
  it("refuses continuation when a recovered response itself reflects a later canonical edit", async () => {
    state.canonical = { ...saved, estimateRevision: 3 };
    state.save.mockResolvedValue({
      estimateId: saved.estimateId,
      estimateRevision: 3,
      status: "recovered",
    });
    await mount();
    await act(async () => button(en.workspace.save).click());
    expect(button(en.estimateDrafts.continueEditing)).toBeUndefined();
  });
  it("preserves manual pricing when frequency changes and keeps separate quote basis", async () => {
    await mount();
    await change(en.smartEstimates.fields.flatBase, "200");
    await change(en.proposals.serviceFrequency, "weekly", "select");
    expect(container.textContent).toContain("200.00");
    await change(en.workspace.quoteBasis, "per_service", "select");
    await act(async () => button(en.workspace.save).click());
    expect(state.save.mock.calls[0][0].estimate).toMatchObject({
      context: { frequency: "weekly", quoteBasis: "per_service" },
      input: { cadence: "one_time", baseCents: 20000 },
    });
  });
  it("canonical approval waits for Save; application waits for a proposal and honors proposal dirty state", async () => {
    const row = { ...saved, requestId: "request" as any };
    state.workspace = {
      draft: { id: saved.estimateId, draftRevision: 1 },
      approval: { id: "approval", stale: false },
      proposal: { id: "proposal", updatedAt: 5, editable: true },
      walkthroughArchived: false,
    };
    state.apply.mockResolvedValue(6);
    state.transfer.mockResolvedValue({digest:"reviewed", proposalRevision:5, estimateRevision:1, beforeBase:{},afterBase:{oneTimePriceCents:20000}, changes:[], conflicts:0, finalLines:[]});
    const onApplied = vi.fn();
    await mount(row, { onApplied });
    expect(button(en.smartEstimates.apply).disabled).toBe(false);
    await act(async () => button(en.smartEstimates.apply).click());
    expect(state.apply).not.toHaveBeenCalled();
    state.workspace = {...state.workspace,proposal:{...state.workspace.proposal,updatedAt:9}};
    await mount(row,{onApplied});
    await act(async () => [...document.querySelectorAll("button")].find(b=>b.textContent===en.estimateExtras.confirmApply)!.click());
    expect(state.apply).toHaveBeenCalledWith({
      ...auth,
      estimateId: row.estimateId,
      revisionId: "approval",
      proposalId: "proposal",
      expectedProposalRevision: 5,
      expectedPreview: "reviewed", resolutions: [],
    });
    expect(onApplied).toHaveBeenCalledWith(6);
    await change(en.smartEstimates.fields.flatBase, "250");
    expect(button(en.smartEstimates.approve).disabled).toBe(true);
    expect(button(en.smartEstimates.apply).disabled).toBe(true);
  });
  it("compares semantically identical field order consistently", () =>
    expect(workFingerprint({ a: 1, b: { x: 2, y: undefined } })).toBe(
      workFingerprint({ b: { x: 2 }, a: 1 }),
    ));
  it.each(["en", "es"])("adds custom quantities, shows provisional pricing, reorders and saves the same identities (%s)", async locale => {
    state.locale=locale;const copy=locale==="es"?es:en;
    await mount(saved);
    await change(copy.estimateExtras.name,"Windows");await change(copy.estimateExtras.price,"15");
    await act(async()=>button(copy.estimateExtras.addCustom).click());
    const method=container.querySelector("li[id^='estimate-extra-'] select") as HTMLSelectElement;
    await act(async()=>{method.value="per_unit";Simulate.change(method);});await change(copy.estimateExtras.quantity,"3");
    expect(container.textContent).toContain("245");
    await act(async()=>{method.value="starting_at";Simulate.change(method);});expect(container.textContent).toContain(copy.estimateExtras.provisional);
    await change(copy.estimateExtras.finalPrice,"50");
    await change(copy.estimateExtras.name,"Oven");await change(copy.estimateExtras.price,"20");
    await act(async()=>button(copy.estimateExtras.addCustom).click());
    const ids=[...container.querySelectorAll("li[id^='estimate-extra-']")].map(l=>l.id.replace("estimate-extra-",""));
    await act(async()=>button(copy.estimateExtras.down).click());
    await act(async()=>button(copy.workspace.save).click());
    const selections=state.save.mock.calls[0][0].estimate.addOnSelections;
    expect(selections.map((s:any)=>s.line.lineItemId)).toEqual([...ids].reverse());
    expect(selections[1].line).toMatchObject({pricingMethod:"starting_at",finalizedPriceCents:5000});
    expect(container.textContent).not.toMatch(/Phase 02|fixture|majestic-turtle|QA|debug/);
  });

});

describe("customer-reported fact review", () => {
 it.each(["en", "es"])("requires explicit selected application and preserves existing inputs in %s", async locale => {
  state.locale=locale;const copy=locale==="es"?es:en;
  const intake:any={version:1,configurationVersion:1,category:"residential",answers:[{questionId:"bedrooms",value:2}],questions:[{id:"bedrooms",label:{en:"Original bedroom question",es:"Pregunta original de habitaciones"},options:[]}],propertyFacts:{source:"customer_reported",approximate:true,bedrooms:2,areaHundredths:120000},contact:{city:"Harbor City",postalCode:"12345",method:"email"},preferences:{dateFlexibility:"flexible",frequency:"every_four_weeks"},interests:[]};
  const row:WorkView={...saved,requestId:"request" as any,reportedRequestId:"request" as any,reportedIntake:intake,facts:{bedrooms:{value:4,source:"property"}},estimate:{...saved.estimate!,input:{...saved.estimate!.input,bedrooms:3,areaHundredths:150000}}};
  await mount(row);expect(state.save).not.toHaveBeenCalled();expect(container.textContent).toContain(locale==="es"?"Pregunta original":"Original bedroom");expect(container.textContent).toContain(copy.guided.frequency.every_four_weeks);
  const label=[...container.querySelectorAll("label")].find(l=>l.textContent?.includes(copy.guided.facts.bedrooms)&&l.querySelector("input[type=checkbox]"))!;const checkbox=label.querySelector("input")!;await act(async()=>{checkbox.checked=true;Simulate.change(checkbox)});
  await act(async()=>button(copy.guided.applyEstimate).click());expect(state.save).not.toHaveBeenCalled();
  state.save.mockResolvedValue({status:"saved",requestId:"request",estimateId:"estimate",estimateRevision:2});await act(async()=>button(copy.workspace.save).click());
  const submitted=state.save.mock.calls[0][0];expect(submitted.estimate.input).toMatchObject({bedrooms:2,areaHundredths:150000,baseCents:20000});expect(submitted.estimate.customerFactUse).toEqual({requestId:"request",fields:["bedrooms"]});expect(submitted.observations).toBeUndefined();
 });
});

it("keeps customer-reported provenance when using the shared property-fact control",async()=>{
 const intake:any={version:1,configurationVersion:1,category:"residential",answers:[],questions:[],propertyFacts:{source:"customer_reported",approximate:true,bedrooms:2},contact:{city:"Harbor City",postalCode:"12345",method:"email"},preferences:{dateFlexibility:"unsure",frequency:"unknown"},interests:[]};
 await mount({...saved,requestId:"request" as any,reportedRequestId:"request" as any,reportedIntake:intake,facts:{bedrooms:{value:4,source:"property",alternative:{value:2,source:"customer_reported"}}}});
 await act(async()=>button(en.guided.useReportedValue).click());state.save.mockResolvedValue({status:"saved",estimateId:"estimate",estimateRevision:2});await act(async()=>button(en.workspace.save).click());expect(state.save.mock.calls[0][0].estimate.customerFactUse).toEqual({requestId:"request",fields:["bedrooms"]});
});

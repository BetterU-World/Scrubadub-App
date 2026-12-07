import referenceA from "./reference-a.png";
import referenceB from "./reference-b.png";
// Browser-only synthetic data. Backend authorization and transactions are tested
// independently in convex/lib/__tests__/checklistExecution.test.ts.
import { useState, useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import { CHECKLIST_STARTERS } from "../../../convex/lib/checklistStarters";
import { validateChecklistEdit } from "../../../convex/lib/checklistDefinitionValidation";
import { systemRequirementSections } from "../../../convex/lib/executionRequirements";
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const notify = () => { version++; listeners.forEach(listener => listener()); };
const content = {
  name: "Harbor team standard", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["residential", "office"] },
  sections: [{ key: null, label: "Kitchen", tasks: [
    { key: null, label: "Wipe kitchen countertops", instructions: "Use the approved non-abrasive cleaner. Check the corners and backsplash.", completionRequired: true, photoRequired: false, notesAllowed: true },
    { key: null, label: "Photograph the finished kitchen", completionRequired: true, photoRequired: true, notesAllowed: true },
    { key: null, label: "Extra polish when time allows", completionRequired: false, photoRequired: false, notesAllowed: false },
  ] }, { key: null, label: "Kitchen", tasks: [{ key: null, label: "Check the pantry door", completionRequired: true, photoRequired: false, notesAllowed: true }] }],
};
const referenceQA = new URLSearchParams(location.search).has("references");
if (referenceQA) (content.sections[0].tasks[0] as any).referencePhotoIds = ["reference-a", "reference-b"];
const addonQA = new URLSearchParams(location.search).has("addons");
const catalogRows: any[] = [{ _id: "oven", name: "Oven cleaning", pricingMethod: "flat", priceCents: 2500, isActive: true, isPublic: true, displayOrder: 0 }, { _id: "windows", name: "Interior windows", pricingMethod: "per_unit", priceCents: 300, unitLabel: "window", isActive: true, isPublic: true, displayOrder: 1 }];
const bindings = new Map<string, any>();
const definitions: any[] = [];
const revisions = new Map<string, any>();
const defaults: any[] = [];
function insert(value: any, starter?: any) {
  const normalized = validateChecklistEdit(value);
  const id = crypto.randomUUID(), revisionId = crypto.randomUUID();
  const definition = { _id: id, ...normalized, sections: undefined, state: "active", currentRevisionId: revisionId, starter };
  definitions.push(definition); revisions.set(revisionId, { ...normalized, _id: revisionId, definitionId: id, number: 1 });
  return { definitionId: id, revisionId };
}
insert(content);
for (let index = 0; index < 22; index++) insert({ ...content, name: `Team standard ${index + 1}` });
const job = { _id: "job", companyId: "company", status: "in_progress", type: "standard", propertyId: "property", canCurrentUserExecute: true, canCurrentUserSubmit: true, inventoryChecklist: [], scheduledDate: "2030-01-01", durationMinutes: 60 };
const systemSnapshot = new URLSearchParams(location.search).get("checklist") === "system";
const frozenAddons: any[] = addonQA ? [ { key: "addon:oven:section", label: "Interior", addOn: { lineKey: "oven-line", name: "Oven cleaning" }, tasks: [{ key: "addon:oven:task", label: "Clean oven racks", instructions: "Remove and clean removable racks.", completionRequired: true, photoRequired: true, notesAllowed: true, referencePhotoIds: ["reference-a"] }] }, { key: "addon:windows:section", label: "Interior", addOn: { lineKey: "window-line", name: "Interior windows", quantity: 10, unitLabel: "window" }, tasks: [{ key: "addon:windows:task", label: "Clean interior glass", completionRequired: true, photoRequired: false, notesAllowed: false }] } ] : [];
for (const section of frozenAddons) revisions.set("fixture-" + section.key, { sections: [section] });
const sections = systemSnapshot ? systemRequirementSections("standard", "office") : revisions.get(definitions[0].currentRevisionId).sections;
const items: any[] = [...sections, ...frozenAddons].flatMap((section: any) => section.tasks.map((task: any) => ({
  _id: crypto.randomUUID(), formId: "form", section: section.label, sectionKey: section.key, itemName: task.label, taskKey: task.key,
  ...task, ...(section.addOn ? { addOn: section.addOn } : {}), completed: false, isRedFlag: false,
})));
let propertyCopy: any = null;
let propertyVersion = 1;
const companyOriginal = structuredClone(revisions.get(definitions[0].currentRevisionId));
const effectiveProperty = () => ({ source: propertyCopy ? "property" : "company", definitionId: propertyCopy ? "property-copy" : companyOriginal.definitionId, revisionId: propertyCopy ? `property-revision-${propertyVersion}` : companyOriginal._id, content: propertyCopy ?? { ...companyOriginal, applicability: { jobTypes: ["standard"], propertyTypes: ["office"] } },
  version: `property-${propertyVersion}`, overrideDefinitionId: propertyCopy ? "property-copy" : null, inheritedSource: "company", inheritedName: companyOriginal.name, invalidOverride: false, requiresPropertyConditionCheck: true });
let savedRequirements: any = { snapshotId: "saved-initial", source: "company", capturedAt: Date.now() - 86400000, requiresPropertyConditionCheck: true,
  sections: [{ key: "saved-section", label: "Saved checklist", tasks: [{ key: "saved-task", label: "Saved job requirement", completionRequired: true, photoRequired: false, notesAllowed: true }] }] };
if (referenceQA) savedRequirements.sections[0].tasks[0].referencePhotoIds = ["reference-a"];
if (addonQA) savedRequirements.sections = [...structuredClone(sections), ...structuredClone(frozenAddons)];
(window as any).qaSavedAddons = () => structuredClone(savedRequirements.sections);
(window as any).qaChangeAddon = () => { frozenAddons[0].tasks[0].label = "New catalog task only"; notify(); };
let refreshStale = false;
(window as any).qaPropertyState = () => ({ propertyCopy, propertyVersion, companyOriginal, savedRequirements });
(window as any).qaMakeRefreshStale = () => { refreshStale = true; notify(); };
export function useQuery(reference: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  if (args === "skip") return undefined;
  switch (getFunctionName(reference)) {
    case "referencePhotos:urls": { if(args.context.kind === "configuration") { const included = revisions.get(args.context.revisionId)?.sections.flatMap((section: any) => section.tasks.flatMap((task: any) => task.referencePhotoIds ?? [])) ?? []; if(args.assetIds.some((id: string) => id !== "reference-upload" && !included.includes(id))) throw Error("Fixture reference missing revision membership"); } (window as any).qaReferenceReads = [...((window as any).qaReferenceReads ?? []), args]; return args.assetIds.map((assetId: string) => ({ assetId, url: assetId === "reference-b" ? referenceB : referenceA })); }
    case "queries/companyAddOns:list": return catalogRows;
    case "queries/companyAddOns:listPresets": return [];
    case "addOnChecklists:get": { const binding = bindings.get(args.addOnId); return { definition: binding ? definitions.find(row => row._id === binding.definitionId) : null, revision: binding ? revisions.get(binding.revisionId) : null, editable: true }; }
    case "propertyStandards:services": return ["standard", "deep_clean"];
    case "propertyStandards:effective": return effectiveProperty();
    case "jobRequirements:get": return savedRequirements;
    case "jobRequirements:previewRefresh": return { reason: refreshStale ? "evidence" : null, differs: true, applicable: refreshStale ? null : { ...effectiveProperty().content, ...(addonQA ? { sections: [...effectiveProperty().content.sections, ...frozenAddons], referenceRevisions: [...effectiveProperty().content.sections.map((section: any) => ({ sectionKey: section.key, revisionId: effectiveProperty().revisionId })), ...frozenAddons.map(section => ({ sectionKey: section.key, revisionId: "fixture-" + section.key }))] } : {}), revisionId: effectiveProperty().revisionId, source: effectiveProperty().source, version: `applicable-${propertyVersion}`, requiresPropertyConditionCheck: true } };
    case "queries/checklistDefinitions:listStarters": return CHECKLIST_STARTERS;
    case "queries/checklistDefinitions:starterCopies": return definitions.filter(item => item.starter).map(definition => ({ starterKey: definition.starter.key, definition }));
    case "queries/checklistDefinitions:listDefaults": return defaults.map(item => ({ ...item, name: definitions.find(row => row._id === item.definitionId)?.name, status: "valid" }));
    case "queries/checklistDefinitions:get": { const definition = definitions.find(item => item._id === args.definitionId); return { definition, revision: revisions.get(definition.currentRevisionId) }; }
    case "queries/jobs:get": return job;
    case "queries/forms:getByJob": return { _id: "form", status: "in_progress", ...(systemSnapshot ? { executionSnapshotId: "system-snapshot" } : {}) };
    case "queries/forms:getItems": return items;
    case "queries/forms:fastModeEligibility": return true;
    case "workerCompensation:submissionCandidates": return [{ userId: "worker", displayName: "Alex — assigned worker" }];
    default: return undefined;
  }
}
export function usePaginatedQuery(reference: any, args: any, options: any) {
  useSyncExternalStore(subscribe, () => version);
  const [count, setCount] = useState(options.initialNumItems);
  if (args === "skip") return { results: [], status: "Exhausted", loadMore: () => {} };
  const candidateQuery = getFunctionName(reference) === "queries/checklistDefinitions:defaultCandidates";
  const rows = definitions.filter(item => candidateQuery
    ? item.state === "active" && item.purpose === "execution" && item.applicability.jobTypes.includes(args.jobType) && item.applicability.propertyTypes.includes(args.propertyType) && item.name.toLowerCase().includes(args.search.toLowerCase())
    : item.state === args.state).reverse();
  return { results: rows.slice(0, count), status: rows.length > count ? "CanLoadMore" : "Exhausted", loadMore: (size: number) => { (window as any).qaLoadMore = true; setCount(count + size); } };
}
const mutations = new Map<string, (args: any) => Promise<any>>();
export function useMutation(reference: any) {
  const name = getFunctionName(reference);
  if (!mutations.has(name)) mutations.set(name, async args => {
    let result: any = null;
    if (name === "addOnChecklists:save") { const old = bindings.get(args.addOnId); if ((old?.definitionId ?? null) !== args.expectedDefinitionId || (old?.revisionId ?? null) !== args.expectedRevisionId) throw Error("Checklist revision changed"); const normalized = validateChecklistEdit(args.content, old ? revisions.get(old.revisionId) : undefined); const resultId = old?.definitionId ?? crypto.randomUUID(), revisionId = crypto.randomUUID(); revisions.set(revisionId, { ...normalized, _id: revisionId }); if (!old) definitions.push({ _id: resultId, state: "active", purpose: "add_on" }); bindings.set(args.addOnId, { definitionId: resultId, revisionId }); Object.assign(catalogRows.find(row => row._id === args.addOnId), { checklistDefinitionId: resultId }); (window as any).qaMiniSaved = args; result = { definitionId: resultId, revisionId }; }
    else if (name === "addOnChecklists:bind") { bindings.delete(args.addOnId); delete catalogRows.find(row => row._id === args.addOnId).checklistDefinitionId; (window as any).qaMiniRemoved = args; }
    else if (name === "referencePhotos:begin") { result = { assetId: "reference-upload", intentId: "reference-intent", uploadUrl: location.origin + "/fixture-upload", contentType: "image/png; scrub-attachment=fixture" }; (window as any).qaReferenceBegin = args; }
    else if (name === "referencePhotos:finish") { result = args.assetId; (window as any).qaReferenceFinish = args; }
    else if (name === "propertyStandards:save") {
      if (args.expectedVersion !== `property-${propertyVersion}`) throw Error("Checklist revision changed");
      const normalized = validateChecklistEdit(args.content, effectiveProperty().content);
      propertyCopy = propertyCopy ? normalized : validateChecklistEdit({ ...normalized, sections: normalized.sections.map(section => ({ ...section, key: null, tasks: section.tasks.map(task => ({ ...task, key: null })) })) });
      propertyVersion++; revisions.set(`property-revision-${propertyVersion}`, structuredClone(propertyCopy)); (window as any).qaPropertySaved = args;
    } else if (name === "propertyStandards:reset") {
      if (args.expectedVersion !== `property-${propertyVersion}`) throw Error("Checklist revision changed");
      propertyCopy = null; propertyVersion++; (window as any).qaPropertyReset = args;
    } else if (name === "jobRequirements:refresh") {
      if (refreshStale || args.expectedSnapshotId !== savedRequirements.snapshotId || args.expectedApplicableVersion !== `applicable-${propertyVersion}`) throw Error("Job requirements changed");
      savedRequirements = { ...savedRequirements, snapshotId: crypto.randomUUID(), source: effectiveProperty().source, sections: structuredClone(effectiveProperty().content.sections), capturedAt: Date.now() };
      (window as any).qaRequirementsRefreshed = args;
    } else if (name.endsWith(":activateStarter")) {
      const starter = CHECKLIST_STARTERS.find(item => item.key === args.starterKey)!;
      const old = definitions.find(item => item.starter?.key === starter.key);
      result = old ? { definitionId: old._id, revisionId: old.currentRevisionId } : insert(starter.content, { key: starter.key, version: starter.version });
    } else if (name.endsWith(":create")) { result = insert(args.content); (window as any).qaCreated = args; }
    else if (name.endsWith(":publishRevision")) {
      const row = definitions.find(item => item._id === args.definitionId);
      if ((window as any).qaConflict) {
        (window as any).qaConflict = false;
        const revisionId = crypto.randomUUID();
        const latest = { ...revisions.get(row.currentRevisionId), _id: revisionId, name: "Latest from another manager" };
        revisions.set(revisionId, latest); Object.assign(row, { currentRevisionId: revisionId, name: latest.name });
        notify(); throw Error("Checklist revision changed");
      }
      if (args.expectedRevisionId !== row.currentRevisionId) throw Error("Checklist revision changed");
      const revision = validateChecklistEdit(args.content, revisions.get(row.currentRevisionId));
      const revisionId = crypto.randomUUID(); revisions.set(revisionId, { ...revision, _id: revisionId, definitionId: row._id });
      Object.assign(row, { name: revision.name, applicability: revision.applicability, currentRevisionId: revisionId });
      (window as any).qaSaved = args; result = { definitionId: row._id, revisionId };
    } else if (name.endsWith(":setDefault")) {
      const index = defaults.findIndex(item => item.jobType === args.jobType && item.propertyType === args.propertyType);
      if (index >= 0) defaults.splice(index, 1);
      if (args.definitionId) defaults.push(args);
      (window as any).qaDefault = args;
    } else if (name.endsWith(":archive") || name.endsWith(":restore")) definitions.find(item => item._id === args.definitionId).state = name.endsWith(":archive") ? "archived" : "active";
    else if (name.endsWith(":duplicate")) { const original = revisions.get(args.sourceRevisionId); result = insert({ ...original, name: args.name, sections: original.sections.map((section: any) => ({ ...section, key: null, tasks: section.tasks.map((task: any) => ({ ...task, key: null })) })) }); }
    else if (name === "mutations/forms:confirmSection") {
      items.filter(item => item.sectionKey === args.sectionKey).forEach(item => { item.completed = true; item.completionConfirmation = { method: "section", confirmedById: "worker", confirmedAt: Date.now() }; });
      (window as any).qaConfirmed = args;
    } else if (name === "mutations/forms:updateItem") Object.assign(items.find(item => item._id === args.itemId), args);
    else if (name === "attachmentUploads:begin") result = { uploadUrl: `${location.origin}/fixture-upload`, intentId: "intent", contentType: "image/jpeg" };
    notify(); return result;
  });
  return mutations.get(name)!;
}

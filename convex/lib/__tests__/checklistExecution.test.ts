import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import type { Id, Doc } from "../../_generated/dataModel";
import type { ChecklistEdit } from "../checklistDefinitionModel";
import { ensureJobExecutionForm } from "../jobExecutionForm";
import { getFormTemplate } from "../constants";
import { groupExecutionSections } from "../checklistTaskPolicies";

const modules = import.meta.glob("../../**/*.ts");
const definitions = api.mutations.checklistDefinitions;
function content(): ChecklistEdit {
  return { name: "Our office", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["office"] },
    sections: [{ key: null, label: "Same name", tasks: [
      { key: null, label: "Required ordinary", completionRequired: true, photoRequired: false, notesAllowed: true, instructions: "Use approved supplies" },
      { key: null, label: "Optional ordinary", completionRequired: false, photoRequired: false, notesAllowed: false },
      { key: null, label: "Required photo", completionRequired: true, photoRequired: true, notesAllowed: true },
    ] }, { key: null, label: "Same name", tasks: [
      { key: null, label: "Optional completion, required photo", completionRequired: false, photoRequired: true, notesAllowed: false },
    ] }] };
}
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const company = await ctx.db.insert("companies", { name: "Office", timezone: "UTC", subscriptionStatus: "active" });
    const foreignCompany = await ctx.db.insert("companies", { name: "Other", timezone: "UTC", subscriptionStatus: "active" });
    const actors = {} as Record<"owner" | "manager" | "limited" | "worker" | "foreign", Id<"users">>;
    for (const name of ["owner", "manager", "limited", "worker", "foreign"] as const) {
      const role = name === "worker" ? "cleaner" : name === "manager" || name === "limited" ? "manager" : "owner";
      const userId = await ctx.db.insert("users", { companyId: name === "foreign" ? foreignCompany : company, email: "", passwordHash: "unused", name, role, status: "active", canManageBusinessConfiguration: name === "manager" });
      actors[name] = userId;
      const now = Date.now();
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1,
        tokenHash: createHash("sha256").update(name + process.env.TOKEN_PEPPER).digest("hex"), createdAt: now, lastUsedAt: now,
        expiresAt: now + 3600000, idleExpiresAt: now + 3600000 });
    }
    await ctx.db.insert("workerProfiles", { companyId: company, userId: actors.worker, workerType: "contractor_1099", workerStatus: "active", primaryRole: "cleaner", eligibleRoles: ["cleaner"], onboardingStatus: "complete", jobEligibilityStatus: "eligible", fastModeEligible: true, createdAt: 1, updatedAt: 1 });
    const property = await ctx.db.insert("properties", { companyId: company, name: "Office", type: "office", address: "1 Office", amenities: [], active: true });
    return { company, foreignCompany, ...actors, property };
  });
  const auth = (actor = "owner") => ({ sessionToken: actor });
  const create = (value = content(), actor = "owner") => t.mutation(definitions.create, { ...auth(actor), content: value });
  const bind = (definitionId: Id<"checklistDefinitions"> | null, actor = "owner") => t.mutation(definitions.setDefault, { ...auth(actor), definitionId, jobType: "standard", propertyType: "office" });
  const job = async (overrides: Partial<Doc<"jobs">> = {}) => t.run(ctx => ctx.db.insert("jobs", {
    companyId: ids.company, propertyId: ids.property, cleanerIds: [ids.worker], type: "standard", status: "confirmed",
    scheduledDate: "2030-01-01", durationMinutes: 60, reworkCount: 0, ...overrides,
  }));
  const start = async (jobId: Id<"jobs">) => {
    await t.mutation(api.mutations.jobs.startJob, { ...auth("worker"), jobId });
    return (await t.query(api.queries.forms.getByJob, { ...auth("worker"), userId: ids.worker, jobId }))!;
  };
  const items = (formId: Id<"forms">) => t.query(api.queries.forms.getItems, { ...auth("worker"), userId: ids.worker, formId });
  const submit = (formId: Id<"forms">) => t.mutation(api.mutations.forms.submit, { ...auth("worker"), formId, performedWorkerIds: [ids.worker] });
  async function photo(itemId: Id<"formItems">) {
    const intent = await t.mutation(api.attachmentUploads.begin, { ...auth("worker"), target: { kind: "formItemPhoto", itemId }, mimeType: "image/jpeg" });
    const storageId = await t.run(async ctx => { const id = await ctx.storage.store(new Blob(["photo"], { type: intent.contentType })); await ctx.db.patch(id, { contentType: intent.contentType }); return id; });
    await t.mutation(api.mutations.forms.updateItem, { ...auth("worker"), itemId, photoStorageId: storageId, uploadIntentId: intent.intentId });
    return storageId;
  }
  return { t, ...ids, auth, create, bind, job, start, items, submit, photo };
}

describe("explicit company defaults", () => {
  it("searches and pages eligible defaults independently of unrelated library pages", async () => {
    const s = await setup();
    const target = await s.create({ ...content(), name: "Harbor target" });
    for (let index = 0; index < 25; index++) await s.create({ ...content(), name: `Office choice ${index}` });
    for (let index = 0; index < 35; index++) await s.create({ ...content(), name: `Unrelated ${index}`,
      applicability: { jobTypes: ["deep_clean"], propertyTypes: ["residential"] } });
    await s.create({ ...content(), name: "Harbor target", purpose: "inspection" });
    await s.create({ ...content(), name: "Harbor target" }, "foreign");
    const archived = await s.create({ ...content(), name: "Harbor archived" });
    await s.t.mutation(definitions.archive, { ...s.auth(), definitionId: archived.definitionId });
    const args = { ...s.auth(), jobType: "standard" as const, propertyType: "office" as const, search: "Harbor", paginationOpts: { numItems: 50, cursor: null as string | null } };
    expect((await s.t.query(api.queries.checklistDefinitions.list, { ...s.auth(), state: "active", purpose: "execution", paginationOpts: { numItems: 20, cursor: null } })).page.some(row => row._id === target.definitionId)).toBe(false);
    const found = await s.t.query(api.queries.checklistDefinitions.defaultCandidates, args);
    expect(found.page).toEqual([{ _id: target.definitionId, name: "Harbor target" }]);
    let cursor: string | null = null;
    const ids: string[] = [];
    for (let index = 0; index < 10; index++) {
      const result = await s.t.query(api.queries.checklistDefinitions.defaultCandidates, { ...args, search: "", paginationOpts: { numItems: 10, cursor } });
      ids.push(...result.page.map(row => row._id));
      if (result.isDone) break;
      cursor = result.continueCursor;
    }
    expect(ids).toHaveLength(26); expect(ids).toContain(target.definitionId);
    await s.bind(target.definitionId);
    for (const actor of ["limited", "worker"]) await expect(s.t.query(api.queries.checklistDefinitions.defaultCandidates, { ...args, ...s.auth(actor) })).rejects.toThrow();
    await expect(s.t.query(api.queries.checklistDefinitions.defaultCandidates, { ...args, paginationOpts: { numItems: 51, cursor: null } })).rejects.toThrow("1–50");
  });
  it("allows owners/delegated managers, rejects foreign/incompatible/non-execution/archived definitions", async () => {
    const s = await setup(); const own = await s.create();
    await s.bind(own.definitionId, "manager");
    for (const actor of ["limited", "worker", "foreign"]) await expect(s.bind(own.definitionId, actor)).rejects.toThrow();
    const foreign = await s.create(content(), "foreign");
    await expect(s.bind(foreign.definitionId)).rejects.toThrow("access denied");
    for (const value of [
      { ...content(), purpose: "inspection" as const }, { ...content(), purpose: "add_on" as const },
      { ...content(), applicability: { jobTypes: ["deep_clean" as const], propertyTypes: ["office" as const] } },
      { ...content(), applicability: { jobTypes: ["standard" as const], propertyTypes: ["residential" as const] } },
    ]) { const invalid = await s.create(value); await expect(s.bind(invalid.definitionId)).rejects.toThrow("applicable"); }
    await s.t.mutation(definitions.archive, { ...s.auth(), definitionId: own.definitionId });
    await expect(s.bind(own.definitionId)).rejects.toThrow("applicable");
    expect(await s.t.query(api.queries.checklistDefinitions.listDefaults, s.auth())).toMatchObject([{ status: "archived" }]);
    const executionOnly = await s.t.query(api.queries.checklistDefinitions.list, { ...s.auth(), state: "active", purpose: "execution", paginationOpts: { numItems: 10, cursor: null } });
    expect(executionOnly.page).toHaveLength(2);
    expect(executionOnly.page.every(definition => definition.purpose === "execution")).toBe(true);
  });

  it("uses exact context and current revision, falls back for invalid bindings, and returns to SCRUB defaults", async () => {
    const s = await setup(); const own = await s.create(); await s.bind(own.definitionId);
    await s.create({ ...content(), name: "A newer unrelated definition" });
    const custom = await s.start(await s.job());
    expect(custom.definitionRevisionId).toBe(own.revisionId);
    const deep = await s.start(await s.job({ type: "deep_clean" }));
    expect(deep.definitionId).toBeUndefined();
    expect((await s.items(deep._id)).map(item => item.itemName)).toEqual(getFormTemplate("deep_clean", "office").flatMap(section => section.items));
    const next = await s.t.mutation(definitions.publishRevision, { ...s.auth(), definitionId: own.definitionId, expectedRevisionId: own.revisionId, content: { ...content(), name: "Latest", sections: [{ key: null, label: "Updated", tasks: content().sections[0].tasks }] } });
    expect((await s.start(await s.job())).definitionRevisionId).toBe(next.revisionId);
    await s.t.mutation(definitions.archive, { ...s.auth(), definitionId: own.definitionId });
    expect((await s.start(await s.job())).definitionId).toBeUndefined();
    await s.t.mutation(definitions.restore, { ...s.auth(), definitionId: own.definitionId });
    await s.bind(null);
    expect(await s.t.query(api.queries.checklistDefinitions.listDefaults, s.auth())).toEqual([]);
    expect((await s.start(await s.job())).definitionId).toBeUndefined();
  });

  it("falls back after an applicability edit and retains propertyless/shared behavior", async () => {
    const s = await setup(); const own = await s.create(); await s.bind(own.definitionId);
    const propertyless = await s.start(await s.job({ propertyId: undefined }));
    expect(propertyless.definitionId).toBeUndefined();
    expect((await s.items(propertyless._id)).map(item => item.itemName)).toEqual(getFormTemplate("standard").flatMap(section => section.items));
    const source = await s.job({ companyId: s.foreignCompany, propertyId: undefined, cleanerIds: [] });
    const shared = await s.job({ sharedFromJobId: source, propertyId: undefined, propertySnapshot: { name: "Shared office", type: "office", address: "Office" } });
    await s.t.run(ctx => ctx.db.insert("sharedJobs", { originalJobId: source, copiedJobId: shared, fromCompanyId: s.foreignCompany, toCompanyId: s.company, sharePackage: false, status: "accepted" }));
    expect((await s.start(shared)).definitionId).toBeUndefined();
    expect((await s.items((await s.t.query(api.queries.forms.getByJob, { ...s.auth("worker"), userId: s.worker, jobId: shared }))!._id)).map(item => item.itemName)).toEqual(getFormTemplate("standard").flatMap(section => section.items));
    await s.t.mutation(definitions.publishRevision, { ...s.auth(), definitionId: own.definitionId, expectedRevisionId: own.revisionId, content: { ...content(), applicability: { jobTypes: ["deep_clean"], propertyTypes: ["office"] } } });
    expect(await s.t.query(api.queries.checklistDefinitions.listDefaults, s.auth())).toMatchObject([{ status: "incompatible" }]);
    expect((await s.start(await s.job())).definitionId).toBeUndefined();
  });
});

describe("canonical custom execution and policies", () => {
  it("freezes content, instructions, keys and policies; preserves existing forms through editing/archive/rework", async () => {
    const s = await setup(); const own = await s.create(); await s.bind(own.definitionId);
    const jobId = await s.job(); const form = await s.start(jobId); const original = await s.items(form._id);
    const revision = await s.t.query(api.queries.checklistDefinitions.getRevision, { ...s.auth(), definitionId: own.definitionId, revisionId: own.revisionId });
    expect(original[0]).toMatchObject({ sectionKey: revision.sections[0].key, taskKey: revision.sections[0].tasks[0].key, instructions: "Use approved supplies", completionRequired: true });
    expect(groupExecutionSections(original)).toHaveLength(2);
    await s.t.mutation(api.mutations.forms.updateItem, { ...s.auth("worker"), itemId: original[0]._id, completed: true, note: "Keep history" });
    await s.photo(original[2]._id);
    const frozen = await s.items(form._id);
    await s.t.mutation(definitions.publishRevision, { ...s.auth(), definitionId: own.definitionId, expectedRevisionId: own.revisionId, content: { ...content(), name: "Renamed", sections: [{ key: null, label: "Different", tasks: content().sections[0].tasks }] } });
    await s.t.mutation(definitions.archive, { ...s.auth(), definitionId: own.definitionId });
    expect(await s.t.run(async ctx => ensureJobExecutionForm(ctx, (await ctx.db.get(jobId))!, s.worker))).toBe(form._id);
    expect(await s.items(form._id)).toEqual(frozen);
    await s.t.run(async ctx => { await ctx.db.patch(jobId, { status: "rework_requested" }); await ctx.db.patch(form._id, { status: "rework_requested" }); });
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.auth("worker"), jobId });
    expect(await s.items(form._id)).toEqual(frozen);
  });

  it("confirms mixed sections efficiently without inventing photos, isolates duplicate section names and enforces independent policies", async () => {
    const s = await setup(); const own = await s.create(); await s.bind(own.definitionId);
    const jobId = await s.job(); const form = await s.start(jobId); const items = await s.items(form._id);
    await expect(s.submit(form._id)).rejects.toThrow("not completed");
    await expect(s.t.mutation(api.mutations.forms.confirmSection, { ...s.auth("worker"), formId: form._id, section: "Same name" })).rejects.toThrow("Refresh");
    const request = { ...s.auth("worker"), formId: form._id, section: "Same name", sectionKey: items[0].sectionKey };
    expect(await s.t.mutation(api.mutations.forms.confirmSection, request)).toEqual({ completedCount: 3 });
    expect(await s.t.mutation(api.mutations.forms.confirmSection, request)).toEqual({ completedCount: 0 });
    const confirmed = await s.items(form._id);
    expect(confirmed[0].completionConfirmation).toMatchObject({ method: "section", confirmedById: s.worker });
    expect(confirmed[3].completed).toBe(false);
    expect(confirmed.every(item => !item.photoStorageId)).toBe(true);
    await expect(s.submit(form._id)).rejects.toThrow("required task photo");
    await s.photo(items[2]._id);
    await expect(s.t.mutation(api.mutations.jobs.completeJob, { ...s.auth("worker"), jobId, performedWorkerIds: [s.worker] })).rejects.toThrow("required task photo");
    await s.photo(items[3]._id);
    // Unchecked optional completion cannot block submission, even with a photo policy.
    await s.t.mutation(api.mutations.forms.updateItem, { ...s.auth("worker"), itemId: items[1]._id, expectedRevision: 1, completed: false });
    await s.submit(form._id);
    expect((await s.items(form._id))[3].completed).toBe(false);
    expect((await s.t.run(ctx => ctx.db.get(jobId)))!.status).toBe("submitted");
  });

  it("requires real task-bound photos, preserves historical notes, and retains inventory/submission authority", async () => {
    const s = await setup(); const own = await s.create(); await s.bind(own.definitionId);
    const jobId = await s.job(); const form = await s.start(jobId); const items = await s.items(form._id);
    await s.t.run(ctx => ctx.db.patch(items[1]._id, { note: "Existing historical note" }));
    await expect(s.t.mutation(api.mutations.forms.updateItem, { ...s.auth("worker"), itemId: items[1]._id, note: "Changed" })).rejects.toThrow("Notes are not allowed");
    expect((await s.items(form._id))[1].note).toBe("Existing historical note");
    await s.t.mutation(api.mutations.forms.confirmSection, { ...s.auth("worker"), formId: form._id, section: "Same name", sectionKey: items[0].sectionKey });
    const firstPhoto = await s.photo(items[2]._id); await s.photo(items[3]._id);
    await s.t.run(ctx => ctx.storage.delete(firstPhoto));
    await expect(s.submit(form._id)).rejects.toThrow("required task photo");
    await s.photo(items[2]._id);
    await s.t.run(ctx => ctx.db.patch(jobId, { inventoryChecklist: [{ name: "Soap", category: "Supplies", parLevel: 2, required: true }] }));
    await expect(s.submit(form._id)).rejects.toThrow("required inventory");
    await s.t.mutation(api.mutations.jobs.updateInventoryChecklistItem, { ...s.auth("worker"), jobId, itemName: "Soap", status: "ok" });
    await expect(s.t.mutation(api.mutations.forms.submit, { ...s.auth("limited"), formId: form._id, performedWorkerIds: [s.worker] })).rejects.toThrow("Not assigned");
    await s.submit(form._id);
  });

  it("retains stable property-condition filtering after a section rename and supports maintenance defaults", async () => {
    const s = await setup();
    const starter = await s.t.mutation(definitions.activateStarter, { ...s.auth(), starterKey: "general-cleaning-existing" });
    const record = await s.t.query(api.queries.checklistDefinitions.get, { ...s.auth(), definitionId: starter.definitionId });
    const edit: ChecklistEdit = { name: record.revision.name, purpose: "execution", applicability: record.revision.applicability,
      sections: record.revision.sections.map(section => ({ ...section, label: section.propertyConditionCheck ? "Renamed condition" : section.label })) };
    await s.t.mutation(definitions.publishRevision, { ...s.auth(), definitionId: starter.definitionId, expectedRevisionId: starter.revisionId, content: edit });
    await s.bind(starter.definitionId);
    const form = await s.start(await s.job({ requiresPropertyConditionCheck: false }));
    expect((await s.items(form._id)).some(item => item.section === "Renamed condition")).toBe(false);
    const maintenance = await s.t.mutation(definitions.activateStarter, { ...s.auth(), starterKey: "maintenance-existing" });
    await s.t.mutation(definitions.setDefault, { ...s.auth(), jobType: "maintenance", propertyType: "office", definitionId: maintenance.definitionId });
    const maintenanceJob = await s.job({ type: "maintenance", cleanerIds: [] });
    const maintenanceForm = await s.t.run(async ctx => ensureJobExecutionForm(ctx, (await ctx.db.get(maintenanceJob))!, s.owner));
    expect((await s.t.run(ctx => ctx.db.get(maintenanceForm)))!.definitionId).toBe(maintenance.definitionId);
  });
});

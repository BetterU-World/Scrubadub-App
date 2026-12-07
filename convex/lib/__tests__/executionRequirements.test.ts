import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import * as constants from "../constants";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { ChecklistEdit } from "../checklistDefinitionModel";
import { captureJobRequirements, readCapturedRequirements, resolveExecutionRequirements, storeRequirementBody } from "../executionRequirements";
import { ensureJobExecutionForm } from "../jobExecutionForm";
import { groupExecutionSections } from "../checklistTaskPolicies";

const modules = import.meta.glob("../../**/*.ts");
function content(label = "Original requirement"): ChecklistEdit {
  return { name: "Private company catalog name", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["office"] },
    sections: [{ key: null, label: "Work", tasks: [{ key: null, label, instructions: "Operational instruction", completionRequired: false, photoRequired: true, notesAllowed: false }] }] };
}
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const company = await ctx.db.insert("companies", { name: "A", timezone: "UTC", subscriptionStatus: "active" });
    const foreign = await ctx.db.insert("companies", { name: "B", timezone: "UTC", subscriptionStatus: "active" });
    const users = {} as Record<"owner" | "manager" | "limited" | "worker" | "foreign", Id<"users">>;
    for (const name of ["owner", "manager", "limited", "worker", "foreign"] as const) {
      const userId = await ctx.db.insert("users", { companyId: name === "foreign" ? foreign : company, name, email: "", passwordHash: "unused", status: "active",
        role: name === "worker" ? "cleaner" : name === "manager" || name === "limited" ? "manager" : "owner",
        canManageBusinessConfiguration: name === "manager", canManageSchedule: name === "manager" });
      users[name] = userId;
      await ctx.db.insert("authSessions", { principalType: "staff", userId, version: 1,
        tokenHash: createHash("sha256").update(name + process.env.TOKEN_PEPPER).digest("hex"),
        createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 3600000, idleExpiresAt: Date.now() + 3600000 });
    }
    const property = await ctx.db.insert("properties", { companyId: company, name: "Office", address: "Test", type: "office", active: true, amenities: [] });
    const otherProperty = await ctx.db.insert("properties", { companyId: company, name: "Office 2", address: "Test", type: "office", active: true, amenities: [] });
    return { company, foreign, users, property, otherProperty };
  });
  const auth = (who = "owner") => ({ sessionToken: who });
  const propertyArgs = (who = "owner") => ({ ...auth(who), propertyId: ids.property, jobType: "standard" as const });
  const create = (value = content()) => t.mutation(api.mutations.checklistDefinitions.create, { ...auth(), content: value });
  const bind = (definitionId: Id<"checklistDefinitions"> | null) => t.mutation(api.mutations.checklistDefinitions.setDefault, { ...auth(), definitionId, jobType: "standard", propertyType: "office" });
  const job = async (overrides: Partial<Doc<"jobs">> = {}, captured = true) => t.run(async ctx => {
    const id = await ctx.db.insert("jobs", { companyId: ids.company, propertyId: ids.property, cleanerIds: [], type: "standard", status: "scheduled", scheduledDate: "2099-01-01", durationMinutes: 60, reworkCount: 0, ...overrides });
    if (captured) await captureJobRequirements(ctx, id);
    return id;
  });
  const captured = (jobId: Id<"jobs">) => t.run(async ctx => readCapturedRequirements(ctx, (await ctx.db.get(jobId))!));
  const materialize = (jobId: Id<"jobs">) => t.run(async ctx => ensureJobExecutionForm(ctx, (await ctx.db.get(jobId))!, ids.users.worker));
  const items = (formId: Id<"forms">) => t.run(ctx => ctx.db.query("formItems").withIndex("by_formId", q => q.eq("formId", formId)).collect());
  const refresh = async (jobId: Id<"jobs">, who = "owner", requestId = "refresh-request-0001") => {
    const current = await t.run(ctx => ctx.db.get(jobId));
    return t.mutation(api.jobRequirements.refresh, { ...auth(who), jobId, expectedSnapshotId: current?.executionSnapshotId ?? null, requestId });
  };
  return { t, ...ids, auth, propertyArgs, create, bind, job, captured, materialize, items, refresh };
}

describe("property standards", () => {
  it("gives configuration-only managers a bounded minimal property selector without broad property access", async () => {
    const s = await setup();
    await s.t.run(ctx => ctx.db.patch(s.users.manager, { canManageSchedule: false }));
    const page = await s.t.query(api.propertyStandards.listProperties, { ...s.auth("manager"), paginationOpts: { cursor: null, numItems: 1 } });
    expect(page.page).toHaveLength(1); expect(Object.keys(page.page[0]).sort()).toEqual(["_id", "active", "name"]);
    await expect(s.t.query(api.queries.properties.get, { ...s.auth("manager"), userId: s.users.manager, propertyId: s.property })).rejects.toThrow("permission");
    await expect(s.t.query(api.propertyStandards.listProperties, { ...s.auth("worker"), paginationOpts: { cursor: null, numItems: 1 } })).rejects.toThrow();
    await expect(s.t.query(api.propertyStandards.listProperties, { ...s.auth(), paginationOpts: { cursor: null, numItems: 51 } })).rejects.toThrow("page size");
    const foreign = await s.t.query(api.propertyStandards.listProperties, { ...s.auth("foreign"), paginationOpts: { cursor: null, numItems: 20 } }); expect(foreign.page).toEqual([]);
  });
  it("keeps preview read-only and activates an independent property copy only on deliberate save", async () => {
    const s = await setup(); const source = await s.create(); await s.bind(source.definitionId);
    const before = await s.t.run(ctx => ctx.db.query("checklistDefinitions").collect());
    const opened = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    expect(await s.t.run(ctx => ctx.db.query("checklistDefinitions").collect())).toEqual(before);
    const edited = { ...opened.content, name: "Property team", sections: opened.content.sections.map(section => ({ ...section, tasks: section.tasks.map(task => ({ ...task, label: "Property task" })) })) };
    const args = { ...s.propertyArgs("manager"), expectedVersion: opened.version, content: edited };
    const results = await Promise.allSettled([s.t.mutation(api.propertyStandards.save, args), s.t.mutation(api.propertyStandards.save, args)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    const saved = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    expect(saved.source).toBe("property"); expect(saved.content.sections[0].tasks[0].label).toBe("Property task");
    expect(saved.content.sections[0].key).not.toBe(opened.content.sections[0].key);
    const original = await s.t.query(api.queries.checklistDefinitions.get, { ...s.auth(), definitionId: source.definitionId });
    expect(original.revision.sections[0].tasks[0].label).toBe("Original requirement");
    await s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: saved.version, content: { ...saved.content, name: "Property edited again" } });
    await expect(s.t.mutation(api.propertyStandards.reset, { ...s.propertyArgs(), expectedDefinitionId: saved.overrideDefinitionId!, expectedVersion: saved.version })).rejects.toThrow("revision changed");
    const latest = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    await s.t.mutation(api.propertyStandards.reset, { ...s.propertyArgs(), expectedDefinitionId: latest.overrideDefinitionId!, expectedVersion: latest.version });
    expect((await s.t.query(api.propertyStandards.effective, s.propertyArgs())).source).toBe("company");
  });
  it("offers relevant property services without a taxonomy cross product", async () => {
    const s = await setup(); const args = { ...s.auth(), propertyId: s.property };
    expect(await s.t.query(api.propertyStandards.services, args)).toEqual(["standard", "deep_clean"]);
    await s.job({ type: "maintenance" });
    expect(await s.t.query(api.propertyStandards.services, args)).toEqual(["standard", "deep_clean", "maintenance"]);
    await s.t.run(ctx => ctx.db.patch(s.property, { type: "vacation_rental" }));
    expect(await s.t.query(api.propertyStandards.services, args)).toContain("turnover");
  });
  it.each(["worker", "limited", "foreign"])("rejects %s save and service-list configuration access", async actor => {
    const s = await setup(); const current = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    await expect(s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(actor), expectedVersion: current.version, content: current.content })).rejects.toThrow();
    await expect(s.t.query(api.propertyStandards.services, { ...s.auth(actor), propertyId: s.property })).rejects.toThrow();
  });
  it("rejects outdated inherited content, tampered applicability, and saving after an archive", async () => {
    const s = await setup(); const first = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    const source = await s.create(); await s.bind(source.definitionId);
    await expect(s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: first.version, content: first.content })).rejects.toThrow("revision changed");
    const current = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    await expect(s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: current.version, content: { ...current.content, applicability: { jobTypes: ["maintenance"], propertyTypes: ["office"] } } })).rejects.toThrow("applicability");
    await s.t.run(ctx => ctx.db.patch(s.property, { active: false }));
    await expect(s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: current.version, content: current.content })).rejects.toThrow();
  });
  it("copies the effective revision independently, scopes library visibility, and resets to company then system", async () => {
    const s = await setup(); const source = await s.create(); await s.bind(source.definitionId);
    const initial = await s.t.query(api.propertyStandards.effective, s.propertyArgs()); expect(initial.source).toBe("company");
    const copy = await s.t.mutation(api.propertyStandards.customize, s.propertyArgs("manager"));
    expect(await s.t.mutation(api.propertyStandards.customize, s.propertyArgs())).toEqual(copy);
    const detail = await s.t.query(api.queries.checklistDefinitions.get, { ...s.auth(), definitionId: copy.definitionId });
    expect(detail.definition.source).toEqual(source); expect(detail.definition.scopePropertyId).toBe(s.property);
    expect(detail.revision.sections[0].key).not.toBe(initial.content.sections[0].key);
    const frozenPropertyJob = await s.job();
    expect((await s.captured(frozenPropertyJob))?.snapshot.source).toBe("property");
    const edited = { ...detail.revision, sections: detail.revision.sections.map(section => ({ ...section, tasks: section.tasks.map(task => ({ ...task, label: "Property only" })) })) };
    await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, { ...s.auth(), definitionId: copy.definitionId, expectedRevisionId: copy.revisionId, content: { name: edited.name, purpose: edited.purpose, applicability: edited.applicability, sections: edited.sections } });
    expect((await s.t.query(api.propertyStandards.effective, s.propertyArgs())).content.sections[0].tasks[0].label).toBe("Property only");
    expect((await s.items(await s.materialize(frozenPropertyJob)))[0].itemName).toBe("Original requirement");
    expect((await s.t.query(api.propertyStandards.effective, { ...s.propertyArgs(), propertyId: s.otherProperty })).content.sections[0].tasks[0].label).toBe("Original requirement");
    expect((await s.t.query(api.queries.checklistDefinitions.list, { ...s.auth(), purpose: "execution", state: "active", paginationOpts: { cursor: null, numItems: 100 } })).page.map(row => row._id)).toEqual([source.definitionId]);
    const candidates = await s.t.query(api.queries.checklistDefinitions.defaultCandidates, { ...s.auth(), jobType: "standard", propertyType: "office", search: "", paginationOpts: { cursor: null, numItems: 50 } });
    expect(candidates.page.map(row => row._id)).toEqual([source.definitionId]);
    const searched = await s.t.query(api.queries.checklistDefinitions.defaultCandidates, { ...s.auth(), jobType: "standard", propertyType: "office", search: "Property", paginationOpts: { cursor: null, numItems: 50 } });
    expect(searched.page).toEqual([]);
    await expect(s.bind(copy.definitionId)).rejects.toThrow("Property standards");
    await s.t.mutation(api.propertyStandards.reset, { ...s.propertyArgs(), expectedDefinitionId: copy.definitionId });
    expect((await s.t.query(api.propertyStandards.effective, s.propertyArgs())).source).toBe("company"); await s.bind(null);
    expect((await s.t.query(api.propertyStandards.effective, s.propertyArgs())).source).toBe("system");
  });
  it.each(["worker", "limited", "foreign"])("rejects %s property configuration access", async who => {
    const s = await setup(); await expect(s.t.query(api.propertyStandards.effective, s.propertyArgs(who))).rejects.toThrow();
    await expect(s.t.mutation(api.propertyStandards.customize, s.propertyArgs(who))).rejects.toThrow();
  });
  it.each(["archived", "incompatible", "foreign", "wrong-property"])("falls back safely for %s bindings", async kind => {
    const s = await setup(); const source = await s.create(); await s.bind(source.definitionId);
    const copy = await s.t.mutation(api.propertyStandards.customize, s.propertyArgs());
    await s.t.run(ctx => ctx.db.patch(copy.definitionId, kind === "archived" ? { state: "archived" } : kind === "incompatible" ? { purpose: "inspection" } : kind === "foreign" ? { companyId: s.foreign } : { scopePropertyId: s.otherProperty }));
    expect((await s.t.query(api.propertyStandards.effective, s.propertyArgs())).source).toBe("company");
  });
});

describe("immutable requirements capture and materialization", () => {
  it.each(["system", "company", "property", "shared", "legacy"])("confirms exactly the intended %s section with the current frontend payload", async source => {
    const s = await setup();
    if (["company", "property", "shared"].includes(source)) {
      const value = content(); value.sections.push({ ...value.sections[0], tasks: [{ ...value.sections[0].tasks[0], label: "Another section task" }] });
      const definition = await s.create(value); await s.bind(definition.definitionId);
      if (source === "property") await s.t.mutation(api.propertyStandards.customize, s.propertyArgs());
    }
    let jobId = source === "legacy" ? await s.job({}, false) : await s.t.mutation(api.mutations.jobs.create, {
      ...s.auth(), companyId: s.company, propertyId: s.property, cleanerIds: [], type: "standard", scheduledDate: "2099-01-01", durationMinutes: 60,
    });
    let workerCompany = s.company;
    if (source === "shared") {
      await s.t.run(ctx => ctx.db.insert("ownerConnections", { companyAId: s.company, companyBId: s.foreign, status: "active", createdAt: 1 }));
      const shared = await s.t.mutation(api.mutations.partners.shareJob, { ...s.auth(), jobId, toCompanyId: s.foreign, sharePackage: false });
      await s.t.mutation(api.mutations.partners.acceptSharedJob, { ...s.auth("foreign"), sharedJobId: shared.sharedJobId });
      jobId = shared.copiedJobId; workerCompany = s.foreign;
    }
    await s.t.run(async ctx => {
      await ctx.db.patch(s.users.worker, { companyId: workerCompany });
      await ctx.db.insert("workerProfiles", { companyId: workerCompany, userId: s.users.worker, workerType: "contractor_1099", workerStatus: "active", primaryRole: "cleaner", eligibleRoles: ["cleaner"], onboardingStatus: "complete", jobEligibilityStatus: "eligible", fastModeEligible: true, createdAt: 1, updatedAt: 1 });
      await ctx.db.patch(jobId, { cleanerIds: [s.users.worker], status: "confirmed" });
    });
    const before = await s.captured(jobId);
    expect(before?.snapshot.source ?? "legacy").toBe(source);
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.auth("worker"), jobId });
    const formId = await s.materialize(jobId); const original = await s.items(formId);
    const groups = groupExecutionSections(original); expect(groups.length).toBeGreaterThan(1);
    const selected = groups[0];
    if (source === "system") expect(selected.sectionKey).toBe("system-section-0");
    if (source === "legacy") expect(selected.sectionKey).toBeUndefined();
    // Same shape emitted by FastModeSectionButton, independent of form provenance.
    const payload = { ...s.auth("worker"), userId: s.users.worker, formId, section: selected.label,
      ...(selected.sectionKey ? { sectionKey: selected.sectionKey } : {}) };
    if (["company", "property", "shared"].includes(source)) await expect(s.t.mutation(api.mutations.forms.confirmSection, { ...payload, sectionKey: undefined })).rejects.toThrow("Refresh");
    await s.t.mutation(api.mutations.forms.confirmSection, payload);
    const updated = await s.items(formId); const selectedIds = new Set(selected.items.map(item => item._id));
    expect(updated.filter(item => selectedIds.has(item._id)).every(item => item.completed && item.completionConfirmation?.method === "section" && item.completionConfirmation.confirmedById === s.users.worker)).toBe(true);
    expect(updated.filter(item => !selectedIds.has(item._id))).toEqual(original.filter(item => !selectedIds.has(item._id)));
    expect(await s.captured(jobId)).toEqual(before);
    if (["company", "property", "shared"].includes(source)) {
      for (const group of groups.slice(1)) await s.t.mutation(api.mutations.forms.confirmSection, { ...payload, section: group.label, sectionKey: group.sectionKey });
      await expect(s.t.mutation(api.mutations.forms.submit, { ...s.auth("worker"), formId, performedWorkerIds: [s.users.worker] })).rejects.toThrow(/photo/i);
    }
  });
  it("references a bounded 2,000-task immutable revision without duplicating its body per job", async () => {
    const s = await setup(); const value = content();
    value.sections[0].tasks = Array.from({ length: 2000 }, (_, i) => ({ key: null, label: `Task ${i}`, completionRequired: true, photoRequired: false, notesAllowed: true }));
    const source = await s.create(value); await s.bind(source.definitionId);
    const job = await s.job(); const snapshot = (await s.captured(job))!.snapshot;
    expect(snapshot.revisionId).toBe(source.revisionId); expect(snapshot.bodyId).toBeUndefined();
    expect(JSON.stringify(snapshot).length).toBeLessThan(2000);
    expect(await s.items(await s.materialize(job))).toHaveLength(2000);
  });
  it.each(["manual", "quick", "maintenance"])("captures at actual %s insertion before any execution form exists", async path => {
    const s = await setup(); let id: Id<"jobs">;
    if (path === "maintenance") {
      const source = await s.job();
      const flagId = await s.t.run(ctx => ctx.db.insert("redFlags", { companyId: s.company, propertyId: s.property, jobId: source, category: "maintenance", severity: "low", note: "Repair fixture", status: "open" }));
      id = await s.t.mutation(api.mutations.redFlags.createMaintenanceJob, { ...s.auth(), flagId, scheduledDate: "2099-02-01", cleanerIds: [] });
    } else {
      const args = { ...s.auth(), companyId: s.company, propertyId: s.property, type: "standard" as const, scheduledDate: "2099-02-01", cleanerIds: [], durationMinutes: 60 };
      id = path === "quick" ? await s.t.mutation(api.mutations.jobs.createQuick, args) : await s.t.mutation(api.mutations.jobs.create, args);
    }
    expect((await s.captured(id))?.snapshot.source).toBe("system");
    expect(await s.t.run(ctx => ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", id)).first())).toBeNull();
  });
  it("freezes revision and context through publication, archive, property changes and idempotent rework", async () => {
    const s = await setup(); const source = await s.create(); await s.bind(source.definitionId); const job = await s.job();
    const before = await s.captured(job); expect(before?.snapshot.source).toBe("company");
    const detail = await s.t.query(api.queries.checklistDefinitions.get, { ...s.auth(), definitionId: source.definitionId });
    await s.t.mutation(api.mutations.checklistDefinitions.publishRevision, { ...s.auth(), definitionId: source.definitionId, expectedRevisionId: source.revisionId,
      content: { ...content("New requirement"), sections: detail.revision.sections.map(section => ({ ...section, tasks: section.tasks.map(task => ({ ...task, label: "New requirement" })) })) } });
    await s.t.mutation(api.mutations.checklistDefinitions.archive, { ...s.auth(), definitionId: source.definitionId });
    await s.t.run(ctx => ctx.db.patch(s.property, { type: "residential" }));
    const form = await s.materialize(job); const items = await s.items(form);
    expect(items[0]).toMatchObject({ itemName: "Original requirement", completionRequired: false, photoRequired: true, notesAllowed: false, instructions: "Operational instruction" });
    expect(await s.captured(job)).toEqual(before);
    await s.t.run(async ctx => { await ctx.db.patch(job, { status: "rework_requested", reworkCount: 1 }); await ctx.db.patch(form, { status: "rework_requested" }); });
    expect(await s.materialize(job)).toBe(form); expect(await s.items(form)).toEqual(items);
  });
  it("freezes system bodies, deduplicates them, and uses captured property-condition filtering", async () => {
    const s = await setup(); const job = await s.job({ type: "turnover", requiresPropertyConditionCheck: false }); const twin = await s.job({ type: "turnover", requiresPropertyConditionCheck: true });
    const original = await s.captured(job); expect(original?.snapshot.source).toBe("system");
    expect((await s.captured(twin))?.snapshot.bodyId).toBe(original?.snapshot.bodyId);
    await s.t.run(async ctx => { await storeRequirementBody(ctx, s.company, [{ key: "future", label: "Future static template", tasks: [{ key: "future-task", label: "Changed system fallback", completionRequired: true, photoRequired: false, notesAllowed: true }] }]); await ctx.db.patch(job, { requiresPropertyConditionCheck: true }); });
    const changedTemplate = vi.spyOn(constants, "getFormTemplate").mockImplementation(() => [{ section: "Future template", items: ["Changed system fallback"] }]);
    try {
      const form = await s.materialize(job); const items = await s.items(form);
      expect(items.some(item => item.section === "General Property Check")).toBe(false);
      expect(items.some(item => item.itemName === "Changed system fallback")).toBe(false);
      expect((await s.items(await s.materialize(twin))).some(item => item.section === "General Property Check")).toBe(true);
      expect(changedTemplate).not.toHaveBeenCalled();
    } finally { changedTemplate.mockRestore(); }
  });
  it("retains legacy first-form behavior and never recreates existing historical items", async () => {
    const s = await setup(); const job = await s.job({}, false); const source = await s.create(); await s.bind(source.definitionId);
    const form = await s.materialize(job); expect((await s.items(form))[0].itemName).toBe("Original requirement");
    expect(await s.captured(job)).toBeNull(); await s.bind(null); expect(await s.materialize(job)).toBe(form);
    expect((await s.items(form))[0].itemName).toBe("Original requirement");
  });
  it("uses explicit commercial account context and preserves unknown propertyless fallback", async () => {
    const s = await setup();
    await s.t.run(async ctx => {
      const account = await ctx.db.insert("commercialAccounts", { companyId: s.company, clientName: "Office account", status: "active", createdAt: 1, updatedAt: 1 });
      const known = await resolveExecutionRequirements(ctx, { companyId: s.company, type: "standard", commercialAccountId: account });
      expect(known.propertyType).toBe("commercial"); expect(known.sections[0].label).toBe("Access / Setup");
      const unknown = await resolveExecutionRequirements(ctx, { companyId: s.company, type: "standard" }); expect(unknown.propertyType).toBeUndefined();
      expect(unknown.sections[0].label).not.toBe("Access / Setup");
      await expect(resolveExecutionRequirements(ctx, { companyId: s.foreign, type: "standard", commercialAccountId: account })).rejects.toThrow();
    });
  });
});

describe("explicit future refresh", () => {
  it("previews frozen versus applicable requirements and rejects stale standards or newly materialized forms", async () => {
    const s = await setup(); const jobId = await s.job();
    const args = { ...s.auth(), jobId, refreshMinute: 1 };
    const before = await s.t.query(api.jobRequirements.previewRefresh, args); expect(before.reason).toBeNull(); expect(before.differs).toBe(false);
    const current = await s.captured(jobId);
    const source = await s.create(); await s.bind(source.definitionId);
    const next = await s.t.query(api.jobRequirements.previewRefresh, args); expect(next.differs).toBe(true); expect(next.applicable?.source).toBe("company");
    const refreshArgs = { ...s.auth(), jobId, expectedSnapshotId: current!.snapshot._id, requestId: "preview-update-0001", expectedApplicableVersion: before.applicable!.version };
    await expect(s.t.mutation(api.jobRequirements.refresh, refreshArgs)).rejects.toThrow("changed");
    expect(await s.captured(jobId)).toEqual(current);
    await s.materialize(jobId);
    expect((await s.t.query(api.jobRequirements.previewRefresh, args)).reason).toBe("evidence");
    await expect(s.t.mutation(api.jobRequirements.refresh, { ...refreshArgs, expectedApplicableVersion: next.applicable!.version })).rejects.toThrow("forms");
  });
  it("keeps refresh preview and mutation permissions aligned", async () => {
    const s = await setup(); const jobId = await s.job();
    await s.t.run(ctx => ctx.db.patch(s.users.limited, { canManageBusinessConfiguration: true }));
    expect((await s.t.query(api.jobRequirements.previewRefresh, { ...s.auth("limited"), jobId, refreshMinute: 1 })).reason).toBe("permission");
    await expect(s.refresh(jobId, "limited")).rejects.toThrow();
    const sameDay = await s.job({ scheduledDate: "2000-01-01" });
    expect((await s.t.query(api.jobRequirements.previewRefresh, { ...s.auth(), jobId: sameDay, refreshMinute: 1 })).reason).toBe("activity");
  });
  it("retains immutable history, changes only the pointer, and is retry-safe with optimistic concurrency", async () => {
    const s = await setup(); const job = await s.job(); const prior = await s.t.run(ctx => ctx.db.get(job)); const source = await s.create(); await s.bind(source.definitionId);
    const next = await s.refresh(job, "manager"); const current = (await s.t.run(ctx => ctx.db.get(job)))!;
    expect({ ...current, executionSnapshotId: prior!.executionSnapshotId }).toEqual(prior);
    expect((await s.captured(job))?.snapshot).toMatchObject({ previousSnapshotId: prior!.executionSnapshotId, source: "company" });
    expect(await s.t.run(ctx => ctx.db.get(prior!.executionSnapshotId!))).not.toBeNull();
    const args = { ...s.auth("manager"), jobId: job, expectedSnapshotId: prior!.executionSnapshotId!, requestId: "refresh-request-0001" };
    expect(await s.t.mutation(api.jobRequirements.refresh, args)).toBe(next);
    await expect(s.t.mutation(api.jobRequirements.refresh, { ...args, requestId: "refresh-request-0002" })).rejects.toThrow("changed");
    await s.materialize(job); expect(await s.t.mutation(api.jobRequirements.refresh, args)).toBe(next);
  });
  it.each(["worker", "limited", "foreign"])("rejects %s refresh access", async who => { const s = await setup(); await expect(s.refresh(await s.job(), who)).rejects.toThrow(); });
  it.each(["worker", "limited", "foreign"])("rejects %s snapshot inspection", async who => {
    const s = await setup(); const jobId = await s.job();
    await expect(s.t.query(api.jobRequirements.get, { ...s.auth(who), jobId })).rejects.toThrow();
    await expect(s.t.query(api.jobRequirements.previewRefresh, { ...s.auth(who), jobId, refreshMinute: 1 })).rejects.toThrow();
    expect((await s.t.query(api.jobRequirements.get, { ...s.auth(), jobId }))?.source).toBe("system");
  });
  it.each([
    { status: "in_progress" }, { arrivedAt: 1 }, { startedAt: 1 }, { completedAt: 1 }, { reworkCount: 1 },
    { timerStoppedAt: 1 }, { submittedExecutionSequence: 1 }, { scheduledDate: "2000-01-01" },
    { pauseHistory: [] },
  ] as Partial<Doc<"jobs">>[])("rejects execution or nonfuture state %j", async state => {
    const s = await setup(); if (state.pauseHistory) state = { pauseHistory: [{ pausedAt: 1, reason: "break", pausedByUserId: s.users.worker }] };
    const job = await s.job(state); const before = await s.captured(job); await expect(s.refresh(job)).rejects.toThrow(); expect(await s.captured(job)).toEqual(before);
  });
  it("rejects forms and serializes competing materialization and refresh", async () => {
    const s = await setup(); const job = await s.job(); const results = await Promise.allSettled([s.materialize(job), s.refresh(job)]);
    expect(results[0].status).toBe("fulfilled");
    const form = await s.t.run(ctx => ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", job)).unique());
    expect(form?.executionSnapshotId).toBe((await s.captured(job))?.snapshot._id);
    await expect(s.refresh(job, "owner", "refresh-request-0003")).rejects.toThrow("forms");
  });
});

describe("authorized shared operational transfer", () => {
  it("transfers existing legacy form requirements without backfilling the source or copying evidence", async () => {
    const s = await setup(); const source = await s.create(); await s.bind(source.definitionId); const job = await s.job({}, false);
    const formId = await s.materialize(job); const task = (await s.items(formId))[0];
    await s.t.run(ctx => ctx.db.patch(task._id, { completed: true, note: "Private historical worker note" }));
    await s.bind(null);
    await s.t.run(ctx => ctx.db.insert("ownerConnections", { companyAId: s.company, companyBId: s.foreign, status: "active", createdAt: 1 }));
    const shared = await s.t.mutation(api.mutations.partners.shareJob, { ...s.auth(), jobId: job, toCompanyId: s.foreign, sharePackage: false });
    const copied = await s.captured(shared.copiedJobId);
    expect(copied?.sections[0].tasks[0].label).toBe("Original requirement");
    expect(JSON.stringify(copied)).not.toContain("Private historical worker note");
    expect(await s.captured(job)).toBeNull();
  });
  it("copies frozen requirements without private catalog provenance and preserves them through acceptance", async () => {
    const s = await setup(); const source = await s.create(); await s.bind(source.definitionId); const job = await s.job();
    await s.t.run(ctx => ctx.db.insert("ownerConnections", { companyAId: s.company, companyBId: s.foreign, status: "active", createdAt: 1 }));
    const shared = await s.t.mutation(api.mutations.partners.shareJob, { ...s.auth(), jobId: job, toCompanyId: s.foreign, sharePackage: false });
    const transferred = await s.captured(shared.copiedJobId); expect(transferred?.snapshot.source).toBe("shared");
    const refreshPreview = await s.t.query(api.jobRequirements.previewRefresh, { ...s.auth("foreign"), jobId: shared.copiedJobId, refreshMinute: 1 });
    expect(refreshPreview).toEqual({ reason: "shared", applicable: null, differs: false });
    expect(transferred?.snapshot.definitionId).toBeUndefined(); expect(transferred?.snapshot.revisionId).toBeUndefined();
    expect(JSON.stringify(transferred)).not.toContain("Private company catalog name");
    expect(transferred?.sections).toEqual((await s.captured(job))?.sections);
    await expect(s.materialize(shared.copiedJobId)).rejects.toThrow("accept");
    await s.t.mutation(api.mutations.partners.acceptSharedJob, { ...s.auth("foreign"), sharedJobId: shared.sharedJobId });
    const form = await s.materialize(shared.copiedJobId); expect((await s.items(form))[0].photoRequired).toBe(true);
    await expect(s.t.query(api.queries.checklistDefinitions.get, { ...s.auth("foreign"), definitionId: source.definitionId })).rejects.toThrow();
    await expect(s.refresh(shared.copiedJobId, "foreign")).rejects.toThrow("Transferred");
  });
  it("preserves duplicate section identities and independent required photos in transferred Fast Mode", async () => {
    const s = await setup(); const value = content(); value.sections.push({ ...value.sections[0], tasks: [{ ...value.sections[0].tasks[0], label: "Second task" }] });
    const source = await s.create(value); await s.bind(source.definitionId); const job = await s.job();
    await s.t.run(ctx => ctx.db.insert("ownerConnections", { companyAId: s.company, companyBId: s.foreign, status: "active", createdAt: 1 }));
    const shared = await s.t.mutation(api.mutations.partners.shareJob, { ...s.auth(), jobId: job, toCompanyId: s.foreign, sharePackage: false });
    await s.t.mutation(api.mutations.partners.acceptSharedJob, { ...s.auth("foreign"), sharedJobId: shared.sharedJobId });
    await s.t.run(async ctx => {
      await ctx.db.patch(s.users.worker, { companyId: s.foreign });
      await ctx.db.insert("workerProfiles", { companyId: s.foreign, userId: s.users.worker, workerType: "contractor_1099", workerStatus: "active", primaryRole: "cleaner", eligibleRoles: ["cleaner"], onboardingStatus: "complete", jobEligibilityStatus: "eligible", fastModeEligible: true, createdAt: 1, updatedAt: 1 });
      await ctx.db.patch(shared.copiedJobId, { cleanerIds: [s.users.worker], status: "confirmed" });
    });
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.auth("worker"), jobId: shared.copiedJobId });
    const formId = await s.materialize(shared.copiedJobId); const tasks = await s.items(formId);
    await expect(s.t.mutation(api.mutations.forms.confirmSection, { ...s.auth("worker"), formId, section: "Work" })).rejects.toThrow("Refresh");
    await s.t.mutation(api.mutations.forms.confirmSection, { ...s.auth("worker"), formId, section: "Work", sectionKey: tasks[0].sectionKey });
    const after = await s.items(formId); expect(after[0].completed).toBe(true); expect(after[1].completed).toBe(false);
    await expect(s.t.mutation(api.mutations.forms.submit, { ...s.auth("worker"), formId, performedWorkerIds: [s.users.worker] })).rejects.toThrow(/photo/i);
  });
});

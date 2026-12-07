import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import schema from "../../schema";
import type { Id } from "../../_generated/dataModel";
import type { ChecklistEdit } from "../checklistDefinitionModel";
import { CHECKLIST_LIMITS, validateChecklistEdit } from "../checklistDefinitionValidation";
import { CHECKLIST_STARTERS } from "../checklistStarters";
import { getFormTemplate, FORM_TEMPLATE, COMMERCIAL_FORM_TEMPLATE, MAINTENANCE_FORM_TEMPLATE,
  MOVE_IN_OUT_FORM_TEMPLATE, POST_CONSTRUCTION_FORM_TEMPLATE } from "../constants";
import { ensureJobExecutionForm } from "../jobExecutionForm";

const modules = import.meta.glob("../../**/*.ts");
const mutation = (name: string) => makeFunctionReference<"mutation">(`mutations/checklistDefinitions:${name}`);
const query = (name: string) => makeFunctionReference<"query">(`queries/checklistDefinitions:${name}`);
const page = { numItems: 10, cursor: null };

function content(): ChecklistEdit {
  return {
    name: "Office standards", purpose: "execution",
    applicability: { jobTypes: ["standard"], propertyTypes: ["office"], variantKey: "routine" },
    sections: ["Kitchen", "Restroom"].map(label => ({ key: null, label, tasks: [
      { key: null, label: "Wipe surfaces", completionRequired: true, photoRequired: false, notesAllowed: true },
      { key: null, label: "Wipe surfaces", completionRequired: false, photoRequired: true, notesAllowed: false },
    ] })),
  };
}
async function setup() {
  const t = convexTest(schema, modules);
  const seed = await t.run(async ctx => {
    const companyA = await ctx.db.insert("companies", { name: "A", timezone: "America/New_York", subscriptionStatus: "active" });
    const companyB = await ctx.db.insert("companies", { name: "B", timezone: "America/New_York", subscriptionStatus: "active" });
    const auth: Record<string, { sessionToken: string }> = {};
    const users: Record<string, Id<"users">> = {};
    for (const [name, role, permitted] of [
      ["owner", "owner", false], ["foreign", "owner", false], ["manager", "manager", true],
      ["managerNo", "manager", false], ["worker", "cleaner", false], ["maintenance", "maintenance", false], ["affiliate", "affiliate", false],
    ] as const) {
      const userId = await ctx.db.insert("users", { companyId: name === "foreign" ? companyB : companyA,
        name, email: `${name}@checklist.test`, passwordHash: "unused", role, status: "active", canManageBusinessConfiguration: permitted });
      const token = `checklist-session-${name}`;
      const now = Date.now();
      await ctx.db.insert("authSessions", { principalType: "staff", userId,
        tokenHash: createHash("sha256").update(token + process.env.TOKEN_PEPPER).digest("hex"), version: 1,
        createdAt: now, lastUsedAt: now, expiresAt: now + 3600000, idleExpiresAt: now + 3600000 });
      auth[name] = { sessionToken: token };
      users[name] = userId;
    }
    const clientId = await ctx.db.insert("clientUsers", { email: "client@checklist.test", passwordHash: "unused", displayName: "Client", status: "active", createdAt: 1, updatedAt: 1 });
    const now = Date.now();
    auth.client = { sessionToken: "checklist-client-session" };
    await ctx.db.insert("authSessions", { principalType: "client", clientUserId: clientId,
      tokenHash: createHash("sha256").update(auth.client.sessionToken + process.env.TOKEN_PEPPER).digest("hex"), version: 1,
      createdAt: now, lastUsedAt: now, expiresAt: now + 3600000, idleExpiresAt: now + 3600000 });
    return { companyA, companyB, auth, users };
  });
  const create = (auth = seed.auth.owner, value = content()) => t.mutation(mutation("create"), { ...auth, content: value });
  const get = (definitionId: string, auth = seed.auth.owner) => t.query(query("get"), { ...auth, definitionId });
  return { t, ...seed, create, get };
}

describe("versioned checklist configuration authorization", () => {
  it("permits owners and delegated managers, recording the actual actor", async () => {
    const s = await setup();
    for (const name of ["owner", "manager"] as const) {
      const result = await s.create(s.auth[name]);
      const current = await s.get(result.definitionId, s.auth[name]);
      expect(current.definition).toMatchObject({ companyId: s.companyA, createdByUserId: s.users[name], state: "active", currentRevisionId: result.revisionId });
      expect(current.revision).toMatchObject({ number: 1, createdByUserId: s.users[name], definitionId: result.definitionId, companyId: s.companyA });
    }
  });

  it.each(["managerNo", "worker", "maintenance", "affiliate", "client"])("denies %s across the entire configuration API", async name => {
    const s = await setup(); const initial = await s.create(); const auth = s.auth[name];
    const writes = [
      ["create", { content: content() }],
      ["publishRevision", { definitionId: initial.definitionId, expectedRevisionId: initial.revisionId, content: content() }],
      ["duplicate", { sourceDefinitionId: initial.definitionId, sourceRevisionId: initial.revisionId, name: "Copy" }],
      ["archive", { definitionId: initial.definitionId }], ["restore", { definitionId: initial.definitionId }],
      ["activateStarter", { starterKey: CHECKLIST_STARTERS[0].key }],
      ["setDefault", { definitionId: initial.definitionId, jobType: "standard", propertyType: "office" }],
    ] as const;
    for (const [method, args] of writes) await expect(s.t.mutation(mutation(method), { ...auth, ...args })).rejects.toThrow();
    for (const [method, args] of [
      ["list", { paginationOpts: page }], ["get", { definitionId: initial.definitionId }],
      ["getRevision", { definitionId: initial.definitionId, revisionId: initial.revisionId }],
      ["listRevisions", { definitionId: initial.definitionId, paginationOpts: page }], ["listStarters", {}],
      ["listDefaults", {}], ["starterCopies", {}],
      ["defaultCandidates", { jobType: "standard", propertyType: "office", search: "", paginationOpts: page }],
    ] as const) await expect(s.t.query(query(method), { ...auth, ...args })).rejects.toThrow();
  });

  it("rejects forged, expired, revoked, inactive and mismatched sessions and revoked delegation", async () => {
    const s = await setup();
    await expect(s.create({ sessionToken: "forged" })).rejects.toThrow("verified session");
    await expect(s.t.mutation(mutation("create"), { ...s.auth.owner, userId: s.users.foreign, content: content() })).rejects.toThrow("does not match");
    await s.t.run(ctx => ctx.db.patch(s.users.manager, { canManageBusinessConfiguration: false }));
    await expect(s.create(s.auth.manager)).rejects.toThrow("permission");
    for (const name of ["owner", "foreign"] as const) {
      await s.t.run(async ctx => {
        const session = await ctx.db.query("authSessions").withIndex("by_tokenHash", q => q.eq("tokenHash", createHash("sha256").update(s.auth[name].sessionToken + process.env.TOKEN_PEPPER).digest("hex"))).unique();
        await ctx.db.patch(session!._id, name === "owner" ? { expiresAt: 1 } : { revokedAt: Date.now() });
      });
      await expect(s.create(s.auth[name])).rejects.toThrow("verified session");
    }
    await s.t.run(ctx => ctx.db.patch(s.users.manager, { status: "inactive", canManageBusinessConfiguration: true }));
    await expect(s.create(s.auth.manager)).rejects.toThrow("verified session");
  });

  it("rejects cross-company reads, writes, source provenance and mismatched parent revisions", async () => {
    const s = await setup(); const a = await s.create(); const b = await s.create(s.auth.foreign);
    await expect(s.get(a.definitionId, s.auth.foreign)).rejects.toThrow("access denied");
    for (const method of ["getRevision", "listRevisions"]) await expect(s.t.query(query(method), {
      ...s.auth.foreign, definitionId: a.definitionId, ...(method === "getRevision" ? { revisionId: a.revisionId } : { paginationOpts: page }),
    })).rejects.toThrow("access denied");
    for (const method of ["archive", "restore"]) await expect(s.t.mutation(mutation(method), { ...s.auth.foreign, definitionId: a.definitionId })).rejects.toThrow("access denied");
    await expect(s.t.mutation(mutation("publishRevision"), { ...s.auth.foreign, definitionId: a.definitionId, expectedRevisionId: a.revisionId, content: content() })).rejects.toThrow("access denied");
    for (const args of [
      { sourceDefinitionId: a.definitionId, sourceRevisionId: a.revisionId },
      { sourceDefinitionId: b.definitionId, sourceRevisionId: a.revisionId },
    ]) await expect(s.t.mutation(mutation("duplicate"), { ...s.auth.foreign, ...args, name: "Bad copy" })).rejects.toThrow("access denied");
    await expect(s.t.query(query("getRevision"), { ...s.auth.owner, definitionId: a.definitionId, revisionId: b.revisionId })).rejects.toThrow("access denied");
    await expect(s.t.mutation(mutation("create"), { ...s.auth.owner, content: content(), source: { definitionId: b.definitionId, revisionId: b.revisionId } })).rejects.toThrow();
    const other = await s.create();
    await expect(s.t.mutation(mutation("duplicate"), { ...s.auth.owner, sourceDefinitionId: a.definitionId, sourceRevisionId: other.revisionId, name: "Bad parent" })).rejects.toThrow("access denied");
    const list = await s.t.query(query("list"), { ...s.auth.foreign, paginationOpts: page });
    expect(list.page.map((row: { _id: string }) => row._id)).toEqual([b.definitionId]);
  });
});

describe("checklist identity, revisions and archive semantics", () => {
  it("preserves identity across renames, reorder, moves and policy edits, and retains historical content", async () => {
    const s = await setup(); const first = await s.create(); const before = await s.get(first.definitionId);
    const old = structuredClone(before.revision);
    const edit = structuredClone(before.revision);
    edit.name = "Updated";
    edit.sections.reverse(); edit.sections[0].label = "Renamed section";
    edit.sections[0].tasks.reverse(); edit.sections[0].tasks[0].label = "Renamed task";
    edit.sections[1].tasks.push(edit.sections[0].tasks.pop()!);
    Object.assign(edit.sections[0].tasks[0], { instructions: "Use approved supplies", completionRequired: true, photoRequired: true, notesAllowed: true });
    // Only content fields belong to the publish API.
    const nextContent = { name: edit.name, purpose: edit.purpose, applicability: edit.applicability, sections: edit.sections };
    const next = await s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: first.revisionId, content: nextContent });
    const current = await s.get(first.definitionId);
    expect(current.revision).toMatchObject({ number: 2, parentRevisionId: first.revisionId, name: "Updated" });
    expect(current.revision.sections[0].key).toBe(old.sections[1].key);
    expect(current.revision.sections[0].tasks[0]).toMatchObject({ key: old.sections[1].tasks[1].key, instructions: "Use approved supplies", photoRequired: true });
    expect(current.revision.sections[1].tasks[2].key).toBe(old.sections[1].tasks[0].key);
    expect(next.revisionId).not.toBe(first.revisionId);
    expect(await s.t.query(query("getRevision"), { ...s.auth.owner, definitionId: first.definitionId, revisionId: first.revisionId })).toEqual(old);
    expect(old.sections[0].tasks[0].label).toBe(old.sections[0].tasks[1].label);
    expect(old.sections[0].tasks[0].key).not.toBe(old.sections[0].tasks[1].key);
  });

  it("creates fresh keys, rejects invented/reused/duplicate keys, and preserves removed tasks in history", async () => {
    const s = await setup(); const first = await s.create(); const before = await s.get(first.definitionId);
    const edit = { ...content(), sections: structuredClone(before.revision.sections) };
    const removed = edit.sections[0].tasks.pop()!;
    edit.sections[0].tasks.push({ ...content().sections[0].tasks[0] });
    edit.sections.push({ key: null, label: "New section", tasks: [content().sections[0].tasks[0]] });
    const next = await s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: first.revisionId, content: edit });
    const after = await s.get(first.definitionId);
    expect(after.revision.sections[0].tasks[1].key).not.toBe(removed.key);
    const bad = { ...content(), sections: structuredClone(after.revision.sections) };
    for (const key of [removed.key, "invented-key", bad.sections[0].tasks[0].key, bad.sections[0].key]) {
      bad.sections[0].tasks[1].key = key;
      await expect(s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: next.revisionId, content: bad })).rejects.toThrow();
    }
    const historical = await s.t.query(query("getRevision"), { ...s.auth.owner, definitionId: first.definitionId, revisionId: first.revisionId });
    expect(historical.sections[0].tasks).toContainEqual(removed);
    expect((await s.get(first.definitionId)).revision.number).toBe(2);
  });

  it("makes independent historical copies with validated provenance and new keys", async () => {
    const s = await setup(); const first = await s.create(); const before = await s.get(first.definitionId);
    const duplicate = await s.t.mutation(mutation("duplicate"), { ...s.auth.manager, sourceDefinitionId: first.definitionId, sourceRevisionId: first.revisionId, name: "Independent" });
    const copy = await s.get(duplicate.definitionId);
    expect(copy.definition).toMatchObject({ source: { definitionId: first.definitionId, revisionId: first.revisionId }, createdByUserId: s.users.manager });
    expect(copy.definition.starter).toBeUndefined();
    expect(copy.revision.sections[0].key).not.toBe(before.revision.sections[0].key);
    expect(copy.revision.sections[0].tasks[0].key).not.toBe(before.revision.sections[0].tasks[0].key);
    await s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: first.revisionId, content: { ...content(), name: "Original changed" } });
    expect(await s.get(duplicate.definitionId)).toEqual(copy);
  });

  it("rejects stale and competing publishes without inserting an orphan revision", async () => {
    const s = await setup(); const first = await s.create();
    const request = { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: first.revisionId, content: content() };
    const results = await Promise.allSettled([s.t.mutation(mutation("publishRevision"), request), s.t.mutation(mutation("publishRevision"), request)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    await expect(s.t.mutation(mutation("publishRevision"), request)).rejects.toThrow("revision changed");
    const revisions = await s.t.query(query("listRevisions"), { ...s.auth.owner, definitionId: first.definitionId, paginationOpts: page });
    expect(revisions.page.map((row: { number: number }) => row.number)).toEqual([2, 1]);
  });

  it("archives availability, keeps history readable, restores without creating a revision, and paginates", async () => {
    const s = await setup(); const first = await s.create(); const second = await s.create();
    await s.t.mutation(mutation("archive"), { ...s.auth.manager, definitionId: first.definitionId });
    await s.t.mutation(mutation("archive"), { ...s.auth.manager, definitionId: first.definitionId });
    expect((await s.get(first.definitionId)).definition).toMatchObject({ state: "archived", archivedByUserId: s.users.manager });
    await expect(s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: first.revisionId, content: content() })).rejects.toThrow("Restore");
    expect((await s.t.query(query("getRevision"), { ...s.auth.owner, definitionId: first.definitionId, revisionId: first.revisionId })).number).toBe(1);
    const active = await s.t.query(query("list"), { ...s.auth.owner, state: "active", paginationOpts: page });
    expect(active.page.map((row: { _id: string }) => row._id)).toEqual([second.definitionId]);
    const archived = await s.t.query(query("list"), { ...s.auth.owner, state: "archived", paginationOpts: page });
    expect(archived.page).toHaveLength(1);
    await s.t.mutation(mutation("restore"), { ...s.auth.owner, definitionId: first.definitionId });
    const restored = await s.get(first.definitionId);
    expect(restored.definition.state).toBe("active"); expect(restored.definition.archivedAt).toBeUndefined();
    expect(restored.revision._id).toBe(first.revisionId);
    const one = await s.t.query(query("list"), { ...s.auth.owner, paginationOpts: { numItems: 1, cursor: null } });
    const two = await s.t.query(query("list"), { ...s.auth.owner, paginationOpts: { numItems: 1, cursor: one.continueCursor } });
    expect(one.page[0]._id).not.toBe(two.page[0]._id);
    await expect(s.t.query(query("list"), { ...s.auth.owner, paginationOpts: { numItems: 101, cursor: null } })).rejects.toThrow("1–100");
  });
});

describe("starter activation", () => {
  it("is concurrent/retry safe, independent per company and never overwrites customized/archived copies", async () => {
    const s = await setup(); const starterKey = CHECKLIST_STARTERS[0].key;
    const activate = (auth = s.auth.owner) => s.t.mutation(mutation("activateStarter"), { ...auth, starterKey });
    const [a, retry] = await Promise.all([activate(), activate()]);
    expect(retry).toEqual(a);
    const b = await activate(s.auth.foreign);
    expect(b.definitionId).not.toBe(a.definitionId);
    const original = await s.get(a.definitionId); const foreign = await s.get(b.definitionId, s.auth.foreign);
    expect(original.definition.starter).toEqual({ key: starterKey, version: 1 });
    expect(original.revision.sections[0].tasks[0].key).not.toBe(foreign.revision.sections[0].tasks[0].key);
    const next = await s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: a.definitionId, expectedRevisionId: a.revisionId, content: { ...content(), name: "Customized" } });
    expect(await activate()).toEqual(next);
    expect((await s.get(a.definitionId)).revision.name).toBe("Customized");
    await s.t.mutation(mutation("archive"), { ...s.auth.owner, definitionId: a.definitionId });
    expect(await activate()).toEqual(next);
    expect((await s.get(a.definitionId)).definition.state).toBe("archived");
    const rows = await s.t.query(query("list"), { ...s.auth.owner, paginationOpts: page });
    expect(rows.page).toHaveLength(1);
    await expect(s.t.mutation(mutation("activateStarter"), { ...s.auth.owner, starterKey: "fabricated-deep-clean" })).rejects.toThrow("Unknown");
    const available = await s.t.query(query("listStarters"), s.auth.owner);
    expect(available.map((item: { key: string }) => item.key)).toEqual(CHECKLIST_STARTERS.map(item => item.key));
  });
});

describe("definition validation and execution compatibility", () => {
  it("validates service applicability, labels, policies, keys and content limits", () => {
    const valid = content();
    for (const edit of [
      { ...valid, name: " " }, { ...valid, name: "x".repeat(201) }, { ...valid, sections: [] },
      { ...valid, sections: [{ ...valid.sections[0], tasks: [] }] },
      { ...valid, applicability: { jobTypes: [], propertyTypes: ["office"] } },
      { ...valid, applicability: { jobTypes: ["standard", "standard"], propertyTypes: ["office"] } },
      { ...valid, applicability: { jobTypes: ["fake"], propertyTypes: ["office"] } },
      { ...valid, applicability: { jobTypes: ["standard"], propertyTypes: ["fake"] } },
      { ...valid, applicability: { ...valid.applicability, variantKey: "Invalid variant" } },
      { ...valid, purpose: "fake" },
      { ...valid, sections: [{ ...valid.sections[0], tasks: [{ ...valid.sections[0].tasks[0], instructions: "x".repeat(4001) }] }] },
      { ...valid, sections: [{ ...valid.sections[0], tasks: [{ ...valid.sections[0].tasks[0], photoRequired: "yes" }] }] },
      { ...valid, sections: Array.from({ length: 201 }, () => valid.sections[0]) },
      { ...valid, sections: [{ ...valid.sections[0], tasks: Array.from({ length: 2001 }, () => valid.sections[0].tasks[0]) }] },
    ]) expect(() => validateChecklistEdit(edit as ChecklistEdit)).toThrow();
    const large = { ...valid, sections: [{ key: null, label: "Commercial floor", tasks: Array.from({ length: 1000 }, () => valid.sections[0].tasks[0]) }] };
    expect(validateChecklistEdit(large).sections[0].tasks).toHaveLength(1000);
    const oversized = { ...valid, sections: [{ key: null, label: "Many instructions", tasks: Array.from({ length: 200 }, () => ({ ...valid.sections[0].tasks[0], instructions: "界".repeat(2000) })) }] };
    expect(() => validateChecklistEdit(oversized)).toThrow("512 KiB");
    expect(CHECKLIST_LIMITS.tasks).toBe(2000);
  });

  it("keeps all existing fallback selections and accurately reuses only scoped starter content", () => {
    for (const type of ["residential", "vacation_rental"]) for (const job of ["standard", "deep_clean", "turnover"]) expect(getFormTemplate(job, type)).toBe(FORM_TEMPLATE);
    for (const type of ["commercial", "office"]) {
      expect(getFormTemplate("standard", type)).toBe(COMMERCIAL_FORM_TEMPLATE);
      expect(getFormTemplate("deep_clean", type)).toBe(COMMERCIAL_FORM_TEMPLATE);
      expect(getFormTemplate("turnover", type)).toBe(FORM_TEMPLATE);
    }
    expect(getFormTemplate("maintenance", "office")).toBe(MAINTENANCE_FORM_TEMPLATE);
    expect(getFormTemplate("move_in_out")).toBe(MOVE_IN_OUT_FORM_TEMPLATE);
    expect(getFormTemplate("post_construction")).toBe(POST_CONSTRUCTION_FORM_TEMPLATE);
    expect(getFormTemplate("standard")).toBe(FORM_TEMPLATE);
    for (const starter of CHECKLIST_STARTERS) {
      const actual = getFormTemplate(starter.content.applicability.jobTypes[0], starter.content.applicability.propertyTypes[0]);
      expect(starter.content.sections.map(section => ({ section: section.label, items: section.tasks.map(task => task.label) }))).toEqual(actual);
    }
  });

  it("leaves existing forms, progress, evidence and jobs unchanged through every configuration mutation", async () => {
    const s = await setup();
    const jobId = await s.t.run(ctx => ctx.db.insert("jobs", { companyId: s.companyA, cleanerIds: [s.users.worker], type: "standard", status: "in_progress", scheduledDate: "2030-01-01", durationMinutes: 60, reworkCount: 0 }));
    const formId = await s.t.run(async ctx => ensureJobExecutionForm(ctx, (await ctx.db.get(jobId))!, s.users.worker));
    await s.t.run(async ctx => {
      const task = await ctx.db.query("formItems").withIndex("by_formId", q => q.eq("formId", formId)).first();
      await ctx.db.patch(task!._id, { completed: true, note: "Historical note", completionConfirmation: { method: "individual", confirmedById: s.users.worker, confirmedAt: 123 } });
    });
    const state = () => s.t.run(async ctx => ({ job: await ctx.db.get(jobId), form: await ctx.db.get(formId), items: await ctx.db.query("formItems").withIndex("by_formId", q => q.eq("formId", formId)).collect() }));
    const before = await state();
    const first = await s.create();
    await s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: first.definitionId, expectedRevisionId: first.revisionId, content: content() });
    await s.t.mutation(mutation("duplicate"), { ...s.auth.owner, sourceDefinitionId: first.definitionId, sourceRevisionId: first.revisionId, name: "Copy" });
    await s.t.mutation(mutation("archive"), { ...s.auth.owner, definitionId: first.definitionId });
    await s.t.mutation(mutation("restore"), { ...s.auth.owner, definitionId: first.definitionId });
    await s.t.mutation(mutation("activateStarter"), { ...s.auth.owner, starterKey: CHECKLIST_STARTERS[0].key });
    expect(await state()).toEqual(before);
    expect(await s.t.run(async ctx => ensureJobExecutionForm(ctx, (await ctx.db.get(jobId))!, s.users.worker))).toBe(formId);
    expect(await state()).toEqual(before);
  });

  it("rejects invalid API payloads atomically without creating definitions or revisions", async () => {
    const s = await setup();
    await expect(s.create(s.auth.owner, { ...content(), name: " " })).rejects.toThrow("labels");
    await expect(s.create(s.auth.owner, { ...content(), sections: [{ ...content().sections[0], key: "caller-invented" }] })).rejects.toThrow("new elements");
    const initial = await s.t.query(query("list"), { ...s.auth.owner, paginationOpts: page });
    expect(initial.page).toHaveLength(0);
    expect(await s.t.run(ctx => ctx.db.query("checklistRevisions").take(1))).toHaveLength(0);
    const created = await s.create();
    const invalid = { ...content(), applicability: { jobTypes: ["unsupported"], propertyTypes: ["office"] } };
    await expect(s.t.mutation(mutation("publishRevision"), { ...s.auth.owner, definitionId: created.definitionId, expectedRevisionId: created.revisionId, content: invalid })).rejects.toThrow();
    expect((await s.get(created.definitionId)).revision.number).toBe(1);
    expect((await s.t.query(query("listRevisions"), { ...s.auth.owner, definitionId: created.definitionId, paginationOpts: page })).page).toHaveLength(1);
  });
});

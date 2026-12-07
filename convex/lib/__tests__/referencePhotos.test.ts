import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { REFERENCE_LIMITS } from "../referencePhotoModel";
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

type S = Awaited<ReturnType<typeof setup>>;
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=", "base64"));
async function staged(s: S, actor = "owner") {
  const issued = await s.t.mutation(api.referencePhotos.begin, { ...s.auth(actor), mimeType: "image/png" });
  const storageId = await s.t.run(async ctx => {
    const id = await ctx.storage.store(new Blob([png], { type: issued.contentType }));
    // convex-test normalizes parameters; actual upload metadata preserves the nonce.
    await ctx.db.patch(id, { contentType: issued.contentType }); return id;
  });
  const args = { ...s.auth(actor), assetId: issued.assetId, intentId: issued.intentId, storageId };
  await s.t.mutation(api.referencePhotos.finish, args); return { ...issued, storageId, args };
}
function withRefs(ids: Id<"referencePhotoAssets">[]): ChecklistEdit {
  const value = content(); value.sections[0].tasks[0].referencePhotoIds = ids; return value;
}
const urls = (s: S, assetIds: Id<"referencePhotoAssets">[], actor = "owner", context: { kind: "configuration"; revisionId?: Id<"checklistRevisions"> } | { kind: "job"; jobId: Id<"jobs"> } | { kind: "form"; formId: Id<"forms"> } = { kind: "configuration" }) =>
  s.t.query(api.referencePhotos.urls, { ...s.auth(actor), context, assetIds });
const revision = async (s: S, definitionId: Id<"checklistDefinitions">) => (await s.t.query(api.queries.checklistDefinitions.get, { ...s.auth(), definitionId })).revision;
const publish = (s: S, definitionId: Id<"checklistDefinitions">, value: ChecklistEdit, expectedRevisionId: Id<"checklistRevisions">) =>
  s.t.mutation(api.mutations.checklistDefinitions.publishRevision, { ...s.auth(), definitionId, expectedRevisionId, content: { name: value.name, purpose: value.purpose, applicability: value.applicability, sections: value.sections } });

describe("reference uploads and lifecycle", () => {
  it.each(["owner", "manager"])("stages %s uploads without activating requirements, then publishes immutable bytes", async actor => {
    const s = await setup(), asset = await staged(s, actor);
    expect(await s.t.run(ctx => ctx.db.query("checklistDefinitions").collect())).toEqual([]);
    expect((await urls(s, [asset.assetId], actor))[0].url).toBeTruthy();
    if (actor === "manager") await expect(urls(s, [asset.assetId])).rejects.toThrow("included");
    const created = await s.t.mutation(api.mutations.checklistDefinitions.create, { ...s.auth(actor), content: withRefs([asset.assetId]) });
    expect((await revision(s, created.definitionId)).sections[0].tasks[0].referencePhotoIds).toEqual([asset.assetId]);
    expect((await s.t.run(ctx => ctx.db.get(asset.assetId)))?.state).toBe("published");
    expect((await urls(s, [asset.assetId], "manager", { kind: "configuration", revisionId: created.revisionId }))[0].url).toBeTruthy();
    expect(await s.t.mutation(api.referencePhotos.finish, asset.args)).toBe(asset.assetId);
    const other = await s.t.run(ctx => ctx.storage.store(new Blob([png])));
    await expect(s.t.mutation(api.referencePhotos.finish, { ...asset.args, storageId: other })).rejects.toThrow("cannot be replaced");
  });
  it.each(["worker", "limited"])("denies %s upload/configuration reads", async actor => {
    const s = await setup();
    await expect(s.t.mutation(api.referencePhotos.begin, { ...s.auth(actor), mimeType: "image/png" })).rejects.toThrow();
    await expect(urls(s, [], actor)).rejects.toThrow();
  });
  it("checks operational subscription restrictions", async () => {
    const s = await setup(), asset = await staged(s);
    await s.t.run(ctx => ctx.db.patch(s.company, { subscriptionStatus: "expired" }));
    await expect(s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/png" })).rejects.toThrow();
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    try { await expect(s.t.mutation(api.referencePhotos.finish, asset.args)).rejects.toThrow(); } finally { vi.unstubAllEnvs(); }
  });
  it("rejects foreign and other uploader assets, arbitrary storage, swapped intents and purpose", async () => {
    const s = await setup(), foreign = await staged(s, "foreign"), manager = await staged(s, "manager");
    await expect(s.create(withRefs([foreign.assetId]))).rejects.toThrow("Reference");
    await expect(s.create(withRefs([manager.assetId]))).rejects.toThrow("Reference");
    await expect(urls(s, [foreign.assetId])).rejects.toThrow("included");
    const first = await s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/png" });
    const second = await s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/png" });
    const storageId = await s.t.run(ctx => ctx.storage.store(new Blob([png], { type: "image/png" })));
    const args = { ...s.auth(), assetId: first.assetId, intentId: first.intentId, storageId };
    await expect(s.t.mutation(api.referencePhotos.finish, args)).rejects.toThrow("bound");
    await expect(s.t.mutation(api.referencePhotos.finish, { ...args, intentId: second.intentId })).rejects.toThrow("unavailable");
    await expect(s.t.mutation(api.referencePhotos.finish, { ...foreign.args, ...s.auth() })).rejects.toThrow("unavailable");
    await s.t.run(async ctx => { await ctx.db.patch(storageId, { contentType: first.contentType }); await ctx.db.patch(first.intentId, { targetKey: "formPhoto:unrelated" }); });
    await expect(s.t.mutation(api.referencePhotos.finish, args)).rejects.toThrow("unavailable");
    await expect(s.t.mutation(api.attachmentUploads.begin, { ...s.auth(), target: { kind: "checklistReference", assetId: first.assetId }, mimeType: "image/png" })).rejects.toThrow();
  });
  it.each([0, REFERENCE_LIMITS.bytes + 1])("rejects actual storage size %s", async size => {
    const s = await setup(), asset = await s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/png" });
    const storageId = await s.t.run(async ctx => { const id = await ctx.storage.store(new Blob([png])); await ctx.db.patch(id, { contentType: asset.contentType, size }); return id; });
    await expect(s.t.mutation(api.referencePhotos.finish, { ...s.auth(), assetId: asset.assetId, intentId: asset.intentId, storageId })).rejects.toThrow("bound");
  });
  it("bounds formats, task/checklist associations and hourly reservations; failed saves retain staged bytes", async () => {
    const s = await setup();
    for (const mimeType of ["image/svg+xml", "application/pdf", "image/gif"]) await expect(s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType })).rejects.toThrow();
    const asset = await staged(s);
    await expect(s.create(withRefs(Array(5).fill(asset.assetId)))).rejects.toThrow("reference");
    await expect(s.create(withRefs([asset.assetId, asset.assetId]))).rejects.toThrow("reference");
    const many = withRefs([asset.assetId]); many.sections[0].tasks = Array.from({ length: 101 }, () => ({ ...many.sections[0].tasks[0] }));
    await expect(s.create(many)).rejects.toThrow("association limit");
    await s.t.run(async ctx => { for (let i = 0; i < 39; i++) await ctx.db.insert("referencePhotoAssets", { companyId: s.company, createdByUserId: s.users.owner, createdAt: Date.now(), state: "pending" }); });
    await expect(s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/png" })).rejects.toThrow("limit");
    expect((await s.t.run(ctx => ctx.db.get(asset.assetId)))?.state).toBe("staged");
    expect(await s.t.run(ctx => ctx.db.system.get("_storage", asset.storageId))).not.toBeNull();
  });
});

describe("reference revisions and captures", () => {
  it("preserves copies, ordering, omitted old-client fields and historical bytes, while explicit [] removes", async () => {
    const s = await setup(), a = await staged(s), b = await staged(s);
    const created = await s.create(withRefs([a.assetId, b.assetId])), original = await revision(s, created.definitionId);
    const copy = await s.t.mutation(api.mutations.checklistDefinitions.duplicate, { ...s.auth(), sourceDefinitionId: created.definitionId, sourceRevisionId: original._id, name: "Copy" });
    const copied = await revision(s, copy.definitionId);
    expect(copied.sections[0].key).not.toBe(original.sections[0].key);
    expect(copied.sections[0].tasks[0].referencePhotoIds).toEqual([a.assetId, b.assetId]);
    const next = structuredClone(original); next.sections[0].tasks[0].referencePhotoIds = [b.assetId, a.assetId];
    await publish(s, created.definitionId, next, original._id);
    await expect(publish(s, created.definitionId, { ...original, name: "Stale" }, original._id)).rejects.toThrow("revision changed");
    const current = await revision(s, created.definitionId), oldClient = structuredClone(current); delete oldClient.sections[0].tasks[0].referencePhotoIds;
    await publish(s, created.definitionId, oldClient, current._id);
    const retained = await revision(s, created.definitionId);
    expect(retained.sections[0].tasks[0].referencePhotoIds).toEqual([b.assetId, a.assetId]);
    retained.sections[0].tasks[0].referencePhotoIds = []; await publish(s, created.definitionId, retained, retained._id);
    expect((await revision(s, created.definitionId)).sections[0].tasks[0].referencePhotoIds).toBeUndefined();
    expect((await revision(s, copy.definitionId)).sections).toEqual(copied.sections);
    expect((await s.t.run(ctx => ctx.db.get(original._id)))?.sections[0].tasks[0].referencePhotoIds).toEqual([a.assetId, b.assetId]);
    expect(await s.t.run(ctx => ctx.db.system.get("_storage", a.storageId))).not.toBeNull();
  });
  it("copies property associations independently and retains historical forms through reset/archive/rework", async () => {
    const s = await setup(), a = await staged(s), b = await staged(s);
    const created = await s.create(withRefs([a.assetId])); await s.bind(created.definitionId);
    const initial = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    await s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: initial.version, content: initial.content });
    const job = await s.job(), before = await s.captured(job), form = await s.materialize(job);
    const current = await s.t.query(api.propertyStandards.effective, s.propertyArgs()), edited = structuredClone(current.content);
    edited.sections[0].tasks[0].referencePhotoIds = [b.assetId];
    await s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: current.version, content: edited });
    expect((await s.captured(await s.job()))?.sections[0].tasks[0].referencePhotoIds).toEqual([b.assetId]);
    expect((await revision(s, created.definitionId)).sections[0].tasks[0].referencePhotoIds).toEqual([a.assetId]);
    const latest = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    await s.t.mutation(api.propertyStandards.reset, { ...s.propertyArgs(), expectedDefinitionId: latest.overrideDefinitionId!, expectedVersion: latest.version });
    await s.t.mutation(api.mutations.checklistDefinitions.archive, { ...s.auth(), definitionId: created.definitionId });
    expect(await s.captured(job)).toEqual(before);
    await s.t.run(ctx => ctx.db.patch(job, { reworkCount: 1, status: "rework_requested" }));
    expect(await s.materialize(job)).toBe(form); expect((await s.items(form))[0].referencePhotoIds).toEqual([a.assetId]);
    expect((await urls(s, [a.assetId], "owner", { kind: "form", formId: form }))[0].url).toBeTruthy();
  });
  it("detects reference-only changes and refreshes only against a current reviewed token", async () => {
    const s = await setup(), a = await staged(s), b = await staged(s), c = await staged(s);
    const created = await s.create(withRefs([a.assetId])); await s.bind(created.definitionId);
    const job = await s.job(), before = await s.captured(job);
    const first = await revision(s, created.definitionId); first.sections[0].tasks[0].referencePhotoIds = [b.assetId]; await publish(s, created.definitionId, first, first._id);
    const reviewed = await s.t.query(api.jobRequirements.previewRefresh, { ...s.auth(), jobId: job, refreshMinute: 1 }); expect(reviewed.differs).toBe(true);
    expect((await s.captured(job))?.sections[0].tasks[0].referencePhotoIds).toEqual([a.assetId]);
    const second = await revision(s, created.definitionId); second.sections[0].tasks[0].referencePhotoIds = [c.assetId]; await publish(s, created.definitionId, second, second._id);
    await expect(s.t.mutation(api.jobRequirements.refresh, { ...s.auth(), jobId: job, expectedSnapshotId: before!.snapshot._id, expectedApplicableVersion: reviewed.applicable!.version, requestId: "refs-stale-review" })).rejects.toThrow("changed");
    const fresh = await s.t.query(api.jobRequirements.previewRefresh, { ...s.auth(), jobId: job, refreshMinute: 1 });
    await s.t.mutation(api.jobRequirements.refresh, { ...s.auth(), jobId: job, expectedSnapshotId: before!.snapshot._id, expectedApplicableVersion: fresh.applicable!.version, requestId: "refs-fresh-review" });
    expect((await s.captured(job))?.sections[0].tasks[0].referencePhotoIds).toEqual([c.assetId]);
    expect(await s.t.run(ctx => ctx.db.get(before!.snapshot._id))).not.toBeNull();
    expect((await s.items(await s.materialize(job)))[0].referencePhotoIds).toEqual([c.assetId]);
  });
});


describe("reference context reads and execution", () => {
  it("requires current assignment, tenant and frozen membership", async () => {
    const s = await setup(), a = await staged(s), other = await staged(s);
    const definition = await s.create(withRefs([a.assetId])); await s.bind(definition.definitionId);
    const job = await s.job({ cleanerIds: [s.users.worker] }), form = await s.materialize(job);
    const context = { kind: "form" as const, formId: form };
    expect((await urls(s, [a.assetId], "worker", context))[0].url).toBeTruthy();
    await expect(urls(s, [other.assetId], "worker", context)).rejects.toThrow("not included");
    for (const actor of ["foreign", "limited"]) await expect(urls(s, [a.assetId], actor, context)).rejects.toThrow("denied");
    await s.t.run(ctx => ctx.db.patch(job, { cleanerIds: [] }));
    await expect(urls(s, [a.assetId], "worker", context)).rejects.toThrow("denied");
    expect((await urls(s, [a.assetId], "owner", { kind: "job", jobId: job }))[0].url).toBeTruthy();
  });
  it("transfers only frozen references through recipient job aliases, including onward sharing", async () => {
    const s = await setup(), a = await staged(s), unrelated = await staged(s);
    const definition = await s.create(withRefs([a.assetId])); await s.bind(definition.definitionId);
    const job = await s.job();
    await s.t.run(ctx => ctx.db.insert("ownerConnections", { companyAId: s.company, companyBId: s.foreign, status: "active", createdAt: 1 }));
    const shared = await s.t.mutation(api.mutations.partners.shareJob, { ...s.auth(), jobId: job, toCompanyId: s.foreign, sharePackage: false });
    const alias = (await s.captured(shared.copiedJobId))!.sections[0].tasks[0].referencePhotoIds![0];
    expect(alias).not.toBe(a.assetId); expect((await s.t.run(ctx => ctx.db.get(alias)))?.storageId).toBe(a.storageId);
    const context = { kind: "job" as const, jobId: shared.copiedJobId };
    await expect(urls(s, [alias], "foreign", context)).rejects.toThrow("accept");
    await s.t.mutation(api.mutations.partners.acceptSharedJob, { ...s.auth("foreign"), sharedJobId: shared.sharedJobId });
    expect((await urls(s, [alias], "foreign", context))[0].url).toBeTruthy();
    await expect(urls(s, [alias], "foreign")).rejects.toThrow("included");
    for (const id of [a.assetId, unrelated.assetId]) await expect(urls(s, [id], "foreign", context)).rejects.toThrow("not included");
    await expect(s.t.mutation(api.mutations.checklistDefinitions.create, { ...s.auth("foreign"), content: withRefs([alias]) })).rejects.toThrow("Reference");
    await s.t.mutation(api.mutations.checklistDefinitions.archive, { ...s.auth(), definitionId: definition.definitionId });
    expect((await urls(s, [alias], "foreign", context))[0].url).toBeTruthy();
    const onward = await s.t.mutation(api.mutations.partners.shareJob, { ...s.auth("foreign"), jobId: shared.copiedJobId, toCompanyId: s.company, sharePackage: false });
    await s.t.mutation(api.mutations.partners.acceptSharedJob, { ...s.auth(), sharedJobId: onward.sharedJobId });
    const next = (await s.captured(onward.copiedJobId))!.sections[0].tasks[0].referencePhotoIds![0];
    expect(next).not.toBe(alias); expect((await urls(s, [next], "owner", { kind: "job", jobId: onward.copiedJobId }))[0].url).toBeTruthy();
  });
  it("keeps one-tap mixed sections, attribution and required evidence separate", async () => {
    const s = await setup(), asset = await staged(s), value = withRefs([asset.assetId]);
    value.sections[0].tasks.unshift({ key: null, label: "Ordinary", completionRequired: true, photoRequired: false, notesAllowed: true, referencePhotoIds: [asset.assetId] });
    value.sections.push({ key: null, label: "Work", tasks: [{ ...value.sections[0].tasks[0], label: "Other ordinary" }] });
    const definition = await s.create(value); await s.bind(definition.definitionId);
    await s.t.run(ctx => ctx.db.insert("workerProfiles", { companyId: s.company, userId: s.users.worker, workerType: "contractor_1099", workerStatus: "active", primaryRole: "cleaner", eligibleRoles: ["cleaner"], onboardingStatus: "complete", jobEligibilityStatus: "eligible", fastModeEligible: true, createdAt: 1, updatedAt: 1 }));
    const job = await s.job({ status: "confirmed", cleanerIds: [s.users.worker] });
    await s.t.mutation(api.mutations.jobs.startJob, { ...s.auth("worker"), jobId: job });
    const formId = await s.materialize(job), items = await s.items(formId);
    expect(await s.t.query(api.queries.forms.fastModeEligibility, { ...s.auth("worker"), userId: s.users.worker })).toBe(true);
    await s.t.mutation(api.mutations.forms.confirmSection, { ...s.auth("worker"), formId, section: "Work", sectionKey: items[0].sectionKey });
    const after = await s.items(formId);
    expect(after[0]).toMatchObject({ completed: true, completionConfirmation: { method: "section", confirmedById: s.users.worker } });
    expect(after[1].photoStorageId).toBeUndefined(); expect(after[2].completed).toBe(false);
    await s.t.mutation(api.mutations.forms.confirmSection, { ...s.auth("worker"), formId, section: "Work", sectionKey: items[2].sectionKey });
    await expect(s.t.mutation(api.mutations.forms.submit, { ...s.auth("worker"), formId, performedWorkerIds: [s.users.worker] })).rejects.toThrow(/photo/i);
    await expect(s.t.mutation(api.mutations.forms.updateItem, { ...s.auth("worker"), itemId: items[1]._id, photoStorageId: asset.storageId, uploadIntentId: asset.intentId })).rejects.toThrow();
    await s.t.run(ctx => ctx.db.patch(items[0]._id, { referencePhotoIds: undefined }));
    expect(await s.materialize(job)).toBe(formId); expect((await s.items(formId))[0].referencePhotoIds).toBeUndefined();
  });
});

describe("reference boundary regressions", () => {
  it("denies pending/expired intents and rolls back staged publication on invalid association", async () => {
    const s = await setup(), asset = await staged(s);
    const pending = await s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/webp" });
    await expect(s.create(withRefs([asset.assetId, pending.assetId]))).rejects.toThrow("Reference");
    expect((await s.t.run(ctx => ctx.db.get(asset.assetId)))?.state).toBe("staged");
    const storageId = await s.t.run(async ctx => { const id = await ctx.storage.store(new Blob([png])); await ctx.db.patch(id, { contentType: pending.contentType }); await ctx.db.patch(pending.intentId, { expiresAt: Date.now() - 1 }); return id; });
    await expect(s.t.mutation(api.referencePhotos.finish, { ...s.auth(), assetId: pending.assetId, intentId: pending.intentId, storageId })).rejects.toThrow("unavailable");
    await expect(urls(s, [pending.assetId])).rejects.toThrow("included");
  });
  it("bounds original reservations across all uploaders without scanning aliases", async () => {
    const s = await setup();
    await s.t.run(async ctx => { for (let i = 0; i < 1000; i++) await ctx.db.insert("referencePhotoAssets", { companyId: s.company, createdByUserId: s.users.manager, createdAt: 1, state: "pending" }); });
    await expect(s.t.mutation(api.referencePhotos.begin, { ...s.auth(), mimeType: "image/png" })).rejects.toThrow("limit");
  });
  it("honors active team membership and revocation for maintenance references", async () => {
    const s = await setup(), asset = await staged(s), definition = await s.create(withRefs([asset.assetId])); await s.bind(definition.definitionId);
    const job = await s.job();
    const member = await s.t.run(async ctx => {
      await ctx.db.patch(s.users.worker, { role: "maintenance" });
      const teamId = await ctx.db.insert("teams", { companyId: s.company, name: "Synthetic team", active: true, createdBy: s.users.owner, createdAt: 1, updatedAt: 1 });
      await ctx.db.patch(job, { assignedTeamId: teamId });
      return ctx.db.insert("teamMembers", { companyId: s.company, teamId, userId: s.users.worker, role: "member", active: true, addedAt: 1 });
    });
    const formId = await s.materialize(job);
    expect((await urls(s, [asset.assetId], "worker", { kind: "form", formId }))[0].url).toBeTruthy();
    await s.t.run(ctx => ctx.db.patch(member, { active: false, removedAt: Date.now() }));
    await expect(urls(s, [asset.assetId], "worker", { kind: "form", formId })).rejects.toThrow("denied");
  });
});

describe("configuration resource authorization", () => {
  it("rejects a published original ID without a configuration revision context", async () => {
    const s = await setup(), asset = await staged(s); await s.create(withRefs([asset.assetId]));
    await expect(urls(s, [asset.assetId], "manager")).rejects.toThrow("included");
  });
});

describe("configuration revision membership", () => {
  it("allows authorized revision members and own staged drafts, rejects unrelated published/foreign IDs and revision IDs", async () => {
    const s = await setup(), a = await staged(s), b = await staged(s, "manager"), foreign = await staged(s, "foreign");
    const first = await s.create(withRefs([a.assetId]));
    const other = await s.t.mutation(api.mutations.checklistDefinitions.create, { ...s.auth("manager"), content: withRefs([b.assetId]) });
    const foreignDefinition = await s.t.mutation(api.mutations.checklistDefinitions.create, { ...s.auth("foreign"), content: withRefs([foreign.assetId]) });
    const context = { kind: "configuration" as const, revisionId: first.revisionId };
    expect((await urls(s, [a.assetId], "manager", context))[0].url).toBeTruthy();
    await expect(urls(s, [b.assetId], "manager", context)).rejects.toThrow("included"); // even the uploader's published original needs membership
    await expect(urls(s, [a.assetId], "manager", { kind: "configuration", revisionId: other.revisionId })).rejects.toThrow("included");
    await expect(urls(s, [foreign.assetId], "manager", context)).rejects.toThrow("included");
    await expect(urls(s, [foreign.assetId], "manager", { kind: "configuration", revisionId: foreignDefinition.revisionId })).rejects.toThrow("access denied");
    const draft = await staged(s, "manager");
    expect((await urls(s, [draft.assetId], "manager"))[0].url).toBeTruthy();
    expect((await urls(s, [a.assetId, draft.assetId], "manager", context)).every(row => row.url)).toBe(true);
    await expect(urls(s, [draft.assetId], "owner", context)).rejects.toThrow("included");
    for (const actor of ["worker", "limited", "foreign"]) await expect(urls(s, [a.assetId], actor, context)).rejects.toThrow();
  });
  it("keeps archived historical company and independent property revisions readable under existing getRevision policy", async () => {
    const s = await setup(), a = await staged(s), b = await staged(s);
    const company = await s.create(withRefs([a.assetId])); await s.bind(company.definitionId);
    const inherited = await s.t.query(api.propertyStandards.effective, s.propertyArgs("manager"));
    expect(inherited.revisionId).toBe(company.revisionId);
    expect((await urls(s, [a.assetId], "manager", { kind: "configuration", revisionId: inherited.revisionId! }))[0].url).toBeTruthy();
    await s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs("manager"), expectedVersion: inherited.version, content: inherited.content });
    const property = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    const edited = structuredClone(property.content); edited.sections[0].tasks[0].referencePhotoIds = [b.assetId];
    await s.t.mutation(api.propertyStandards.save, { ...s.propertyArgs(), expectedVersion: property.version, content: edited });
    const latest = await s.t.query(api.propertyStandards.effective, s.propertyArgs());
    expect((await urls(s, [b.assetId], "manager", { kind: "configuration", revisionId: latest.revisionId! }))[0].url).toBeTruthy();
    await expect(urls(s, [b.assetId], "manager", { kind: "configuration", revisionId: company.revisionId })).rejects.toThrow("included");
    await s.t.mutation(api.propertyStandards.reset, { ...s.propertyArgs(), expectedDefinitionId: latest.overrideDefinitionId!, expectedVersion: latest.version });
    const oldCompany = await revision(s, company.definitionId); oldCompany.sections[0].tasks[0].referencePhotoIds = [];
    await publish(s, company.definitionId, oldCompany, oldCompany._id);
    await s.t.mutation(api.mutations.checklistDefinitions.archive, { ...s.auth(), definitionId: company.definitionId });
    for (const context of [{ definitionId: company.definitionId, revisionId: company.revisionId }, { definitionId: property.definitionId!, revisionId: property.revisionId! }]) {
      await s.t.query(api.queries.checklistDefinitions.getRevision, { ...s.auth("manager"), ...context });
      expect((await urls(s, [a.assetId], "manager", { kind: "configuration", revisionId: context.revisionId }))[0].url).toBeTruthy();
    }
    expect((await urls(s, [b.assetId], "manager", { kind: "configuration", revisionId: latest.revisionId! }))[0].url).toBeTruthy();
  });
});

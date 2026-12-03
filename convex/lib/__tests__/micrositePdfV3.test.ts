import { convexTest } from "convex-test";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
import { PDF_POLICY, PDF_POLICY_V2, PDF_POLICY_V3, PDF_INSPECTOR } from "../micrositeResourcesModel";
import { PDF_INSPECTOR_V3 } from "../../../packages/frontend/src/lib/micrositePdfContract";
const modules = import.meta.glob("../../**/*.ts");
const fields = { slug: "fictional-guides", templateId: "B" as const, brandName: "Fictional Guides", bio: "Fictional", serviceArea: "Tampa", services: [], isPublished: true };
beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); vi.stubEnv("CONVEX_SITE_URL", "https://test.convex.site"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
async function fixture(approved = false, baseline: typeof PDF_POLICY | typeof PDF_POLICY_V2 = PDF_POLICY) {
  const test = convexTest(schema, modules);
  const setup = await test.run(async ctx => {
    const companyId = await ctx.db.insert("companies", { name: "Fictional", timezone: "America/New_York" });
    const otherCompany = await ctx.db.insert("companies", { name: "Other", timezone: "America/New_York" });
    async function staff(token: string, role: "owner" | "manager", company = companyId) {
      const userId = await ctx.db.insert("users", { name: role, email: token + "@example.test", passwordHash: "unused", role, companyId: company, status: "active" });
      const now = Date.now();
      await ctx.db.insert("authSessions", { principalType: "staff", userId, tokenHash: hashToken(token), version: 1, createdAt: now, lastUsedAt: now, expiresAt: now+600000, idleExpiresAt: now+600000 });
      return { sessionToken: token, userId };
    }
    const owner = await staff("v2-owner", "owner"), manager = await staff("v2-manager", "manager"), other = await staff("v2-other", "owner", otherCompany);
    const bytes = "%PDF-1.4\nfictional version-bound fixture\n%%EOF";
    const storageId = await ctx.storage.store(new Blob([bytes]));
    const resourceId = await ctx.db.insert("companyResources", { companyId, storageId, title: "Guide", originalFileName: "fictional.pdf", mimeType: "application/pdf", sizeBytes: bytes.length, status: "active", createdAt: 1, updatedAt: 1, createdByUserId: owner.userId, updatedByUserId: owner.userId, lastUploadRequestId: "fixture",
      publicDesignation: { storageId, key: "v1-version", changesAt: 1, policy: baseline, inspector: PDF_INSPECTOR, ...(approved ? { approval: "v1-approved" } : {}) } });
    const v1Id = await ctx.db.insert("micrositePdfInspections", { companyId, resourceId, storageId, policy: baseline, inspector: PDF_INSPECTOR, status: approved ? "passed" : "rejected", attempts: 1, claimed: true, leaseUntil: 0, checkedAt: 1 });
    const entry = { id: "guide", title: "Guide", description: "", resourceId, enabled: true, ...(approved ? { approval: "v1-approved" } : {}) };
    const siteId = await ctx.db.insert("companySites", { ...fields, companyId, sections: [{ id: "resources", enabled: true }], resources: [entry] });
    return { companyId, owner, manager, other, resourceId, storageId, bytes, v1Id, siteId, entry };
  });
  const staff = { resourceId: setup.resourceId, sessionToken: setup.owner.sessionToken };
  const request = () => test.mutation(api.micrositeResources.requestInspection, { ...staff, designate: true, policy: PDF_POLICY_V3 });
  const v2 = () => test.run(ctx => ctx.db.query("micrositePdfInspections").withIndex("by_version", q => q.eq("resourceId", setup.resourceId).eq("storageId", setup.storageId).eq("policy", PDF_POLICY_V3).eq("inspector", PDF_INSPECTOR_V3)).unique());
  const list = () => test.query(api.micrositeResources.list, { sessionToken: setup.owner.sessionToken });
  const publicSite = () => test.query(api.queries.companySites.getBySlug, { slug: fields.slug });
  async function pass() {
    const job = (await v2())!; const args = { jobId: job._id, nonce: job.nonce! };
    expect(await test.mutation(internal.micrositeResources.claimTransfer, { ...args, policy: PDF_POLICY_V3, inspector: PDF_INSPECTOR_V3 })).toEqual({ storageId: setup.storageId, bytes: setup.bytes.length });
    await test.mutation(internal.micrositeResources.finish, { ...args, policy: PDF_POLICY_V3, inspector: PDF_INSPECTOR_V3, status: "passed", diagnostics: { version: 1, stage: "features" } });
  }
  async function approve() {
    const [row] = await list();
    return test.mutation(api.micrositeResources.approve, { ...staff, expectedVersion: row.version!, acknowledged: true, policy: PDF_POLICY_V3 });
  }
  async function save(approval: string) {
    await test.mutation(api.mutations.companySites.upsertSite, { ...fields, companyId: setup.companyId, sessionToken: setup.owner.sessionToken, resources: [{ ...setup.entry, approval }], sections: [{ id: "resources", enabled: true }] });
    return new URL((await publicSite())!.resources![0].url!).pathname;
  }
  return { test, ...setup, staff, request, v2, list, publicSite, pass, approve, save };
}

it("keeps V3 off by default and denies direct requests without changing records",async()=>{
  vi.stubEnv('MICROSITE_PDF_ENABLE_V3',undefined);const s=await fixture();
  const before=await s.test.run(ctx=>ctx.db.get(s.resourceId));
  await expect(s.request()).rejects.toThrow('PDF_V3_UNAVAILABLE');
  expect(await s.v2()).toBeNull();expect(await s.test.run(ctx=>ctx.db.get(s.resourceId))).toEqual(before);
});

it.each([PDF_POLICY,PDF_POLICY_V2])("preserves an approved %s URL across V3 activation and rollback",async baseline=>{
  const s=await fixture(true,baseline);const original=await s.test.run(ctx=>ctx.db.get(s.resourceId));
  for(const flag of ['true','false']){
    vi.stubEnv('MICROSITE_PDF_ENABLE_V3',flag);
    expect((await s.publicSite())?.resources?.[0].url).toContain('v1-approved');
    await expect(s.request()).rejects.toThrow();
    expect(await s.test.run(ctx=>ctx.db.get(s.resourceId))).toEqual(original);
  }
});

it.each([PDF_POLICY,PDF_POLICY_V2])("reinspects unchanged %s bytes, requires approval/save, and retains V3 delivery after rollback until revoke",async baseline=>{
  vi.stubEnv('MICROSITE_PDF_ENABLE_V3','true');const s=await fixture(false,baseline);
  const old=await s.test.run(ctx=>ctx.db.get(s.v1Id));const oldSite=await s.test.run(ctx=>ctx.db.get(s.siteId));
  expect((await s.list())[0]).toMatchObject({canReinspect:true,reinspectionPolicy:PDF_POLICY_V3});
  await s.request();await s.pass();
  expect((await s.publicSite())?.resources).toBeUndefined();
  expect(await s.test.run(ctx=>ctx.db.get(s.v1Id))).toEqual(old);
  expect(await s.test.run(ctx=>ctx.db.get(s.siteId))).toEqual(oldSite);
  expect(await s.test.run(ctx=>ctx.db.query('companyResources').collect())).toHaveLength(1);
  expect((await s.test.run(ctx=>ctx.db.get(s.resourceId)))?.storageId).toBe(s.storageId);
  vi.stubEnv('MICROSITE_PDF_ENABLE_V3','false');await expect(s.approve()).rejects.toThrow('PDF_V3_UNAVAILABLE');
  vi.stubEnv('MICROSITE_PDF_ENABLE_V3','true');const approval=await s.approve();
  expect((await s.publicSite())?.resources).toBeUndefined();
  await s.save(approval);vi.stubEnv('MICROSITE_PDF_ENABLE_V3','false');
  expect((await s.publicSite())?.resources?.[0].url).toContain(approval);
  await s.test.mutation(api.micrositeResources.revokeDesignation,s.staff);
  expect((await s.publicSite())?.resources).toBeUndefined();
  expect(await s.test.mutation(internal.micrositeResources.forDelivery,{slug:fields.slug,entryId:s.entry.id,key:approval})).toBeNull();
});

it("denies foreign owners, managers, and wrong inspector identities",async()=>{
  vi.stubEnv('MICROSITE_PDF_ENABLE_V3','true');const s=await fixture();
  for(const token of ['invalid',s.other.sessionToken,s.manager.sessionToken])await expect(s.test.mutation(api.micrositeResources.requestInspection,{resourceId:s.resourceId,sessionToken:token,designate:true,policy:PDF_POLICY_V3})).rejects.toThrow();
  await s.request();const job=(await s.v2())!;
  expect(await s.test.mutation(internal.micrositeResources.claimTransfer,{jobId:job._id,nonce:job.nonce!,policy:PDF_POLICY_V3,inspector:PDF_INSPECTOR})).toBeNull();
  expect((await s.v2())?.claimed).toBe(false);
});

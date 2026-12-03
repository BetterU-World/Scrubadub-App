import { convexTest } from "convex-test";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import schema from "../../schema";
import { api, internal } from "../../_generated/api";
import { hashToken } from "../tokens";
import { PDF_POLICY, PDF_POLICY_V2, PDF_INSPECTOR } from "../micrositeResourcesModel";
import { readInspectionFile } from "../../micrositeResourcesHttp";
const modules = import.meta.glob("../../**/*.ts");
const fields = { slug: "fictional-guides", templateId: "B" as const, brandName: "Fictional Guides", bio: "Fictional", serviceArea: "Tampa", services: [], isPublished: true };
beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); vi.stubEnv("CONVEX_SITE_URL", "https://test.convex.site"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
async function fixture(approved = false) {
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
      publicDesignation: { storageId, key: "v1-version", changesAt: 1, policy: PDF_POLICY, inspector: PDF_INSPECTOR, ...(approved ? { approval: "v1-approved" } : {}) } });
    const v1Id = await ctx.db.insert("micrositePdfInspections", { companyId, resourceId, storageId, policy: PDF_POLICY, inspector: PDF_INSPECTOR, status: approved ? "passed" : "rejected", attempts: 1, claimed: true, leaseUntil: 0, checkedAt: 1 });
    const entry = { id: "guide", title: "Guide", description: "", resourceId, enabled: true, ...(approved ? { approval: "v1-approved" } : {}) };
    const siteId = await ctx.db.insert("companySites", { ...fields, companyId, sections: [{ id: "resources", enabled: true }], resources: [entry] });
    return { companyId, owner, manager, other, resourceId, storageId, bytes, v1Id, siteId, entry };
  });
  const staff = { resourceId: setup.resourceId, sessionToken: setup.owner.sessionToken };
  const request = () => test.mutation(api.micrositeResources.requestInspection, { ...staff, designate: true, policy: PDF_POLICY_V2 });
  const v2 = () => test.run(ctx => ctx.db.query("micrositePdfInspections").withIndex("by_version", q => q.eq("resourceId", setup.resourceId).eq("storageId", setup.storageId).eq("policy", PDF_POLICY_V2).eq("inspector", PDF_INSPECTOR)).unique());
  const list = () => test.query(api.micrositeResources.list, { sessionToken: setup.owner.sessionToken });
  const publicSite = () => test.query(api.queries.companySites.getBySlug, { slug: fields.slug });
  async function pass() {
    const job = (await v2())!; const args = { jobId: job._id, nonce: job.nonce! };
    expect(await test.mutation(internal.micrositeResources.claimTransfer, { ...args, policy: PDF_POLICY_V2, inspector: PDF_INSPECTOR })).toEqual({ storageId: setup.storageId, bytes: setup.bytes.length });
    await test.mutation(internal.micrositeResources.finish, { ...args, policy: PDF_POLICY_V2, inspector: PDF_INSPECTOR, status: "passed", diagnostics: { version: 1, stage: "features" } });
  }
  async function approve() {
    const [row] = await list();
    return test.mutation(api.micrositeResources.approve, { ...staff, expectedVersion: row.version!, acknowledged: true, policy: PDF_POLICY_V2 });
  }
  async function save(approval: string) {
    await test.mutation(api.mutations.companySites.upsertSite, { ...fields, companyId: setup.companyId, sessionToken: setup.owner.sessionToken, resources: [{ ...setup.entry, approval }], sections: [{ id: "resources", enabled: true }] });
    return new URL((await publicSite())!.resources![0].url!).pathname;
  }
  return { test, ...setup, staff, request, v2, list, publicSite, pass, approve, save };
}

it("keeps V2 disabled by default and denies direct requests without changing state", async () => {
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2", undefined);
  const s = await fixture(); const before = await s.test.run(ctx => ctx.db.get(s.resourceId));
  expect((await s.list())[0]).toMatchObject({ inspectionPolicy: PDF_POLICY, state: "rejected", canReinspect: false });
  await expect(s.request()).rejects.toThrow("PDF_V2_UNAVAILABLE");
  expect(await s.v2()).toBeNull(); expect(await s.test.run(ctx => ctx.db.get(s.resourceId))).toEqual(before);
});

it("reinspects unchanged bytes without duplicate uploads, preserves V1 audit/site state, and requires explicit approval and save", async () => {
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2", "true"); const s = await fixture();
  const old = await s.test.run(ctx => ctx.db.get(s.v1Id)), oldSite = await s.test.run(ctx => ctx.db.get(s.siteId));
  expect((await s.list())[0].canReinspect).toBe(true);
  await Promise.all([s.request(), s.request()]); expect((await s.v2())?.attempts).toBe(1);
  expect((await s.list())[0]).toMatchObject({ state: "checking", inspectionPolicy: PDF_POLICY_V2 });
  await s.pass(); expect((await s.publicSite())?.resources).toBeUndefined();
  expect(await s.test.run(ctx => ctx.db.get(s.v1Id))).toEqual(old);
  expect(await s.test.run(ctx => ctx.db.get(s.siteId))).toEqual(oldSite);
  expect(await s.test.run(ctx => ctx.db.query("companyResources").collect())).toHaveLength(1);
  await expect(s.test.mutation(api.micrositeResources.approve, { ...s.staff, expectedVersion: "v1-version", acknowledged: true, policy: PDF_POLICY_V2 })).rejects.toThrow();
  await expect(s.test.mutation(api.micrositeResources.approve, { ...s.staff, expectedVersion: (await s.list())[0].version!, acknowledged: true })).rejects.toThrow();
  const approval = await s.approve(); expect((await s.publicSite())?.resources).toBeUndefined();
  expect((await s.test.fetch('/microsite-resource/fictional-guides/guide/v1-approved')).status).toBe(404);
  const url = await s.save(approval); expect(await (await s.test.fetch(url)).text()).toBe(s.bytes);
  expect(await s.test.run(ctx => ctx.db.get(s.resourceId))).toMatchObject({ storageId: s.storageId, publicDesignation: { policy: PDF_POLICY_V2, approval } });
  await s.test.mutation(api.micrositeResources.revokeDesignation, s.staff);
  expect((await s.test.fetch(url)).status).toBe(404);
});

it.each([false, true])("preserves approved V1 URLs and keys with the rollout flag %s", async enabled => {
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2", String(enabled)); const s = await fixture(true);
  const before = await s.test.run(ctx => ctx.db.get(s.resourceId));
  const url = new URL((await s.publicSite())!.resources![0].url!).pathname;
  expect(await (await s.test.fetch(url)).text()).toBe(s.bytes);
  expect((await s.list())[0]).toMatchObject({ approval: "v1-approved", version: "v1-version", inspectionPolicy: PDF_POLICY, canReinspect: false });
  await expect(s.request()).rejects.toThrow("PDF_V2_UNAVAILABLE");
  expect(await s.test.run(ctx => ctx.db.get(s.resourceId))).toEqual(before); expect(await s.v2()).toBeNull();
});

it("enforces owner/tenant, identity, one-time transfer, suspension and two-attempt limits", async () => {
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2", "true"); const s = await fixture();
  for(const token of ["invalid",s.manager.sessionToken,s.other.sessionToken]) await expect(s.test.mutation(api.micrositeResources.requestInspection,{ ...s.staff, sessionToken: token, designate:true,policy:PDF_POLICY_V2 })).rejects.toThrow();
  await s.test.mutation(internal.micrositeResources.setInspectionSuspension,{suspended:true}); await expect(s.request()).rejects.toThrow("PDF_CHECK_CAPACITY");
  await s.test.mutation(internal.micrositeResources.setInspectionSuspension,{suspended:false}); await s.request();
  const job = (await s.v2())!, args = {jobId:job._id,nonce:job.nonce!};
  expect(await s.test.mutation(internal.micrositeResources.claimTransfer,args)).toBeNull();
  expect(await s.test.mutation(internal.micrositeResources.claimTransfer,{...args,policy:PDF_POLICY,inspector:PDF_INSPECTOR})).toBeNull();
  await s.test.mutation(internal.micrositeResources.claimTransfer,{...args,policy:PDF_POLICY_V2,inspector:PDF_INSPECTOR});
  expect(await s.test.mutation(internal.micrositeResources.claimTransfer,{...args,policy:PDF_POLICY_V2,inspector:PDF_INSPECTOR})).toBeNull();
  await s.test.mutation(internal.micrositeResources.finish,{...args,status:'unavailable',diagnostics:{version:1,stage:'worker',reason:'CHECK_TIMEOUT'}});
  await s.request(); const retry=(await s.v2())!;expect(retry.attempts).toBe(2);expect(retry).not.toHaveProperty('diagnostics');
  await s.test.run(ctx=>ctx.db.patch(retry._id,{claimed:true}));
  await s.test.mutation(internal.micrositeResources.finish,{jobId:retry._id,nonce:retry.nonce!,status:'unavailable'});
  await expect(s.request()).rejects.toThrow('PDF_RETRY_LIMIT');
});

it("does not let a stale V2 job survive revoke and redesignate", async () => {
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2", "true");const s=await fixture();await s.request();const old=(await s.v2())!;
  await s.test.mutation(internal.micrositeResources.claimTransfer,{jobId:old._id,nonce:old.nonce!,policy:PDF_POLICY_V2,inspector:PDF_INSPECTOR});
  await s.test.mutation(api.micrositeResources.revokeDesignation,s.staff);await s.request();const next=(await s.v2())!;
  expect(next.nonce).not.toBe(old.nonce);expect(next.designationKey).not.toBe(old.designationKey);
  await s.test.mutation(internal.micrositeResources.finish,{jobId:old._id,nonce:old.nonce!,status:'passed'});
  expect((await s.v2())?.status).toBe('checking');expect((await s.publicSite())?.resources).toBeUndefined();
  await s.test.mutation(api.micrositeResources.revokeDesignation,s.staff);
  await s.test.mutation(internal.micrositeResources.finish,{jobId:next._id,nonce:next.nonce!,status:'passed'});
  expect((await s.v2())?.diagnostics?.reason).toBe('VERSION_CHANGED');
});

it.each(['hide','unpublish','replace','archive','suspend'] as const)("keeps V2 downloads private after %s",async mode=>{
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2","true");const s=await fixture();await s.request();await s.pass();const approval=await s.approve();const url=await s.save(approval);
  expect((await s.test.fetch(url)).status).toBe(200);
  if(mode==='hide')await s.test.run(ctx=>ctx.db.patch(s.siteId,{resources:[{...s.entry,approval,enabled:false}]}));
  if(mode==='unpublish')await s.test.run(ctx=>ctx.db.patch(s.siteId,{isPublished:false}));
  if(mode==='replace')await s.test.run(async ctx=>ctx.db.patch(s.resourceId,{storageId:await ctx.storage.store(new Blob(['replacement']))}));
  if(mode==='archive')await s.test.mutation(api.mutations.companyResources.archive,s.staff);
  if(mode==='suspend')await s.test.run(ctx=>ctx.db.patch(s.siteId,{mediaDeliverySuspended:true}));
  expect((await s.test.fetch(url)).status).toBe(404);
});

it("retains approved V2 downloads when activation is disabled, but prevents new V2 approvals",async()=>{
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2","true");const s=await fixture();await s.request();await s.pass();const key=await s.approve();const url=await s.save(key);
  vi.stubEnv("MICROSITE_PDF_ENABLE_V2",undefined);expect((await s.test.fetch(url)).status).toBe(200);expect(await s.approve()).toBe(key);
  await expect(s.test.mutation(api.micrositeResources.requestInspection,{...s.staff,designate:true})).rejects.toThrow("PDF_V2_UNAVAILABLE");
  const privateCase=await fixture();vi.stubEnv("MICROSITE_PDF_ENABLE_V2","true");await privateCase.request();await privateCase.pass();vi.stubEnv("MICROSITE_PDF_ENABLE_V2",undefined);
  await expect(privateCase.approve()).rejects.toThrow("PDF_V2_UNAVAILABLE");
});

it.each([
  [{policy:PDF_POLICY,status:'passed',diagnostics:{version:1,stage:'features'}},'unavailable'],
  [{policy:PDF_POLICY_V2,status:'passed'},'unavailable'],
  [{policy:'unknown',status:'passed',diagnostics:{version:1,stage:'features'}},'unavailable'],
  [{policy:PDF_POLICY_V2,status:'passed',diagnostics:{version:1,stage:'features'}},'passed'],
  [{policy:PDF_POLICY_V2,status:'rejected',diagnostics:{version:1,stage:'features',reason:'UNSAFE_REFERENCE'}},'rejected'],
] as const)("binds V2 worker results to the requested identity and diagnostic contract %#",async(payload,status)=>{
  vi.stubEnv('MICROSITE_PDF_ENABLE_V2','true');vi.stubEnv('MICROSITE_PDF_WORKER_URL','https://worker.example.test/api/microsite-pdf-inspect');vi.stubEnv('MICROSITE_PDF_WORKER_KEY','fictional-worker-key-with-at-least-32-characters');
  const s=await fixture();await s.request();const job=(await s.v2())!;
  vi.stubGlobal('fetch',vi.fn(async (_url:unknown,options:RequestInit)=>{
    const request=JSON.parse(String(options.body));expect(request).toMatchObject({policy:PDF_POLICY_V2,inspector:PDF_INSPECTOR});
    await s.test.mutation(internal.micrositeResources.claimTransfer,{jobId:job._id,nonce:job.nonce!,policy:PDF_POLICY_V2,inspector:PDF_INSPECTOR});
    return new Response(JSON.stringify({inspector:PDF_INSPECTOR,...payload}));
  }));
  await s.test.action(internal.micrositeResources.inspect,{jobId:job._id,nonce:job.nonce!});
  expect((await s.v2())?.status).toBe(status);expect((await s.publicSite())?.resources).toBeUndefined();
  expect((await s.test.run(ctx=>ctx.db.get(s.v1Id)))?.status).toBe('rejected');
});

it("enforces policy identity on HTTP transfer and never exposes the same generation twice",async()=>{
  vi.stubEnv('MICROSITE_PDF_ENABLE_V2','true');const key='fictional-worker-key-with-at-least-32-characters';vi.stubEnv('MICROSITE_PDF_WORKER_KEY',key);
  const s=await fixture();await s.request();const job=(await s.v2())!;
  // convex-test IDs contain table-name suffixes and cannot pass the production
  // native-ID syntax gate. Map one native-shaped test alias to the mock DB ID;
  // preserve every nonce/identity field and run the real claim mutation.
  const alias='j'.repeat(32);
  const context={runMutation:async(_ref:unknown,args:{jobId:string;nonce:string;policy?:string;inspector?:string})=>{
    expect(args.jobId).toBe(alias);return s.test.mutation(internal.micrositeResources.claimTransfer,{...args,jobId:job._id});
  },storage:{get:async(id:string)=>{expect(id).toBe(s.storageId);let blob:Blob|null=null;await s.test.run(async ctx=>{blob=await ctx.storage.get(s.storageId);});return blob;}}};
  const transfer=(headers:Record<string,string>)=>readInspectionFile._handler(context as unknown as Parameters<typeof readInspectionFile._handler>[0],new Request('https://test.convex.site/internal/microsite-pdf',{headers}));
  const headers={Authorization:'Bearer '+key,'X-Inspection-Job':alias,'X-Inspection-Nonce':job.nonce!};
  expect((await transfer(headers)).status).toBe(404);
  expect((await transfer({...headers,'X-Inspection-Policy':PDF_POLICY,'X-Inspection-Inspector':PDF_INSPECTOR})).status).toBe(404);
  const response=await transfer({...headers,'X-Inspection-Policy':PDF_POLICY_V2,'X-Inspection-Inspector':PDF_INSPECTOR});
  expect(response.status).toBe(200);expect(response.headers.get('X-Inspection-Policy')).toBe(PDF_POLICY_V2);expect(await response.text()).toBe(s.bytes);
  expect((await transfer({...headers,'X-Inspection-Policy':PDF_POLICY_V2,'X-Inspection-Inspector':PDF_INSPECTOR})).status).toBe(404);
});

it("denies unknown publication policies and mismatched inspector identities",async()=>{
  const s=await fixture(true);const url=new URL((await s.publicSite())!.resources![0].url!).pathname;
  await s.test.run(async ctx=>{const r=(await ctx.db.get(s.resourceId))!;await ctx.db.patch(r._id,{publicDesignation:{...r.publicDesignation!,policy:'unknown'}});});
  expect((await s.test.fetch(url)).status).toBe(404);
  await s.test.run(async ctx=>{const r=(await ctx.db.get(s.resourceId))!;await ctx.db.patch(r._id,{publicDesignation:{...r.publicDesignation!,policy:PDF_POLICY,inspector:'unknown'}});});
  expect((await s.test.fetch(url)).status).toBe(404);
});

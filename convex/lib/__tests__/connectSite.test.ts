import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashToken } from "../tokens";
const modules = import.meta.glob("../../**/*.ts");
async function fixture(published?: boolean, missing = false) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const companyId = await db.insert("companies", { name: "Real Company", timezone: "UTC" });
    const otherCompanyId = await db.insert("companies", { name: "Other", timezone: "UTC" });
    const userId = await db.insert("users", { companyId, name: "Owner", email: "owner@example.test", role: "owner", status: "active", passwordHash: "unused" });
    const now = Date.now();
    await db.insert("authSessions", { principalType: "staff", userId, tokenHash: hashToken("owner"), version: 1, createdAt: now, lastUsedAt: now, expiresAt: now+600000, idleExpiresAt: now+600000 });
    const siteId = missing ? null : await db.insert("companySites", { companyId, slug: "real-company", templateId: "A", brandName: "Draft Brand", bio: "Draft secret", serviceArea: "Area", ...(published === undefined ? {} : { isPublished: published }) });
    return { companyId, otherCompanyId, userId, siteId };
  });
  return { t, ...ids, sessionToken: "owner" };
}
const applicant = { slug: "real-company", name: "Applicant", email: "applicant@example.test", notes: "optional" };
const save = { slug: "real-company", templateId: "A" as const, brandName: "Draft Brand", bio: "Draft secret", serviceArea: "Area" };
describe("Connect Your Site", () => {
  it.each([true, undefined])("preserves published and legacy availability (%s) across unpublish", async published => {
    const f = await fixture(published);
    expect(await f.t.query(api.queries.companySites.getApplicationBySlug, { slug: save.slug })).not.toBeNull();
    await f.t.mutation(api.mutations.companySites.upsertSite, { ...save, companyId: f.companyId, sessionToken: f.sessionToken, isPublished: false });
    expect(await f.t.query(api.queries.companySites.getApplicationBySlug, { slug: save.slug })).toEqual({ brandName: "Real Company", websitePublished: false });
    expect(await f.t.query(api.queries.companySites.getBySlug, { slug: save.slug })).toBeNull();
    await f.t.mutation(api.mutations.cleanerLeads.createCleanerLeadBySlug, applicant);
    const leads = await f.t.run(({ db }) => db.query("cleanerLeads").collect());
    expect(leads).toHaveLength(1); expect(leads[0].companyId).toBe(f.companyId);
  });
  it("keeps unpublished defaults disabled through publication and explicit disable through transitions", async () => {
    const f = await fixture(false);
    await f.t.mutation(api.mutations.companySites.upsertSite, { ...save, companyId: f.companyId, sessionToken: f.sessionToken, isPublished: true });
    expect(await f.t.query(api.queries.companySites.getApplicationBySlug, { slug: save.slug })).toBeNull();
    await f.t.mutation(api.mutations.companySites.setApplicationsEnabled, { sessionToken: f.sessionToken, enabled: true });
    await expect(f.t.mutation(api.mutations.companySites.upsertSite, { ...save, slug: "new-slug", companyId: f.companyId, sessionToken: f.sessionToken })).rejects.toThrow(/Disable worker/);
    await f.t.mutation(api.mutations.companySites.setApplicationsEnabled, { sessionToken: f.sessionToken, enabled: false });
    for (const isPublished of [false,true]) await f.t.mutation(api.mutations.companySites.upsertSite, { ...save, companyId: f.companyId, sessionToken: f.sessionToken, isPublished });
    await expect(f.t.mutation(api.mutations.cleanerLeads.createCleanerLeadBySlug, applicant)).rejects.toThrow(/Invalid application/);
  });
  it("creates stable request tokens without a site and repairs missing application setup", async () => {
    const f = await fixture(false,true);
    const args = { companyId: f.companyId, userId: f.userId, sessionToken: f.sessionToken };
    const first = await f.t.mutation(api.mutations.companySites.ensurePublicRequestToken,args);
    expect((await f.t.mutation(api.mutations.companySites.ensurePublicRequestToken,args)).token).toBe(first.token);
    await expect(f.t.mutation(api.mutations.companySites.ensurePublicRequestToken,{...args,companyId:f.otherCompanyId})).rejects.toThrow(/Access denied/);
    const requestArgs = {token:first.token,requesterName:"Client",requesterEmail:"client@example.test"};
    for (const fields of [{requesterName:" "},{requesterEmail:"bad"},{notes:"x".repeat(2001)},{token:"missing-token"}]) {
      await expect(f.t.mutation(api.mutations.clientRequests.createClientRequestByToken,{...requestArgs,...fields})).rejects.toThrow();
    }
    await f.t.mutation(api.mutations.clientRequests.createClientRequestByToken,requestArgs);
    const requests = await f.t.run(({db})=>db.query("clientRequests").collect());
    expect(requests).toHaveLength(1); expect(requests[0]).toMatchObject({companyId:f.companyId,status:"new",source:"public_link",leadType:"booking_request"});
    expect(await f.t.run(({db})=>db.query("notifications").collect())).toHaveLength(1);
    await f.t.mutation(api.mutations.companySites.setApplicationsEnabled,{sessionToken:f.sessionToken,enabled:true});
    const links = await f.t.query(api.queries.companySites.getIntakeLinks,{sessionToken:f.sessionToken});
    expect(links.websitePublished).toBe(false); expect(links.applicationsEnabled).toBe(true); expect(links.token).toBe(first.token);
    expect(await f.t.query(api.queries.companySites.getBySlug,{slug:links.slug!})).toBeNull();
  });
  it("rejects invalid identifiers, orphaned companies, malformed and oversized submissions",async()=>{
    const f=await fixture(true);
    for(const slug of ["missing","bad_slug","login"]) {
      expect(await f.t.query(api.queries.companySites.getApplicationBySlug,{slug})).toBeNull();
      await expect(f.t.mutation(api.mutations.cleanerLeads.createCleanerLeadBySlug,{...applicant,slug})).rejects.toThrow();
    }
    for(const fields of [{name:" "},{email:"bad"},{notes:"x".repeat(2001)}]) await expect(f.t.mutation(api.mutations.cleanerLeads.createCleanerLeadBySlug,{...applicant,...fields})).rejects.toThrow();
    await f.t.run(({db})=>db.delete(f.companyId));
    expect(await f.t.query(api.queries.companySites.getApplicationBySlug,{slug:save.slug})).toBeNull();
    await expect(f.t.mutation(api.mutations.cleanerLeads.createCleanerLeadBySlug,applicant)).rejects.toThrow();
  });
});

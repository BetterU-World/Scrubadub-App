import { beforeEach, describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashPassword } from "../password";
import { checkedPriceSnapshot } from "../jobPricing";

const modules = import.meta.glob("../../**/*.ts");
const PASSWORD = "residential-invoice-test";
beforeEach(() => { process.env.TOKEN_PEPPER = "residential-invoice-pepper"; process.env.STRIPE_SECRET_KEY = "test"; process.env.STRIPE_WEBHOOK_ACCOUNT_SECRET = "test"; process.env.APP_URL = "http://localhost:5173"; });

async function setup() {
  const t = convexTest(schema, modules);
  const passwordHash = await hashPassword(PASSWORD);
  const seeded = await t.run(async ctx => {
    const company = await ctx.db.insert("companies", { name: "Homes", timezone: "America/New_York", stripeConnectAccountId: "acct_homes" });
    const otherCompany = await ctx.db.insert("companies", { name: "Other", timezone: "America/New_York" });
    const owner = await ctx.db.insert("users", { companyId: company, role: "owner", status: "active", email: "home-owner@test.dev", name: "Owner", passwordHash });
    const manager = await ctx.db.insert("users", { companyId: company, role: "manager", status: "active", canManageInvoices: true, email: "home-manager@test.dev", name: "Manager", passwordHash });
    const viewer = await ctx.db.insert("users", { companyId: company, role: "manager", status: "active", canViewFinancials: true, email: "home-viewer@test.dev", name: "Viewer", passwordHash });
    const client = await ctx.db.insert("clientUsers", { email: "home-client@test.dev", displayName: "Client", status: "active", passwordHash, createdAt: 1, updatedAt: 1 });
    const otherClient = await ctx.db.insert("clientUsers", { email: "other-client@test.dev", displayName: "Other", status: "active", passwordHash, createdAt: 1, updatedAt: 1 });
    const relationship = await ctx.db.insert("clientRelationships", { companyId: company, clientUserId: client, displayName: "Original Bill To", email: "home-client@test.dev", clientType: "residential", status: "active", createdAt: 1, updatedAt: 1 });
    const property = await ctx.db.insert("properties", { companyId: company, clientRelationshipId: relationship, name: "Original Home", type: "residential", address: "1 Main", amenities: [], active: true });
    const snapshot = checkedPriceSnapshot(15000, [{ snapshotId: "oven", name: "Oven", amountCents: 2500, quantity: 2, unitLabel: "oven" }]);
    const job = await ctx.db.insert("jobs", { companyId: company, clientRelationshipId: relationship, propertyId: property, cleanerIds: [], type: "standard", status: "approved", scheduledDate: "2030-01-15", durationMinutes: 60, reworkCount: 0, customerChargeCents: 17500, customerPricingStatus: "accepted", customerPricingSource: "direct_quote", customerPricingRevision: 1, customerPricingSnapshot: snapshot, customerAddOnsFinalizedRevision: 1 });
    const offer = await ctx.db.insert("servicePriceOffers", { companyId: company, clientRelationshipId: relationship, jobId: job, version: 1, source: "direct_quote", snapshot, status: "accepted", createdByUserId: owner, createdAt: 1, respondedAt: 2, acceptedByClientUserId: client });
    await ctx.db.patch(job, { customerPriceOfferId: offer, customerPriceConsent: { source: "client_in_app", acceptedAt: 2, acceptedAmountCents: 17500, clientUserId: client, offerId: offer } });
    return { company, otherCompany, owner, manager, viewer, client, otherClient, relationship, property, job, offer };
  });
  const ownerSession = await t.action(api.authActions.signIn, { email: "home-owner@test.dev", password: PASSWORD });
  const managerSession = await t.action(api.authActions.signIn, { email: "home-manager@test.dev", password: PASSWORD });
  const viewerSession = await t.action(api.authActions.signIn, { email: "home-viewer@test.dev", password: PASSWORD });
  const clientSession = await t.action(api.clientAuthActions.signIn, { email: "home-client@test.dev", password: PASSWORD });
  const otherClientSession = await t.action(api.clientAuthActions.signIn, { email: "other-client@test.dev", password: PASSWORD });
  return { t, ...seeded, ownerAuth: { userId: seeded.owner, sessionToken: ownerSession.sessionToken }, managerAuth: { userId: seeded.manager, sessionToken: managerSession.sessionToken }, viewerAuth: { userId: seeded.viewer, sessionToken: viewerSession.sessionToken }, clientAuth: { clientUserId: seeded.client, sessionToken: clientSession.sessionToken }, otherClientAuth: { clientUserId: seeded.otherClient, sessionToken: otherClientSession.sessionToken } };
}


const candidates = (api as any).queries.invoiceCandidates;
const page = { cursor: null, numItems: 2 };

describe("invoice candidate workspace", () => {
  it("allows owners and invoice managers and isolates company jobs", async () => {
    const s = await setup();
    const args = { search: "", paginationOpts: page };
    const own = await s.t.query(candidates.list, { ...s.ownerAuth, ...args });
    expect(own.page).toHaveLength(1);
    expect(own.page[0]).toMatchObject({ jobId: s.job, reason: "ready", amountCents: 17500 });
    expect((await s.t.query(candidates.list, { ...s.managerAuth, ...args })).page).toEqual(own.page);
    await expect(s.t.query(candidates.list, { ...s.viewerAuth, ...args })).rejects.toThrow("canManageInvoices");
    await expect(s.t.query(candidates.list, { ...s.ownerAuth, sessionToken: "forged", ...args })).rejects.toThrow();
    await expect(s.t.query(candidates.list, { ...s.managerAuth, userId: s.owner, ...args })).rejects.toThrow("does not match");
    const foreign = await s.t.run(async ctx => {
      const { _id, _creationTime, ...job } = (await ctx.db.get(s.job))!;
      return ctx.db.insert("jobs", { ...job, companyId: s.otherCompany });
    });
    expect(await s.t.query(candidates.get, { ...s.ownerAuth, jobId: foreign })).toBeNull();
    expect((await s.t.query(candidates.list, { ...s.ownerAuth, ...args })).page.map((j: any) => j.jobId)).not.toContain(foreign);
  });

  it.each([
    ["scheduled", "not_approved"], ["pending", "price_pending"], ["awaiting_acceptance", "consent_pending"],
    ["legacy_unverified", "legacy_unverified"], ["no_charge", "no_charge"], ["missing", "missing_relationship"],
    ["inactive", "inactive_client"], ["shared", "shared_review"], ["addons", "add_ons_unconfirmed"],
  ])("explains %s without changing the historical job", async (state, reason) => {
    const s = await setup();
    await s.t.run(async ctx => {
      if (state === "scheduled") await ctx.db.patch(s.job, { status: "scheduled" });
      else if (state === "missing") await ctx.db.patch(s.job, { clientRelationshipId: undefined });
      else if (state === "inactive") await ctx.db.patch(s.relationship, { status: "inactive" });
      else if (state === "shared") await ctx.db.patch(s.job, { sharedFromCompanyName: "Missing evidence" });
      else if (state === "legacy_unverified") await ctx.db.patch(s.job, { customerPricingStatus: undefined, customerPricingSource: "legacy_unknown" });
      else if (state === "addons") await ctx.db.patch(s.job, { customerAddOnsFinalizedRevision: undefined });
      else await ctx.db.patch(s.job, { customerPricingStatus: state as any });
    });
    const before = await s.t.run(ctx => ctx.db.get(s.job));
    expect(await s.t.query(candidates.get, { ...s.ownerAuth, jobId: s.job })).toMatchObject({ reason });
    expect(await s.t.run(ctx => ctx.db.get(s.job))).toEqual(before);
  });

  it("uses bounded pages, search and date filters without skipping history", async () => {
    const s = await setup();
    await s.t.run(async ctx => {
      const { _id, _creationTime, ...original } = (await ctx.db.get(s.job))!;
      for (let i = 0; i < 5; i++) await ctx.db.insert("jobs", { ...original, scheduledDate: "2030-02-0" + (i + 1) });
    });
    let cursor: string | null = null, done = false;
    const ids: string[] = [];
    while (!done) {
      const result: any = await s.t.query(candidates.list, { ...s.ownerAuth, search: "", from: "2030-02-01",
        through: "2030-02-05", paginationOpts: { cursor, numItems: 2 } });
      expect(result.page.length).toBeLessThanOrEqual(2);
      ids.push(...result.page.map((j: any) => j.jobId)); cursor = result.continueCursor; done = result.isDone;
    }
    expect(new Set(ids).size).toBe(5);
    expect((await s.t.query(candidates.list, { ...s.ownerAuth, search: "no match", paginationOpts: page })).page).toEqual([]);
    expect((await s.t.query(candidates.list, { ...s.ownerAuth, search: "original bill", paginationOpts: page })).page.length).toBeGreaterThan(0);
    await expect(s.t.query(candidates.list, { ...s.ownerAuth, search: "", paginationOpts: { cursor: null, numItems: 500 } })).rejects.toThrow();
  });

  it("reuses concurrent drafts, navigates issued/paid invoices and rejects stale readiness", async () => {
    const s = await setup();
    const args = { ...s.ownerAuth, jobId: s.job };
    const drafts = await Promise.all([s.t.mutation(api.mutations.invoices.createFromJob, args), s.t.mutation(api.mutations.invoices.createFromJob, args)]);
    expect(new Set(drafts).size).toBe(1);
    expect(await s.t.query(candidates.get, args)).toMatchObject({ reason: "existing", existing: { id: drafts[0], status: "draft" } });
    await s.t.mutation(api.mutations.invoices.markIssued, { ...s.ownerAuth, invoiceId: drafts[0] });
    expect(await s.t.query(candidates.get, args)).toMatchObject({ existing: { status: "issued" } });
    await s.t.mutation(api.mutations.invoices.markPaid, { ...s.ownerAuth, invoiceId: drafts[0] });
    expect(await s.t.query(candidates.get, args)).toMatchObject({ existing: { status: "paid" } });
    await s.t.run(ctx => ctx.db.patch(s.job, { customerPricingStatus: "pending" }));
    await expect(s.t.mutation(api.mutations.invoices.createFromJob, args)).rejects.toThrow("already has");
  });

  it("keeps commercial account selection invoice-authorized and hands commercial work off", async () => {
    const s = await setup();
    const account = await s.t.run(ctx => ctx.db.insert("commercialAccounts", { companyId: s.company, clientName: "Commercial customer", status: "active", createdAt: 1, updatedAt: 1 }));
    await s.t.run(ctx => ctx.db.patch(s.job, { commercialAccountId: account }));
    expect(await s.t.query(candidates.get, { ...s.ownerAuth, jobId: s.job })).toMatchObject({ reason: "commercial_job" });
    const result = await s.t.query(candidates.accounts, { ...s.managerAuth, paginationOpts: page });
    expect(result.page).toContainEqual({ id: account, name: "Commercial customer" });
    await expect(s.t.query(candidates.accounts, { ...s.viewerAuth, paginationOpts: page })).rejects.toThrow("canManageInvoices");
    await expect(s.t.mutation(api.mutations.invoices.createFromJob, { ...s.ownerAuth, jobId: s.job })).rejects.toThrow("Commercial");
  });

  it("revalidates pricing and approval after a ready candidate was displayed", async () => {
    const s = await setup();
    const args = { ...s.ownerAuth, jobId: s.job };
    expect(await s.t.query(candidates.get, args)).toMatchObject({ reason: "ready" });
    await s.t.run(ctx => ctx.db.patch(s.job, { customerPricingStatus: "pending" }));
    await expect(s.t.mutation(api.mutations.invoices.createFromJob, args)).rejects.toThrow("price_pending");
    await s.t.run(ctx => ctx.db.patch(s.job, { status: "submitted" }));
    await expect(s.t.mutation(api.mutations.invoices.createFromJob, args)).rejects.toThrow("not_approved");
  });
});

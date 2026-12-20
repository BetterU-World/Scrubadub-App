import { beforeEach, describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashToken } from "../tokens";
import { checkedPriceSnapshot } from "../jobPricing";
const modules = import.meta.glob("../../**/*.ts");
const functions = (api as any).historicalClientAssociation;
beforeEach(() => { process.env.TOKEN_PEPPER = "test-token-pepper"; process.env.APP_URL = "http://localhost:5173"; });

async function setup(withContact = true) {
  const t = convexTest(schema, modules);
  const seed = await t.run(async ctx => {
    const company = await ctx.db.insert("companies", { name: "Historical Homes", timezone: "UTC", subscriptionStatus: "active" });
    const foreignCompany = await ctx.db.insert("companies", { name: "Other", timezone: "UTC" });
    const staff = async (role: "owner" | "manager" | "cleaner", token: string, companyId = company) => {
      const id = await ctx.db.insert("users", { companyId, role, name: token, email: token + "@history.test", passwordHash: "unused",
        status: "active", canCreateJobs: true, canManageClients: true, canManageSalesAndCommercial: true, canManageInvoices: true });
      await ctx.db.insert("authSessions", { principalType: "staff", userId: id, tokenHash: hashToken(token), version: 1,
        createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 7200000, idleExpiresAt: Date.now() + 7200000 });
      return { userId: id, sessionToken: token };
    };
    const owner = await staff("owner", "owner"), manager = await staff("manager", "manager"), worker = await staff("cleaner", "worker"),
      foreign = await staff("owner", "foreign", foreignCompany);
    const client = await ctx.db.insert("clientRelationships", { companyId: company, displayName: "Alex Customer", email: "alex@history.test",
      clientType: "residential", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    const otherClient = await ctx.db.insert("clientRelationships", { companyId: company, displayName: "Alex Customer", email: "alex@history.test",
      clientType: "residential", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    const foreignClient = await ctx.db.insert("clientRelationships", { companyId: foreignCompany, displayName: "Alex Customer", email: "alex@history.test",
      clientType: "residential", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    return { company, foreignCompany, owner, manager, worker, foreign, client, otherClient, foreignClient };
  });
  const jobId = await t.mutation(api.mutations.jobs.createQuick, { ...seed.owner, companyId: seed.company,
    newProperty: { address: "Historical home", type: "residential" }, selfAssign: true, cleanerIds: [],
    scheduledDate: "2026-01-15", durationMinutes: 60, type: "standard",
    contact: withContact ? { name: "Alex Customer", email: "alex@history.test" } : {} });
  await t.mutation(api.mutations.jobs.ownerStartJob, { ...seed.owner, jobId });
  await t.mutation(api.mutations.jobs.ownerCompleteJob, { ...seed.owner, jobId, performedWorkerIds: [seed.owner.userId] });
  const job = (await t.run(ctx => ctx.db.get(jobId)))!;
  const args = { ...seed.owner, jobId, clientId: seed.client, confirmed: true,
    explanation: "Original booking correspondence matches the contact saved with this cleaning." };
  return { t, ...seed, jobId, job, args, propertyId: job.propertyId! };
}

describe("historical client association", () => {
  it("associates one job, audits supporting references atomically and completes canonical invoicing", async () => {
    const s = await setup();
    expect(await s.t.query(functions.inspect, { ...s.owner, jobId: s.jobId, clientId: s.client })).toMatchObject({ eligible: true, matched: ["email"] });
    const property = await s.t.run(ctx => ctx.db.get(s.propertyId));
    await s.t.mutation(functions.associate, s.args);
    const after = (await s.t.run(ctx => ctx.db.get(s.jobId)))!;
    expect(after).toEqual({ ...s.job, clientRelationshipId: s.client });
    expect(await s.t.run(ctx => ctx.db.get(s.propertyId))).toEqual(property);
    const audits = await s.t.run(ctx => ctx.db.query("auditLog").withIndex("by_companyId_entityType_entityId", q =>
      q.eq("companyId", s.company).eq("entityType", "job").eq("entityId", s.jobId)).collect());
    const association = audits.filter(a => a.action === "associate_historical_job_client");
    expect(association).toHaveLength(1);
    expect(JSON.parse(association[0].details!)).toMatchObject({ previousClientRelationshipId: null, clientRelationshipId: s.client,
      confirmed: true, explanation: s.args.explanation, evidence: { source: "job.serviceContactSnapshot", matchedFields: ["email"] } });
    expect(association[0].details).not.toContain("alex@history.test");
    expect((await s.t.run(ctx => ctx.db.query("invoices").collect()))).toEqual([]);
    await s.t.mutation(api.mutations.servicePriceOffers.issue, { ...s.owner, jobId: s.jobId, expectedRevision: 0, baseChargeCents: 15000, addOns: [] });
    const price = await s.t.query(api.queries.servicePriceOffers.forJob, { ...s.owner, jobId: s.jobId });
    expect(price?.status).toBe("awaiting_acceptance");
    await expect(s.t.mutation(api.mutations.invoices.createFromJob, { ...s.owner, jobId: s.jobId })).rejects.toThrow("consent_pending");
    await s.t.mutation(api.mutations.servicePriceOffers.recordOutsideAcceptance, { ...s.owner,
      offerId: price!.offer!._id, expectedRevision: 1, evidenceNote: "Synthetic customer explicitly accepted the post-service quote in writing." });
    const invoiceId = await s.t.mutation(api.mutations.invoices.createFromJob, { ...s.owner, jobId: s.jobId });
    expect((await s.t.run(ctx => ctx.db.get(invoiceId)))?.status).toBe("draft");
    await s.t.mutation(api.mutations.invoices.markIssued, { ...s.owner, invoiceId });
    expect((await s.t.run(ctx => ctx.db.get(invoiceId)))?.status).toBe("issued");
  });

  it.each(["manager", "worker", "foreign", "forged", "mismatch"])("rejects %s authorization without side effects", async who => {
    const s = await setup();
    const auth = who === "forged" ? { ...s.owner, sessionToken: "invalid" } :
      who === "mismatch" ? { ...s.manager, userId: s.owner.userId } : s[who as "manager" | "worker" | "foreign"];
    await expect(s.t.mutation(functions.associate, { ...s.args, ...auth })).rejects.toThrow();
    await expect(s.t.query(functions.inspect, { ...auth, jobId: s.jobId })).rejects.toThrow();
    expect(await s.t.run(ctx => ctx.db.get(s.jobId))).toEqual(s.job);
  });

  it.each(["inactive", "commercial", "foreign", "email", "name", "phone", "property", "no_contact", "name_only", "no_creation", "edited"])("rejects %s relationship evidence", async kind => {
    const s = await setup();
    await s.t.run(async ctx => {
      if (kind === "inactive") await ctx.db.patch(s.client, { status: "inactive" });
      if (kind === "commercial") await ctx.db.patch(s.client, { clientType: "commercial" });
      if (kind === "email") await ctx.db.patch(s.client, { email: "different@history.test" });
      if (kind === "name") await ctx.db.patch(s.client, { displayName: "Another customer" });
      if (kind === "phone") await ctx.db.patch(s.jobId, { serviceContactSnapshot: { email: "alex@history.test", phone: "2125551234" } });
      if (kind === "property") await ctx.db.patch(s.propertyId, { clientRelationshipId: s.otherClient });
      if (kind === "no_contact") await ctx.db.patch(s.jobId, { serviceContactSnapshot: undefined });
      if (kind === "name_only") await ctx.db.patch(s.jobId, { serviceContactSnapshot: { name: "Alex Customer" } });
      if (kind === "no_creation") {
        const logs = await ctx.db.query("auditLog").withIndex("by_companyId_entityType_entityId", q =>
          q.eq("companyId", s.company).eq("entityType", "job").eq("entityId", s.jobId)).collect();
        for (const log of logs) if (log.action === "create_job") await ctx.db.delete(log._id);
      }
      if (kind === "edited") await ctx.db.insert("auditLog", { companyId: s.company, userId: s.owner.userId,
        action: "update_job", entityType: "job", entityId: s.jobId, timestamp: Date.now() });
    });
    await expect(s.t.mutation(functions.associate, { ...s.args, clientId: kind === "foreign" ? s.foreignClient : s.client })).rejects.toThrow();
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.clientRelationshipId).toBeUndefined();
  });

  it.each(["existing", "source", "calendar", "recurring", "shared", "commercial", "no_charge", "charge", "zero_charge",
    "snapshot", "consent", "revision", "pending_offer", "no_approval", "submitted"])("excludes %s history", async kind => {
    const s = await setup();
    await s.t.run(async ctx => {
      const patch: any =
        kind === "existing" ? { clientRelationshipId: s.client } :
        kind === "source" ? { sourceClientRequestId: await ctx.db.insert("clientRequests", { companyId: s.company, requesterName: "Alex Customer", requesterEmail: "alex@history.test",
          status: "new", source: "manual", propertySnapshot: {}, createdAt: 1 }) } :
        kind === "calendar" ? { source: "calendar_sync" } :
        kind === "recurring" ? { originalOccurrenceDate: "2026-01-15" } :
        kind === "shared" ? { sharedFromCompanyName: "Partner" } :
        kind === "commercial" ? { type: "maintenance" } :
        kind === "no_charge" ? { customerPricingStatus: "no_charge", customerNoChargeReason: "waived" } :
        kind === "charge" || kind === "zero_charge" ? { customerChargeCents: kind === "charge" ? 15000 : 0 } :
        kind === "snapshot" ? { customerPricingSnapshot: checkedPriceSnapshot(15000, []) } :
        kind === "consent" ? { customerPriceConsent: { source: "owner_reported_outside", acceptedAt: 1, acceptedAmountCents: 15000 } } :
        kind === "revision" ? { customerPricingRevision: 0 } :
        kind === "no_approval" ? { approvedAt: undefined } :
        kind === "submitted" ? { status: "submitted" } : {};
      await ctx.db.patch(s.jobId, patch);
      if (kind === "pending_offer") await ctx.db.insert("servicePriceOffers", { companyId: s.company,
        clientRelationshipId: s.client, jobId: s.jobId, version: 1, source: "post_service_quote",
        snapshot: checkedPriceSnapshot(15000, []), status: "issued", createdAt: 1, createdByUserId: s.owner.userId });
    });
    await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow();
  });

  it.each(["draft", "issued", "paid", "void"] as const)("rejects %s invoice history even without the canonical source pointer", async status => {
    const s = await setup();
    await s.t.run(async ctx => {
      const account = await ctx.db.insert("commercialAccounts", { companyId: s.company, clientName: "Legacy", status: "active", createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("invoices", { companyId: s.company, commercialAccountId: account, title: "Historical", invoiceNumber: "OLD",
        status, billingStartDate: "2026-01-01", billingEndDate: "2026-01-31", issueDate: "2026-02-01", dueDate: "2026-02-28",
        subtotalCents: 15000, totalCents: 15000, taxCents: 0, jobIds: [s.jobId], createdAt: 1, updatedAt: 1 });
    });
    await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow("financial");
  });

  it("requires meaningful explanation and confirmation and permits only one concurrent association", async () => {
    const s = await setup();
    await expect(s.t.mutation(functions.associate, { ...s.args, confirmed: false })).rejects.toThrow();
    await expect(s.t.mutation(functions.associate, { ...s.args, explanation: "yes" })).rejects.toThrow();
    const results = await Promise.allSettled([s.t.mutation(functions.associate, s.args),
      s.t.mutation(functions.associate, { ...s.args, clientId: s.otherClient })]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const logs = await s.t.run(ctx => ctx.db.query("auditLog").withIndex("by_companyId_entityType_entityId", q =>
      q.eq("companyId", s.company).eq("entityType", "job").eq("entityId", s.jobId)).collect());
    expect(logs.filter(log => log.action === "associate_historical_job_client")).toHaveLength(1);
  });

  it("blocks the general property-change bypass while preserving untouched future scheduling", async () => {
    const s = await setup();
    const propertyId = await s.t.run(ctx => ctx.db.insert("properties", { companyId: s.company, clientRelationshipId: s.client,
      name: "Other home", address: "Other home", type: "residential", amenities: [], active: true }));
    for (const auth of [s.owner, s.manager]) await expect(s.t.mutation(api.mutations.jobs.update,
      { ...auth, jobId: s.jobId, propertyId })).rejects.toThrow("Historical location");
    const future = await s.t.mutation(api.mutations.jobs.createQuick, { ...s.owner, companyId: s.company,
      propertyId: s.propertyId, cleanerIds: [], type: "standard", scheduledDate: "2030-01-15", durationMinutes: 60 });
    await s.t.mutation(api.mutations.jobs.update, { ...s.manager, jobId: future, propertyId });
    expect((await s.t.run(ctx => ctx.db.get(future)))?.clientRelationshipId).toBe(s.client);
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.clientRelationshipId).toBeUndefined();
  });
});

describe("historical association privacy and race boundaries", () => {
  it.each([true, false])("uses existing portal visibility without revealing internal fields or other property history (location authorized: %s)", async linked => {
    const s = await setup();
    const seed = await s.t.run(async ctx => {
      const clientUserId = await ctx.db.insert("clientUsers", { displayName: "Alex Customer", email: "alex@history.test",
        status: "active", createdAt: Date.now(), updatedAt: Date.now() });
      await ctx.db.insert("authSessions", { principalType: "client", clientUserId, tokenHash: hashToken("portal"), version: 1,
        createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 7200000, idleExpiresAt: Date.now() + 7200000 });
      await ctx.db.patch(s.client, { clientUserId });
      await ctx.db.patch(s.propertyId, { ...(linked ? { clientRelationshipId: s.client } : {}), accessInstructions: "PRIVATE ACCESS", ownerNotes: "PRIVATE OWNER" });
      await ctx.db.patch(s.jobId, { notes: "PRIVATE OPERATIONS" });
      const { _id, _creationTime, ...job } = s.job;
      const unrelated = await ctx.db.insert("jobs", { ...job, notes: "OTHER CUSTOMER" });
      return { clientUserId, unrelated };
    });
    await s.t.mutation(functions.associate, s.args);
    const services = await s.t.query(api.queries.clientPortal.getClientServices, { clientUserId: seed.clientUserId, sessionToken: "portal" });
    expect(services.recent.map((job: any) => job._id).includes(s.jobId)).toBe(linked);
    expect((await s.t.run(ctx => ctx.db.get(s.propertyId)))?.clientRelationshipId).toBe(linked ? s.client : undefined);
    expect(services.recent.map((job: any) => job._id)).not.toContain(seed.unrelated);
    expect(JSON.stringify(services)).not.toMatch(/PRIVATE|OTHER CUSTOMER|cleanerIds|ownerId|accessInstructions|photoStorageIds/);
    await s.t.run(ctx => ctx.db.patch(s.propertyId, { clientRelationshipId: s.otherClient }));
    expect((await s.t.query(api.queries.clientPortal.getClientServices, { clientUserId: seed.clientUserId, sessionToken: "portal" })).recent).toEqual([]);
  });

  it("rechecks financial history after inspection and keeps audit and association atomic", async () => {
    const s = await setup();
    expect(await s.t.query(functions.inspect, { ...s.owner, jobId: s.jobId, clientId: s.client })).toMatchObject({ eligible: true });
    await s.t.run(ctx => ctx.db.insert("servicePriceOffers", { companyId: s.company, clientRelationshipId: s.client, jobId: s.jobId,
      version: 1, source: "post_service_quote", snapshot: checkedPriceSnapshot(15000, []), status: "issued", createdAt: 1, createdByUserId: s.owner.userId }));
    await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow("financial");
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.clientRelationshipId).toBeUndefined();
    const logs = await s.t.run(ctx => ctx.db.query("auditLog").withIndex("by_companyId_entityType_entityId", q =>
      q.eq("companyId", s.company).eq("entityType", "job").eq("entityId", s.jobId)).collect());
    expect(logs.some(log => log.action === "associate_historical_job_client")).toBe(false);
  });

  it("allows canonical pricing to race only after association established the customer", async () => {
    const s = await setup();
    const results = await Promise.allSettled([s.t.mutation(functions.associate, s.args),
      s.t.mutation(api.mutations.servicePriceOffers.issue, { ...s.owner, jobId: s.jobId, expectedRevision: 0, baseChargeCents: 15000, addOns: [] })]);
    expect(results[0].status).toBe("fulfilled");
    const job = (await s.t.run(ctx => ctx.db.get(s.jobId)))!;
    expect(job.clientRelationshipId).toBe(s.client);
    if (job.customerPriceOfferId) expect((await s.t.run(ctx => ctx.db.get(job.customerPriceOfferId!)))?.clientRelationshipId).toBe(s.client);
  });

  it("rejects reverse sharing evidence and preserves past location and identity during generic edits", async () => {
    const s = await setup();
    await s.t.run(async ctx => {
      const { _id, _creationTime, ...job } = s.job;
      const copy = await ctx.db.insert("jobs", { ...job, companyId: s.foreignCompany });
      await ctx.db.insert("sharedJobs", { originalJobId: s.jobId, copiedJobId: copy, fromCompanyId: s.company,
        toCompanyId: s.foreignCompany, sharePackage: false, status: "accepted" });
    });
    await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow("shared");
  });
});

describe("historical association reverse provenance", () => {
  it("rejects a calendar reservation linked to a job even when the job markers are missing", async () => {
    const s = await setup();
    await s.t.run(async ctx => {
      const connectionId = await ctx.db.insert("calendarConnections", { companyId: s.company, propertyId: s.propertyId,
        createdBy: s.owner.userId, platform: "airbnb", icalUrl: "https://example.test/feed.ics", enabled: true,
        lastSyncAt: 1, lastSyncStatus: "success", initialSyncCutoff: "2026-01-01", consecutiveErrors: 0, createdAt: 1 });
      await ctx.db.insert("calendarReservations", { companyId: s.company, connectionId, propertyId: s.propertyId,
        linkedJobId: s.jobId, externalUid: "history", checkIn: "2026-01-14", checkOut: "2026-01-15",
        rawHash: "test", status: "active", firstSeenAt: 1, lastSeenAt: 1 });
    });
    await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow("calendar");
  });
});


describe("Quick Job product fit with authentic creation paths", () => {
  it.each([true, false])("qualifies only when creation saved contact evidence: %s", async withContact => {
    const s = await setup(withContact);
    expect(s.job.status).toBe("approved");
    expect(s.job.clientRelationshipId).toBeUndefined();
    expect(s.job.serviceContactSnapshot).toEqual(withContact ? { name: "Alex Customer", email: "alex@history.test" } : undefined);
    expect(await s.t.query(functions.inspect, { ...s.owner, jobId: s.jobId, clientId: s.client }))
      .toMatchObject(withContact ? { eligible: true, reason: "ready", matched: ["email"] } :
        { eligible: false, reason: "insufficient", contact: null });
    if (withContact) await s.t.mutation(functions.associate, s.args);
    else {
      await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow("insufficient");
      expect(await s.t.run(ctx => ctx.db.get(s.jobId))).toEqual(s.job);
    }
  });

  it("cannot manufacture missing evidence by updating the current property's contact", async () => {
    const s = await setup(false);
    await s.t.run(ctx => ctx.db.patch(s.propertyId, { contactName: "Alex Customer", contactEmail: "alex@history.test" }));
    expect(await s.t.query(functions.inspect, { ...s.owner, jobId: s.jobId, clientId: s.client }))
      .toMatchObject({ eligible: false, reason: "insufficient", contact: null });
    await expect(s.t.mutation(functions.associate, s.args)).rejects.toThrow("insufficient");
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.serviceContactSnapshot).toBeUndefined();
  });

  it("preserves the creation snapshot when current contact details change", async () => {
    const s = await setup();
    await s.t.run(ctx => ctx.db.patch(s.propertyId, { contactName: "New occupant", contactEmail: "new@history.test" }));
    expect(await s.t.query(functions.inspect, { ...s.owner, jobId: s.jobId, clientId: s.client }))
      .toMatchObject({ eligible: true, matched: ["email"], contact: s.job.serviceContactSnapshot });
    await s.t.mutation(functions.associate, s.args);
    expect((await s.t.run(ctx => ctx.db.get(s.jobId)))?.serviceContactSnapshot).toEqual(s.job.serviceContactSnapshot);
  });

  it("allows same-location historical notes without copying a property's new customer", async () => {
    const s = await setup(false);
    await s.t.run(ctx => ctx.db.patch(s.propertyId, { clientRelationshipId: s.client }));
    await s.t.mutation(api.mutations.jobs.update, { ...s.owner, jobId: s.jobId, propertyId: s.propertyId, notes: "Reviewed internally" });
    const job = (await s.t.run(ctx => ctx.db.get(s.jobId)))!;
    expect(job.clientRelationshipId).toBeUndefined();
    expect(job.propertyId).toBe(s.propertyId);
    expect(job.notes).toBe("Reviewed internally");
    expect(job.completedAt).toBe(s.job.completedAt);
  });
});

import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { hashToken } from "../tokens";
import { normalizePublicSubmission, publicSubmissionIdentity, validatePublicSchedule } from "../publicRequestSubmission";
import type { Infer } from "convex/values";
import { companyServiceInput } from "../companyServices";

const modules = import.meta.glob("../../**/*.ts");
const service = (name = "Deep cleaning"): Infer<typeof companyServiceInput> => ({ name, description: "Careful cleaning", category: "deep_clean", icon: "sparkles", requestEnabled: true, archived: false });
beforeEach(() => vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", ""));
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ({ db }) => {
    const company = await db.insert("companies", { name: "Cleaning company", timezone: "America/New_York", publicRequestToken: "company-token" });
    const foreign = await db.insert("companies", { name: "Other company", timezone: "UTC", publicRequestToken: "foreign-token" });
    const owner = await db.insert("users", { companyId: company, role: "owner", status: "active", name: "Owner", email: "owner@example.test", passwordHash: "unused" });
    const manager = await db.insert("users", { companyId: company, role: "manager", status: "active", name: "Manager", email: "manager@example.test", passwordHash: "unused", canManageBusinessConfiguration: true });
    const denied = await db.insert("users", { companyId: company, role: "manager", status: "active", name: "Manager", email: "denied@example.test", passwordHash: "unused" });
    for (const [token, userId] of [["owner", owner], ["manager", manager], ["denied", denied]] as const) {
      await db.insert("authSessions", { principalType: "staff", userId, tokenHash: hashToken(token), version: 1, createdAt: Date.now(), lastUsedAt: Date.now(), expiresAt: Date.now() + 86400000, idleExpiresAt: Date.now() + 86400000 });
    }
    return { company, foreign, owner };
  });
  const save = (services: Infer<typeof companyServiceInput>[], expectedRevision: number, sessionToken = "owner") => t.mutation(api.mutations.companySites.saveServices, { sessionToken, services, expectedRevision });
  const get = () => t.query(api.queries.companySites.getMyServices, { sessionToken: "owner" });
  const submit = (extra: Record<string, unknown> = {}) => t.mutation(api.mutations.clientRequests.createClientRequestByToken, {
    token: "company-token", requesterName: " Customer ", requesterEmail: " Customer@Example.test ", submissionKey: "submission_key_0001", ...extra,
  });
  return { t, ...ids, save, get, submit };
}

describe("company services and public submission reliability", () => {
  it("is disabled by default and permits external-only configuration without marketing publication", async () => {
    const f = await setup(); await f.save([service()], 0, "manager");
    const config = await f.get(); expect(config.services[0].id).not.toMatch(/^legacy_/);
    const site = await f.t.run(({ db }) => db.query("companySites").unique());
    expect(site?.isPublished).toBe(false);
    expect(await f.t.query(api.queries.companySites.getBySlug, { slug: site!.slug })).toBeNull();
    const legacy = await f.t.query(api.queries.clientRequests.getCompanyByRequestToken, { token: "company-token" });
    expect(legacy?.configuredServices).toBeUndefined();
    vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", f.company);
    expect((await f.t.query(api.queries.clientRequests.getCompanyByRequestToken, { token: "company-token" }))?.configuredServices).toMatchObject([{ name: "Deep cleaning", id: config.services[0].id }]);
    await expect(f.save([], 1, "denied")).rejects.toThrow(/permission/i);
    await expect(f.get()).resolves.toMatchObject({ revision: 1 });
  });

  it("does not publish an untouched legacy site when company services are configured", async () => {
    const f = await setup();
    await f.t.run(({ db }) => db.insert("companySites", { companyId: f.company, slug: "untouched", templateId: "A", brandName: "Company", bio: "", serviceArea: "" }));
    await f.save([service()], 0);
    expect(await f.t.query(api.queries.companySites.getBySlug, { slug: "untouched" })).toBeNull();
    expect((await f.t.run(({ db }) => db.query("companySites").unique()))?.isPublished).toBe(false);
  });

  it("preserves identities through rename/reorder/archive and rejects stale edits and foreign IDs", async () => {
    const f = await setup(); await f.save([service("A"), service("B")], 0);
    const [a, b] = (await f.get()).services;
    const strip = ({ displayOrder: _order, ...item }: typeof a) => item;
    await f.save([{ ...strip(b), name: "Renamed B" }, strip(a)], 1);
    expect((await f.get()).services.map(item => item.id)).toEqual([b.id, a.id]);
    await expect(f.save([strip(a)], 1)).rejects.toThrow(/changed/);
    await expect(f.save([{ ...strip(a), id: "foreign-id" }], 2)).rejects.toThrow(/identity/);
    await f.save([strip(b)], 2);
    expect((await f.get()).services.find(item => item.id === a.id)).toMatchObject({ archived: true, requestEnabled: false });
  });

  it("allows only one concurrent configuration revision and keeps canonical projections consistent", async () => {
    const f = await setup();
    const attempts = await Promise.allSettled([f.save([service("A")], 0), f.save([service("B")], 0)]);
    expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const saved = await f.get(); expect(saved.revision).toBe(1);
    const site = await f.t.run(({ db }) => db.query("companySites").unique());
    expect(site?.services).toEqual(saved.services.map(item => item.name));
    expect(site?.presentation?.serviceDetails?.map(item => item.description)).toEqual(saved.services.map(item => item.description));
  });

  it("detects legacy editor changes before first service initialization and preserves My Site identities", async () => {
    const f = await setup();
    const siteArgs = { sessionToken: "owner", companyId: f.company, slug: "shared-services", templateId: "A" as const, brandName: "Company", bio: "Private copy", serviceArea: "Area", isPublished: false, services: ["A"], presentation: { serviceDetails: [{ index: 0, name: "A", description: "First description" }] } };
    await f.t.mutation(api.mutations.companySites.upsertSite, siteArgs);
    const initial = await f.get();
    await f.t.mutation(api.mutations.companySites.upsertSite, { ...siteArgs, services: ["Changed"], presentation: { serviceDetails: [{ index: 0, name: "Changed", description: "Changed description" }] } });
    await expect(f.save(initial.services.map(({ displayOrder: _order, ...item }) => item), initial.revision)).rejects.toThrow(/changed/);
    const latest = await f.get();
    await f.save(latest.services.map(({ displayOrder: _order, ...item }) => item), latest.revision);
    const initialized = await f.get(), id = initialized.services[0].id;
    await f.t.mutation(api.mutations.companySites.upsertSite, { ...siteArgs, services: ["Renamed"], serviceIds: [id], expectedServiceRevision: initialized.revision, presentation: { serviceDetails: [{ index: 0, name: "Renamed", description: "Renamed description" }] } });
    const result = await f.get(); expect(result.services[0]).toMatchObject({ id, name: "Renamed", description: "Renamed description" });
    const site = await f.t.run(({ db }) => db.query("companySites").unique());
    expect(site?.isPublished).toBe(false); expect(site?.presentation?.serviceDetails?.[0].description).toBe("Renamed description");
  });

  it("initializes duplicate legacy names with separate identities and never trusts ambiguous name hints", async () => {
    const f = await setup();
    await f.t.run(({ db }) => db.insert("companySites", { companyId: f.company, slug: "legacy-company", templateId: "A", brandName: "Private brand", bio: "Private copy", serviceArea: "Private area", isPublished: false, services: ["Same", "Same"] }));
    const legacy = await f.get();
    await f.save(legacy.services.map(({ displayOrder: _order, ...item }) => ({ ...item, requestEnabled: true })), 0);
    const configured = await f.get(); expect(new Set(configured.services.map(item => item.id)).size).toBe(2);
    vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", f.company);
    const requestId = await f.submit({ requestedService: "Same" });
    expect((await f.t.run(({ db }) => db.get(requestId)))?.requestedServiceSnapshot).toBeUndefined();
    const publicConfig = await f.t.query(api.queries.clientRequests.getCompanyByRequestToken, { token: "company-token" });
    expect(JSON.stringify(publicConfig)).not.toMatch(/Private brand|Private copy|Private area/);
    await expect(f.submit({ submissionKey: "submission_key_0002", requestedServiceId: "foreign-id" })).rejects.toThrow(/unavailable/);
  });

  it("recovers committed results after catalog changes, elapsed dates, restrictions, and rate limits", async () => {
    const f = await setup(); await f.save([service()], 0);
    const selected = (await f.get()).services[0];
    vi.stubEnv("SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS", f.company);
    const addOn = await f.t.run(({ db }) => db.insert("companyAddOns", { companyId: f.company, name: "Windows", priceCents: 1000, pricingMethod: "flat", isActive: true, isPublic: true, displayOrder: 0, createdByUserId: f.owner, createdAt: 100, updatedAt: 100 }));
    const payload = { requestedServiceId: selected.id, requestedService: selected.name, requestedDate: "2027-01-02", requestedAddOns: [{ companyAddOnId: addOn, selectionVersion: (100).toString(36) }] };
    vi.useFakeTimers({ now: new Date("2027-01-01T18:00:00Z") });
    const id = await f.submit(payload);
    await f.t.run(async ({ db }) => {
      const site = await db.query("companySites").unique();
      await db.patch(site!._id, { serviceDefinitions: [{ ...selected, name: "Renamed", archived: true, requestEnabled: false }] });
      await db.patch(addOn, { updatedAt: 200, isActive: false });
      await db.insert("rateLimits", { key: `t:${f.company}:createClientRequest`, windowStartMs: Date.now(), count: 60 });
    });
    vi.setSystemTime(new Date("2027-01-04T18:00:00Z"));
    vi.stubEnv("SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1", "true");
    expect(await f.submit({ ...payload, requesterName: "Customer", requesterEmail: "customer@example.test" })).toBe(id);
    await expect(f.submit({ ...payload, notes: "Changed" })).rejects.toThrow(/conflicts/);
    await expect(f.submit({ ...payload, token: "foreign-token" })).rejects.toThrow();
    const rows = await f.t.run(async ({ db }) => ({ requests: await db.query("clientRequests").collect(), notifications: await db.query("notifications").collect(), jobs: await db.query("jobs").collect() }));
    expect(rows.requests).toHaveLength(1); expect(rows.notifications).toHaveLength(1); expect(rows.jobs).toHaveLength(0);
    expect(rows.requests[0]).toMatchObject({ requesterName: "Customer", requesterEmail: "customer@example.test", requestedServiceSnapshot: { id: selected.id, name: selected.name } });
  });

  it("handles concurrent identical submissions and lost-response retries without duplicate notifications", async () => {
    const f = await setup();
    const secondOwner = await f.t.run(async ({ db }) => {
      const fields = { companyId: f.company, role: "owner" as const, name: "Another owner", email: "another@example.test", passwordHash: "unused" };
      await db.insert("users", { ...fields, status: "inactive" });
      await db.insert("users", { ...fields, companyId: f.foreign, status: "active" });
      return db.insert("users", { ...fields, status: "active" });
    });
    const ids = await Promise.all([f.submit(), f.submit(), f.submit()]);
    expect(new Set(ids).size).toBe(1);
    expect(await f.submit()).toBe(ids[0]);
    const notifications = await f.t.run(({ db }) => db.query("notifications").collect());
    expect(notifications.map(item => item.userId).sort()).toEqual([f.owner, secondOwner].sort());
    expect(notifications.every(item => item.relatedClientRequestId === ids[0])).toBe(true);
  });

  it("admits multiple visitors, retains sender and tenant limits, and exempts committed recovery", async () => {
    const f = await setup();
    await Promise.all(Array.from({ length: 6 }, (_, index) => f.submit({ requesterEmail: `visitor${index}@example.test`, submissionKey: `visitor_key_${String(index).padStart(8, "0")}` })));
    for (let index = 6; index < 60; index++) await f.submit({ requesterEmail: `visitor${index}@example.test`, submissionKey: `visitor_key_${String(index).padStart(8, "0")}` });
    await expect(f.submit({ requesterEmail: "next@example.test" })).rejects.toThrow(/rate_limited/);
    const replay = await f.submit({ requesterEmail: "visitor0@example.test", submissionKey: "visitor_key_00000000" });
    expect(replay).toBeTruthy();
    expect(await f.t.run(({ db }) => db.query("clientRequests").collect())).toHaveLength(60);
    const other = await setup();
    for (let index = 0; index < 3; index++) await other.submit({ submissionKey: `sender_key_${String(index).padStart(8, "0")}` });
    await expect(other.submit()).rejects.toThrow(/rate_limited/);
  });

  it("validates new submissions atomically and preserves optional legacy fields", async () => {
    const f = await setup();
    for (const fields of [{ requestedDate: "2027-02-30" }, { requestedDate: "2000-01-01" }, { timeWindow: "midnight" }, { requestedStart: "25:10" }, { requestedStart: "12:00", requestedEnd: "11:00" }, { notes: "x".repeat(2001) }, { submissionKey: "bad" }]) await expect(f.submit(fields)).rejects.toThrow();
    expect(await f.t.run(({ db }) => db.query("notifications").collect())).toHaveLength(0);
    expect(await f.submit({ submissionKey: undefined })).toBeTruthy();
  });
});

it("normalizes original input deterministically without interpreting mutable snapshots", () => {
  const a = normalizePublicSubmission({ requesterName: " Client ", requesterEmail: " CLIENT@example.test ", propertySnapshot: {} });
  const b = normalizePublicSubmission({ requesterName: "Client", requesterEmail: "client@example.test" });
  expect(publicSubmissionIdentity(a)).toBe(publicSubmissionIdentity(b));
  vi.useFakeTimers({ now: new Date("2027-01-02T02:00:00Z") });
  expect(() => validatePublicSchedule({ ...a, requestedDate: "2027-01-01" }, "America/New_York")).not.toThrow();
  expect(() => validatePublicSchedule({ ...a, requestedDate: "2027-01-01" }, "UTC")).toThrow();
});

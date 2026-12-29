import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { provision, setDisconnected, shutdown, PHASE03_FIXTURE, assertPhase03FixtureEnvironment } from "../../qaPhase03Fixture";
const modules = import.meta.glob("../../**/*.ts");
const setup = makeFunctionReference<"mutation">("qaPhase03Fixture:provision");
const disconnect = makeFunctionReference<"mutation">("qaPhase03Fixture:setDisconnected");
const close = makeFunctionReference<"mutation">("qaPhase03Fixture:shutdown");
let password: string, hash: string;
beforeAll(async () => { password = randomBytes(32).toString("base64url"); hash = await bcrypt.hash(password, 12); });
const hashes = () => ({ ownerPasswordHash: hash, clientOnePasswordHash: hash, clientTwoPasswordHash: hash });
beforeEach(() => {
  for (const [key, value] of Object.entries({ SCRUB_QA_ENABLED: "true", SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS: "true", APP_URL: "http://localhost:5173",
    CONVEX_DEPLOYMENT: "dev:majestic-turtle-198", CONVEX_CLOUD_URL: "https://majestic-turtle-198.convex.cloud", CONVEX_SITE_URL: "https://majestic-turtle-198.convex.site", TOKEN_PEPPER: "unit-fixture-pepper" })) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

describe("terminal fixed Phase 03 QA fixture", () => {
  it("requires every guard and independently exact platform identity", () => {
    expect(assertPhase03FixtureEnvironment()).toBeUndefined();
    for (const [key, invalid] of [["SCRUB_QA_ENABLED", "false"], ["SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false"], ["APP_URL", "https://example.test"],
      ["CONVEX_DEPLOYMENT", "prod:majestic-turtle-198"], ["CONVEX_DEPLOYMENT", "preview:majestic-turtle-198"],
      ["CONVEX_CLOUD_URL", "https://canny-spider-91.convex.cloud"], ["CONVEX_SITE_URL", "https://canny-spider-91.convex.site"],
      ["CONVEX_CLOUD_URL", undefined], ["CONVEX_SITE_URL", undefined]] as const) {
      const prior = process.env[key]; vi.stubEnv(key, invalid); expect(() => assertPhase03FixtureEnvironment()).toThrow(); vi.stubEnv(key, prior);
    }
  });
  it("is internal only, rejects arbitrary selection and fails before foreign deployment writes", async () => {
    expect(provision.isInternal && setDisconnected.isInternal && shutdown.isInternal).toBe(true);
    const t = convexTest(schema, modules);
    await expect(t.mutation(setup, { ...hashes(), companyId: "arbitrary" } as never)).rejects.toThrow();
    await expect(t.mutation(disconnect, { disconnected: true, relationshipId: "arbitrary" } as never)).rejects.toThrow();
    await expect(t.mutation(setup, { ...hashes(), ownerPasswordHash: "plaintext" })).rejects.toThrow("bcrypt");
    vi.stubEnv("CONVEX_SITE_URL", "https://canny-spider-91.convex.site");
    await expect(t.mutation(setup, hashes())).rejects.toThrow();
    expect(await t.run(ctx => ctx.db.query("companies").take(2))).toEqual([]);
  });
  it("creates only fixed isolated identities, without sessions/invitations/operational records, and is idempotent", async () => {
    const t = convexTest(schema, modules);
    const protectedId = await t.run(ctx => ctx.db.insert("companies", { name: "Protected", timezone: "UTC" }));
    const before = await t.run(ctx => ctx.db.get(protectedId));
    const first = await t.mutation(setup, hashes());
    expect(first).toMatchObject({ created: true, closed: false });
    expect(first.clients).toHaveLength(2); expect(first.clients[0].clientUserId).not.toBe(first.clients[1].clientUserId);
    expect(await t.mutation(setup, { ...hashes(), ownerPasswordHash: "$2b$12$" + "A".repeat(53) })).toEqual({ ...first, created: false });
    expect(await t.run(ctx => ctx.db.get(protectedId))).toEqual(before);
    const counts = await t.run(async ctx => Promise.all((["users", "clientUsers", "clientRelationships", "authSessions", "notifications", "invoices", "jobs", "clientRequests"] as const).map(async table => [table, (await ctx.db.query(table).take(10)).length])));
    expect(Object.fromEntries(counts)).toEqual({ users: 1, clientUsers: 2, clientRelationships: 2, authSessions: 0, notifications: 0, invoices: 0, jobs: 0, clientRequests: 0 });
    expect(JSON.stringify(first)).not.toContain(hash);
  });
  it.each(["owner", "client"] as const)("rejects %s reserved identity collision without changing foreign records", async kind => {
    const t = convexTest(schema, modules);
    const id = await t.run(async ctx => kind === "client"
      ? ctx.db.insert("clientUsers", { email: PHASE03_FIXTURE.clients[0].email, displayName: "Existing", passwordHash: hash, status: "active", createdAt: 1, updatedAt: 1 })
      : ctx.db.insert("users", { email: PHASE03_FIXTURE.owner.email, name: "Existing", passwordHash: hash, status: "active", role: "owner" }));
    const before = await t.run(ctx => ctx.db.get(id));
    await expect(t.mutation(setup, hashes())).rejects.toThrow("identity conflict");
    expect(await t.run(ctx => ctx.db.get(id))).toEqual(before);
    expect(await t.run(ctx => ctx.db.query("companies").take(2))).toEqual([]);
  });
  it("restores only the fixed invoice-free relationship exactly and rejects foreign linkage", async () => {
    const t = convexTest(schema, modules), f = await t.mutation(setup, hashes());
    const before = await t.run(ctx => Promise.all(f.clients.map(c => ctx.db.get(c.relationshipId))));
    await t.mutation(disconnect, { disconnected: true });
    expect(await t.run(ctx => ctx.db.get(f.clients[0].relationshipId))).toEqual({ ...before[0], status: "inactive" });
    await t.mutation(disconnect, { disconnected: false });
    expect(await t.run(ctx => Promise.all(f.clients.map(c => ctx.db.get(c.relationshipId))))).toEqual(before);
    await t.run(async ctx => { const companyId = await ctx.db.insert("companies", { name: "Foreign", timezone: "UTC" }); await ctx.db.insert("clientRelationships", { companyId, clientUserId: f.clients[0].clientUserId, displayName: "Foreign", clientType: "residential", status: "active", createdAt: 1, updatedAt: 1 }); });
    await expect(t.mutation(disconnect, { disconnected: true })).rejects.toThrow("relationship conflict");
    expect(await t.run(ctx => ctx.db.get(f.clients[0].relationshipId))).toEqual(before[0]);
  });
  it("refuses invoice-linked fixture changes atomically", async () => {
    const t = convexTest(schema, modules), f = await t.mutation(setup, hashes());
    const before = await t.run(ctx => ctx.db.get(f.clients[0].relationshipId));
    await t.run(ctx => ctx.db.insert("invoices", { companyId: f.companyId, clientRelationshipId: f.clients[0].relationshipId, invoiceType: "job", title: "Inert", invoiceNumber: "unit", status: "draft", subtotalCents: 0, taxCents: 0, totalCents: 0, jobIds: [], createdAt: 1, updatedAt: 1 }));
    await expect(t.mutation(disconnect, { disconnected: true })).rejects.toThrow("invoice-free");
    expect(await t.run(ctx => ctx.db.get(f.clients[0].relationshipId))).toEqual(before);
  });
  it("uses normal login then terminally disables all credentials/sessions and temporary operations", async () => {
    const t = convexTest(schema, modules), f = await t.mutation(setup, hashes());
    const owner = await t.action(api.authActions.signIn, { email: PHASE03_FIXTURE.owner.email, password });
    const clients = await Promise.all(PHASE03_FIXTURE.clients.map(c => t.action(api.clientAuthActions.signIn, { email: c.email, password })));
    expect(owner.companyId).toBe(f.companyId);
    const baseline = await t.run(ctx => Promise.all(f.clients.map(c => ctx.db.get(c.relationshipId))));
    await t.mutation(disconnect, { disconnected: true });
    await t.mutation(close, {}); await t.mutation(close, {});
    expect(await t.run(ctx => Promise.all(f.clients.map(c => ctx.db.get(c.relationshipId))))).toEqual(baseline);
    expect(await t.mutation(setup, hashes())).toEqual({ ...f, created: false, closed: true });
    await expect(t.mutation(disconnect, { disconnected: false })).rejects.toThrow("closed");
    await expect(t.action(api.authActions.signIn, { email: PHASE03_FIXTURE.owner.email, password })).rejects.toThrow();
    for (const c of PHASE03_FIXTURE.clients) await expect(t.action(api.clientAuthActions.signIn, { email: c.email, password })).rejects.toThrow();
    expect(await t.query(api.authQueries.getCurrentUser, { sessionToken: owner.sessionToken })).toBeNull();
    const rows = await t.run(async ctx => ({ owner: await ctx.db.get(f.ownerId), clients: await Promise.all(f.clients.map(c => ctx.db.get(c.clientUserId))), sessions: await ctx.db.query("authSessions").take(10) }));
    expect(rows.owner?.status).toBe("inactive"); expect(rows.owner?.passwordHash).not.toBe(hash);
    expect(rows.clients.every(c => c?.status === "disabled" && c.passwordHash === undefined)).toBe(true);
    expect(rows.sessions).toHaveLength(3); expect(rows.sessions.every(s => !!s.revokedAt)).toBe(true);
    expect(clients).toHaveLength(2);
  });
});

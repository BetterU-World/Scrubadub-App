import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import bcrypt from "bcryptjs";
import schema from "../../schema";
import { api } from "../../_generated/api";
import { provision, disable, SECONDARY_FIXTURE, assertSecondaryFixtureEnvironment } from "../../qaSecondaryFixture";

const modules = import.meta.glob("../../**/*.ts");
const create = makeFunctionReference<"mutation">("qaSecondaryFixture:provision");
const close = makeFunctionReference<"mutation">("qaSecondaryFixture:disable");
const originalEnv = { ...process.env };
const password = "Synthetic-unit-test-password-only-2026!";
let passwordHash: string;
beforeAll(async () => { passwordHash = await bcrypt.hash(password, 12); });
beforeEach(() => {
  process.env.SCRUB_QA_ENABLED = "true";
  process.env.SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS = "true";
  process.env.APP_URL = "http://localhost:5173";
  process.env.CONVEX_DEPLOYMENT = "dev:majestic-turtle-198";
  process.env.CONVEX_CLOUD_URL = "https://majestic-turtle-198.convex.cloud";
  process.env.CONVEX_SITE_URL = "https://majestic-turtle-198.convex.site";
  process.env.TOKEN_PEPPER = "secondary-fixture-unit-test-pepper";
});
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
  Object.assign(process.env, originalEnv);
});

describe("fixed internal secondary QA fixture", () => {
  it("requires independent platform URLs as well as every existing QA guard", () => {
    expect(assertSecondaryFixtureEnvironment()).toBeUndefined();
    for (const [key, invalid] of [
      ["SCRUB_QA_ENABLED", undefined], ["SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false"],
      ["APP_URL", "https://example.test"],
      ["CONVEX_CLOUD_URL", undefined], ["CONVEX_SITE_URL", undefined],
      ["CONVEX_CLOUD_URL", "https://canny-spider-91.convex.cloud"],
      ["CONVEX_SITE_URL", "https://canny-spider-91.convex.site"],
      ["CONVEX_DEPLOYMENT", "prod:majestic-turtle-198"],
    ] as const) {
      const previous = process.env[key];
      if (invalid === undefined) delete process.env[key]; else process.env[key] = invalid;
      expect(() => assertSecondaryFixtureEnvironment()).toThrow();
      process.env[key] = previous;
    }
  });
  it("exposes only internal operations and fails closed before writing on another deployment", async () => {
    expect(provision.isInternal).toBe(true); expect(disable.isInternal).toBe(true);
    const t = convexTest(schema, modules);
    process.env.CONVEX_CLOUD_URL = "https://canny-spider-91.convex.cloud";
    await expect(t.mutation(create, { passwordHash })).rejects.toThrow();
    expect(await t.run(ctx => ctx.db.query("companies").take(2))).toEqual([]);
  });
  it("creates exactly one company/owner idempotently without changing existing records or credentials", async () => {
    const t = convexTest(schema, modules);
    const protectedId = await t.run(ctx => ctx.db.insert("companies", { name: "Existing company", timezone: "UTC" }));
    const protectedBefore = await t.run(ctx => ctx.db.get(protectedId));
    const first = await t.mutation(create, { passwordHash });
    const second = await t.mutation(create, { passwordHash: "$2b$12$" + "A".repeat(53) });
    expect(second).toEqual({ ...first, created: false });
    expect(Object.keys(first).sort()).toEqual(["companyId", "created", "disabled", "userId"]);
    expect(await t.run(ctx => ctx.db.get(protectedId))).toEqual(protectedBefore);
    const rows = await t.run(async ctx => ({ companies: await ctx.db.query("companies").take(3), users: await ctx.db.query("users").take(2) }));
    expect(rows.companies).toHaveLength(2); expect(rows.users).toHaveLength(1);
    expect(rows.users[0]).toMatchObject({ email: SECONDARY_FIXTURE.email, role: "owner", passwordHash });
  });
  it("refuses a reserved-email collision without adopting or modifying a foreign user", async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async ctx => { const companyId = await ctx.db.insert("companies", { name: "Other", timezone: "UTC" }); return ctx.db.insert("users", { companyId, email: SECONDARY_FIXTURE.email, name: "Other", passwordHash, status: "active", role: "owner" }); });
    const before = await t.run(ctx => ctx.db.get(userId));
    await expect(t.mutation(create, { passwordHash })).rejects.toThrow("identity conflict");
    expect(await t.run(ctx => ctx.db.get(userId))).toEqual(before);
    expect(await t.run(ctx => ctx.db.query("companies").take(3))).toHaveLength(1);
  });
  it("rejects arbitrary credential formats and arbitrary tenant arguments", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(create, { passwordHash: "plaintext" })).rejects.toThrow("bcrypt");
    await expect(t.mutation(create, { passwordHash, companyId: "arbitrary" } as never)).rejects.toThrow();
    expect(await t.run(ctx => ctx.db.query("users").take(2))).toEqual([]);
  });
  it("uses normal password authentication, then disables identity and sessions without deleting or re-enabling", async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.mutation(create, { passwordHash });
    const session = await t.action(api.authActions.signIn, { email: SECONDARY_FIXTURE.email, password });
    expect(session.userId).toBe(fixture.userId); expect(session.companyId).toBe(fixture.companyId);
    await t.mutation(close, {}); await t.mutation(close, {});
    expect(await t.mutation(create, { passwordHash })).toMatchObject({ ...fixture, created: false, disabled: true });
    await expect(t.action(api.authActions.signIn, { email: SECONDARY_FIXTURE.email, password })).rejects.toThrow();
    expect(await t.query(api.authQueries.getCurrentUser, { sessionToken: session.sessionToken })).toBeNull();
    expect(await t.run(ctx => ctx.db.get(fixture.userId))).toMatchObject({ status: "inactive" });
    expect(await t.run(ctx => ctx.db.get(fixture.companyId))).not.toBeNull();
  });
});

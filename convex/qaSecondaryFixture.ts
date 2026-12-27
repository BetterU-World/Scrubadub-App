import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { assertQaFixtureEnvironment } from "./lib/qaFixture";

// Fixed identities only. This is not an arbitrary company/user provisioning API.
export const SECONDARY_FIXTURE = {
  key: "sales-phase02-isolated-auth-v1",
  companyName: "Sales Boundary Synthetic Company",
  ownerName: "Synthetic Boundary Owner",
  email: "owner@sales-boundary.example.test",
} as const;

export function assertSecondaryFixtureEnvironment() {
  assertQaFixtureEnvironment();
  // CONVEX_DEPLOYMENT alone is operator-configurable. Independently require both
  // platform-provided deployment URLs; missing, foreign and production fail closed.
  if (
    process.env.CONVEX_CLOUD_URL !== "https://majestic-turtle-198.convex.cloud" ||
    process.env.CONVEX_SITE_URL !== "https://majestic-turtle-198.convex.site" ||
    (process.env.CONVEX_DEPLOYMENT !== undefined &&
      !["dev:majestic-turtle-198", "majestic-turtle-198"].includes(process.env.CONVEX_DEPLOYMENT))
  ) throw Error("Secondary fixture requires independently verified QA deployment");
}

async function existingFixture(ctx: MutationCtx) {
  const companies = await ctx.db.query("companies")
    .withIndex("by_qaFixtureKey", q => q.eq("qaFixtureKey", SECONDARY_FIXTURE.key)).take(2);
  if (companies.length > 1) throw Error("Secondary fixture identity conflict");
  const company = companies[0];
  const owner = await ctx.db.query("users")
    .withIndex("by_email", q => q.eq("email", SECONDARY_FIXTURE.email)).unique();
  if (!company && !owner) return null;
  if (!company || !owner || company.name !== SECONDARY_FIXTURE.companyName ||
      owner.companyId !== company._id || owner.name !== SECONDARY_FIXTURE.ownerName ||
      owner.role !== "owner" || !["active", "inactive"].includes(owner.status))
    throw Error("Secondary fixture identity conflict");
  const staff = await ctx.db.query("users")
    .withIndex("by_companyId", q => q.eq("companyId", company._id)).take(2);
  if (staff.length !== 1 || staff[0]._id !== owner._id)
    throw Error("Secondary fixture identity conflict");
  return { company, owner };
}

const result = v.object({
  companyId: v.id("companies"), userId: v.id("users"),
  created: v.boolean(), disabled: v.boolean(),
});

// Admin/internal execution only; password is generated/hashed by the authorized
// local runner and never returned or logged. Normal authActions.signIn issues sessions.
export const provision = internalMutation({
  args: { passwordHash: v.string() }, returns: result,
  handler: async (ctx, args) => {
    assertSecondaryFixtureEnvironment();
    if (!/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(args.passwordHash))
      throw Error("Expected a bcrypt cost-12 credential hash");
    const existing = await existingFixture(ctx);
    if (existing) return {
      companyId: existing.company._id, userId: existing.owner._id,
      created: false, disabled: existing.owner.status === "inactive",
    };
    const companyId = await ctx.db.insert("companies", {
      qaFixtureKey: SECONDARY_FIXTURE.key, name: SECONDARY_FIXTURE.companyName,
      timezone: "America/New_York", tier: "scrub_pro", subscriptionStatus: "active",
      currentPeriodEnd: Date.now() + 86_400_000, cancelAtPeriodEnd: false,
    });
    const userId = await ctx.db.insert("users", {
      companyId, email: SECONDARY_FIXTURE.email, name: SECONDARY_FIXTURE.ownerName,
      role: "owner", status: "active", passwordHash: args.passwordHash,
    });
    return { companyId, userId, created: true, disabled: false };
  },
});

// No re-enable/reset path. Keep records for audit; inactive principals fail normal
// authentication even if there are more sessions than this bounded revocation batch.
export const disable = internalMutation({
  args: {}, returns: v.null(),
  handler: async ctx => {
    assertSecondaryFixtureEnvironment();
    const existing = await existingFixture(ctx);
    if (!existing) return null;
    await ctx.db.patch(existing.owner._id, { status: "inactive" });
    const sessions = await ctx.db.query("authSessions")
      .withIndex("by_userId", q => q.eq("userId", existing.owner._id)).take(100);
    for (const session of sessions) if (!session.revokedAt)
      await ctx.db.patch(session._id, { revokedAt: Date.now(), revokedReason: "Synthetic QA validation completed" });
    return null;
  },
});

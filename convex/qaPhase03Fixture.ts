import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { assertQaFixtureEnvironment } from "./lib/qaFixture";

// Temporary internal QA support, never an application route or arbitrary tenant API.
export const PHASE03_FIXTURE = {
  key: "sales-phase03-boundaries-v1",
  company: "Proposal Boundary Synthetic Company",
  owner: { name: "Proposal Boundary Owner", email: "owner@phase03-boundaries.example.test" },
  clients: [
    { name: "Proposal Boundary Client One", email: "one@phase03-boundaries.example.test" },
    { name: "Proposal Boundary Client Two", email: "two@phase03-boundaries.example.test" },
  ],
} as const;

export function assertPhase03FixtureEnvironment() {
  assertQaFixtureEnvironment();
  if (process.env.CONVEX_CLOUD_URL !== "https://majestic-turtle-198.convex.cloud" ||
      process.env.CONVEX_SITE_URL !== "https://majestic-turtle-198.convex.site" ||
      (process.env.CONVEX_DEPLOYMENT !== undefined &&
        !["dev:majestic-turtle-198", "majestic-turtle-198"].includes(process.env.CONVEX_DEPLOYMENT))) {
    throw Error("Phase 03 fixture requires independently verified QA deployment");
  }
}

async function findFixture(ctx: MutationCtx) {
  const companies = await ctx.db.query("companies").withIndex("by_qaFixtureKey", q => q.eq("qaFixtureKey", PHASE03_FIXTURE.key)).take(2);
  const owner = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", PHASE03_FIXTURE.owner.email)).unique();
  const clients = await Promise.all(PHASE03_FIXTURE.clients.map(c =>
    ctx.db.query("clientUsers").withIndex("by_email", q => q.eq("email", c.email)).unique()));
  if (!companies.length && !owner && clients.every(c => !c)) return null;
  const company = companies[0];
  if (companies.length !== 1 || !company || company.name !== PHASE03_FIXTURE.company ||
      company.stripeCustomerId || company.stripeSubscriptionId || company.stripeConnectAccountId ||
      !owner || owner.companyId !== company._id || owner.name !== PHASE03_FIXTURE.owner.name || owner.role !== "owner" ||
      !["active", "inactive"].includes(owner.status) || clients.some((c, i) => !c || c.displayName !== PHASE03_FIXTURE.clients[i].name || !["active", "disabled"].includes(c.status))) {
    throw Error("Phase 03 fixture identity conflict");
  }
  const staff = await ctx.db.query("users").withIndex("by_companyId", q => q.eq("companyId", company._id)).take(2);
  const relationships = await ctx.db.query("clientRelationships").withIndex("by_companyId", q => q.eq("companyId", company._id)).take(3);
  const estimates = await ctx.db.query("smartEstimates").withIndex("by_companyId_archivedAt_updatedAt", q => q.eq("companyId", company._id)).take(2);
  const walkthroughs = await ctx.db.query("walkthroughs").withIndex("by_company", q => q.eq("companyId", company._id)).take(2);
  if (staff.length !== 1 || staff[0]._id !== owner._id || relationships.length !== 2) throw Error("Phase 03 fixture identity conflict");
  if (estimates.length !== 1 || estimates[0].serviceContext?.title !== "Boundary source estimate" || estimates[0].clientRequestId ||
      walkthroughs.length !== 1 || walkthroughs[0].title !== "Boundary source walkthrough" || walkthroughs[0].clientRequestId) throw Error("Phase 03 fixture source conflict");
  const paired = [];
  for (let i = 0; i < clients.length; i++) {
    const client = clients[i]!;
    const linked = await ctx.db.query("clientRelationships").withIndex("by_clientUserId", q => q.eq("clientUserId", client._id)).take(2);
    const relationship = linked[0];
    if (linked.length !== 1 || !relationship || relationship.companyId !== company._id ||
        relationship.displayName !== PHASE03_FIXTURE.clients[i].name || relationship.email !== client.email ||
        relationship.clientType !== "residential" || !["active", "inactive"].includes(relationship.status) ||
        relationship.sourceClientRequestId || relationship.pendingInviteClientUserId || relationship.inviteTokenHash || relationship.invoiceRecipientRevision !== undefined) {
      throw Error("Phase 03 fixture relationship conflict");
    }
    paired.push({ client, relationship });
  }
  return { company, owner, paired, estimate: estimates[0], walkthrough: walkthroughs[0], closed: owner.status !== "active" || paired.some(p => p.client.status !== "active") };
}

async function assertInvoiceFree(ctx: MutationCtx, companyId: NonNullable<Awaited<ReturnType<typeof findFixture>>>["company"]["_id"]) {
  // The fixed company is freshly created here; never operate on an invoice-linked fixture.
  if ((await ctx.db.query("invoices").withIndex("by_company", q => q.eq("companyId", companyId)).take(1)).length) {
    throw Error("Phase 03 fixture must remain invoice-free");
  }
}

const result = v.object({ companyId: v.id("companies"), ownerId: v.id("users"),
  clients: v.array(v.object({ clientUserId: v.id("clientUsers"), relationshipId: v.id("clientRelationships") })),
  estimateId: v.id("smartEstimates"), walkthroughId: v.id("walkthroughs"),
  created: v.boolean(), closed: v.boolean() });
function references(f: NonNullable<Awaited<ReturnType<typeof findFixture>>>, created: boolean) {
  return { companyId: f.company._id, ownerId: f.owner._id, estimateId: f.estimate._id, walkthroughId: f.walkthrough._id,
    clients: f.paired.map(p => ({ clientUserId: p.client._id, relationshipId: p.relationship._id })), created, closed: f.closed };
}

export const provision = internalMutation({
  args: { ownerPasswordHash: v.string(), clientOnePasswordHash: v.string(), clientTwoPasswordHash: v.string() }, returns: result,
  handler: async (ctx, args) => {
    assertPhase03FixtureEnvironment();
    if (Object.values(args).some(hash => !/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(hash))) throw Error("Expected bcrypt cost-12 hashes");
    const existing = await findFixture(ctx);
    if (existing) { if (!existing.closed) await assertInvoiceFree(ctx, existing.company._id); return references(existing, false); }
    const now = Date.now();
    const companyId = await ctx.db.insert("companies", { qaFixtureKey: PHASE03_FIXTURE.key, name: PHASE03_FIXTURE.company,
      timezone: "America/New_York", tier: "scrub_pro", subscriptionStatus: "active", currentPeriodEnd: now + 86_400_000, cancelAtPeriodEnd: false });
    const ownerId = await ctx.db.insert("users", { companyId, email: PHASE03_FIXTURE.owner.email, name: PHASE03_FIXTURE.owner.name,
      role: "owner", status: "active", passwordHash: args.ownerPasswordHash });
    for (let i = 0; i < PHASE03_FIXTURE.clients.length; i++) {
      const identity = PHASE03_FIXTURE.clients[i];
      const clientUserId = await ctx.db.insert("clientUsers", { email: identity.email, displayName: identity.name, status: "active",
        passwordHash: i === 0 ? args.clientOnePasswordHash : args.clientTwoPasswordHash, createdAt: now, updatedAt: now });
      await ctx.db.insert("clientRelationships", { companyId, clientUserId, displayName: identity.name, email: identity.email,
        clientType: "residential", status: "active", createdAt: now, updatedAt: now });
    }
    // Minimal foreign-reference fixtures, not a release-gate exception or pricing approval.
    await ctx.db.insert("smartEstimates", { companyId, draftRevision: 1, input: { strategy: "flat", cadence: "one_time", baseCents: 10000 },
      serviceContext: { title: "Boundary source estimate", quoteBasis: "one_time" }, createdByUserId: ownerId, updatedAt: now });
    await ctx.db.insert("walkthroughs", { companyId, title: "Boundary source walkthrough", walkthroughType: "residential", status: "completed",
      scopeNotes: "Synthetic customer-facing boundary scope.", proposalReadyScopeText: "Synthetic customer-facing boundary scope.", editRevision: 0, createdAt: now, updatedAt: now });
    return references((await findFixture(ctx))!, true);
  },
});

export const setDisconnected = internalMutation({
  args: { disconnected: v.boolean() }, returns: v.null(),
  handler: async (ctx, args) => {
    assertPhase03FixtureEnvironment();
    const f = await findFixture(ctx);
    if (!f || f.closed) throw Error("Phase 03 fixture is closed");
    await assertInvoiceFree(ctx, f.company._id);
    // Only fixed client one. No generic relationship selection and no invoice-recipient mutation.
    // Change no timestamps/other fields, so restoration is byte-for-byte exact.
    await ctx.db.patch(f.paired[0].relationship._id, { status: args.disconnected ? "inactive" : "active" });
    return null;
  },
});

export const shutdown = internalMutation({
  args: {}, returns: v.null(),
  handler: async ctx => {
    assertPhase03FixtureEnvironment();
    const f = await findFixture(ctx);
    if (!f) return null;
    await assertInvoiceFree(ctx, f.company._id);
    const sessions = [
      ...await ctx.db.query("authSessions").withIndex("by_userId", q => q.eq("userId", f.owner._id)).take(101),
      ...await ctx.db.query("authSessions").withIndex("by_clientUserId", q => q.eq("clientUserId", f.paired[0].client._id)).take(101),
      ...await ctx.db.query("authSessions").withIndex("by_clientUserId", q => q.eq("clientUserId", f.paired[1].client._id)).take(101),
    ];
    if (sessions.length > 100) throw Error("Phase 03 fixture session cap exceeded");
    await ctx.db.patch(f.paired[0].relationship._id, { status: "active" });
    await ctx.db.patch(f.owner._id, { status: "inactive", passwordHash: "disabled-phase03-fixture" });
    for (const p of f.paired) await ctx.db.patch(p.client._id, { status: "disabled", passwordHash: undefined });
    for (const session of sessions) if (!session.revokedAt) await ctx.db.patch(session._id,
      { revokedAt: Date.now(), revokedReason: "Phase 03 synthetic validation completed" });
    return null;
  },
});

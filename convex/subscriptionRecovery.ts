import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { checkoutDocument, checkoutPlan, LEASE_MS, trialHistory } from "./lib/subscriptionRecoveryModel";
import { companySubscriptionEligibility } from "./lib/subscriptionGating";
import { hasComplimentarySubscription } from "./lib/platformEntitlements";
import { checkoutLegalReferences } from "./lib/legalModel";

async function ownerCompany(ctx: Parameters<typeof companySubscriptionEligibility>[0], ownerId: import("./_generated/dataModel").Id<"users">) {
  const owner = await ctx.db.get(ownerId);
  if (!owner || owner.role !== "owner" || owner.status !== "active" || !owner.companyId) throw new Error("Owner session required");
  const company = await ctx.db.get(owner.companyId);
  if (!company) throw new Error("Company unavailable");
  return { owner, company };
}

export const context = internalQuery({
  // Server action timestamp varies the query cache key across deadline checks.
  args: { ownerId: v.id("users"), checkedAt: v.number() },
  returns: v.object({ companyId: v.id("companies"), companyName: v.string(), customerId: v.optional(v.string()), subscriptionId: v.optional(v.string()),
    status: v.optional(v.string()), revision: v.number(), startedAt: v.number(), complimentary: v.boolean(), cleaners: v.number(),
    unusedAt: v.optional(v.number()), usedAt: v.optional(v.number()), paidAt: v.optional(v.number()),
    state: v.string(), graceExpiresAt: v.union(v.number(), v.null()), restored: v.boolean(), attempt: v.union(checkoutDocument, v.null()) }),
  handler: async (ctx, { ownerId, checkedAt }) => {
    const { company } = await ownerCompany(ctx, ownerId);
    const eligibility = await companySubscriptionEligibility(ctx, company);
    const cleaners = await ctx.db.query("users").withIndex("by_companyId_role_status_inviteTokenExpiry", q => q.eq("companyId", company._id).eq("role", "cleaner").eq("status", "active")).take(7);
    return { companyId: company._id, companyName: company.name, customerId: company.stripeCustomerId, subscriptionId: company.stripeSubscriptionId,
      status: company.subscriptionStatus, revision: company.billingRevision ?? 0, startedAt: checkedAt,
      complimentary: eligibility.source === "complimentary", cleaners: cleaners.length,
      unusedAt: company.standardTrialUnusedVerifiedAt, usedAt: company.standardTrialUsedAt, paidAt: company.subscriptionPriorPaidAt,
      state: eligibility.state, graceExpiresAt: eligibility.graceExpiresAt, restored: eligibility.state === "full",
      attempt: company.subscriptionCheckoutAttemptId ? await ctx.db.get(company.subscriptionCheckoutAttemptId) : null };
  },
});

export const reserve = internalMutation({
  args: { ownerId: v.id("users"), plan: checkoutPlan, priceId: v.string(), fingerprint: v.string(), termsVersion: v.string(), token: v.string(),
    legalReferences: v.optional(checkoutLegalReferences),
    verifiedCompletedAttemptId: v.optional(v.id("subscriptionCheckoutAttempts")), verifiedRevision: v.optional(v.number()) },
  returns: v.object({ attempt: checkoutDocument, claimed: v.boolean() }),
  handler: async (ctx, args) => {
    const { company, owner } = await ownerCompany(ctx, args.ownerId);
    if (await hasComplimentarySubscription(ctx, company._id)) throw new Error("Complimentary access does not require Checkout");
    const current = company.subscriptionCheckoutAttemptId ? await ctx.db.get(company.subscriptionCheckoutAttemptId) : null;
    const now = Date.now();
    // Completion can arrive between the caller's GET and this transaction.
    // Never discard that evidence without a fresh, revision-fenced terminal check.
    if (current?.status === "completed" && (args.verifiedCompletedAttemptId !== current._id ||
      args.verifiedRevision !== (company.billingRevision ?? 0))) throw new Error("Verify completed Checkout before another purchase");
    if (current && !["expired", "completed"].includes(current.status)) {
      if (current.ownerId !== args.ownerId || current.companyId !== company._id) throw new Error("Billing review required");
      if (current.fingerprint !== args.fingerprint) throw new Error("Close the existing Checkout before changing plan or billing terms");
      if (current.leaseUntil > now) return { attempt: current, claimed: false };
      await ctx.db.patch(current._id, { leaseToken: args.token, leaseUntil: now + LEASE_MS });
      return { attempt: { ...current, leaseToken: args.token, leaseUntil: now + LEASE_MS }, claimed: true };
    }
    const id = await ctx.db.insert("subscriptionCheckoutAttempts", { companyId: company._id, ownerId: args.ownerId, ownerEmail: owner.email,
      plan: args.plan, priceId: args.priceId, fingerprint: args.fingerprint, termsVersion: args.termsVersion,
      ...(args.legalReferences ? { legalReferences: args.legalReferences } : {}),
      status: "reserved", createdAt: now, leaseToken: args.token, leaseUntil: now + LEASE_MS, customerId: company.stripeCustomerId });
    await ctx.db.patch(company._id, { subscriptionCheckoutAttemptId: id, billingRevision: (company.billingRevision ?? 0) + 1 });
    return { attempt: (await ctx.db.get(id))!, claimed: true };
  },
});

export const bindCustomer = internalMutation({
  args: { attemptId: v.id("subscriptionCheckoutAttempts"), token: v.string(), customerId: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.leaseToken !== args.token || attempt.status !== "reserved") throw new Error("Checkout reservation changed");
    const company = await ctx.db.get(attempt.companyId);
    const linked = await ctx.db.query("companies").withIndex("by_stripeCustomerId", q => q.eq("stripeCustomerId", args.customerId)).unique();
    if (!company || company.subscriptionCheckoutAttemptId !== attempt._id || (linked && linked._id !== company._id) ||
      (company.stripeCustomerId && company.stripeCustomerId !== args.customerId)) throw new Error("Billing identity conflict");
    await ctx.db.patch(attempt._id, { customerId: args.customerId });
    if (!company.stripeCustomerId) await ctx.db.patch(company._id, { stripeCustomerId: args.customerId, billingRevision: (company.billingRevision ?? 0) + 1 });
    return null;
  },
});

export const startCustomer = internalMutation({
  args: { attemptId: v.id("subscriptionCheckoutAttempts"), token: v.string() }, returns: v.number(),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.attemptId);
    if (!row || row.leaseToken !== args.token || row.status !== "reserved") throw new Error("Checkout reservation changed");
    const at = row.customerRequestStartedAt ?? Date.now();
    await ctx.db.patch(row._id, { customerRequestStartedAt: at }); return at;
  },
});

export const prepare = internalMutation({
  args: { attemptId: v.id("subscriptionCheckoutAttempts"), token: v.string(), expectedRevision: v.number(), trial: trialHistory,
    disclosure: v.string(), consentText: v.string() }, returns: checkoutDocument,
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.leaseToken !== args.token || !["reserved", "creating", "unknown"].includes(attempt.status)) throw new Error("Checkout reservation changed");
    const { company } = await ownerCompany(ctx, attempt.ownerId);
    if (company.subscriptionCheckoutAttemptId !== attempt._id || company.stripeCustomerId !== attempt.customerId ||
      (company.billingRevision ?? 0) !== args.expectedRevision || await hasComplimentarySubscription(ctx, company._id)) throw new Error("Billing changed; verify again");
    const trialDays = attempt.trialDays ?? (args.trial === "unused" && company.standardTrialUnusedVerifiedAt !== undefined &&
      company.standardTrialUsedAt === undefined && company.subscriptionPriorPaidAt === undefined ? 14 : 0);
    if (attempt.trialDays !== undefined && (attempt.disclosure !== args.disclosure || attempt.consentText !== args.consentText)) throw new Error("Checkout terms changed");
    const patch = { status: "creating" as const, requestStartedAt: attempt.requestStartedAt ?? Date.now(), trialDays,
      providerExpiresAt: attempt.providerExpiresAt ?? Date.now() + 24 * 3600000,
      disclosure: args.disclosure, consentText: args.consentText };
    await ctx.db.patch(attempt._id, patch);
    return { ...attempt, ...patch };
  },
});

export const release = internalMutation({
  args: { attemptId: v.id("subscriptionCheckoutAttempts"), token: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (attempt?.leaseToken === args.token) await ctx.db.patch(attempt._id, { leaseUntil: 0 });
    return null;
  },
});

export const closeUnstarted = internalMutation({
  args: { ownerId: v.id("users") }, returns: v.boolean(),
  handler: async (ctx, { ownerId }) => {
    const { company } = await ownerCompany(ctx, ownerId);
    const row = company.subscriptionCheckoutAttemptId ? await ctx.db.get(company.subscriptionCheckoutAttemptId) : null;
    if (!row || row.ownerId !== ownerId || row.leaseUntil > Date.now() || row.requestStartedAt !== undefined ||
      row.customerRequestStartedAt !== undefined && !row.customerId) return false;
    await ctx.db.patch(row._id, { status: "expired", leaseUntil: 0 });
    await ctx.db.patch(company._id, { billingRevision: (company.billingRevision ?? 0) + 1 }); return true;
  },
});

export const sessionObserved = internalMutation({
  args: { attemptId: v.id("subscriptionCheckoutAttempts"), sessionId: v.string(), customerId: v.string(), fingerprint: v.string(),
    status: v.union(v.literal("open"), v.literal("complete"), v.literal("expired")), url: v.optional(v.string()), expiresAt: v.optional(v.number()),
    subscriptionId: v.optional(v.string()), trialStart: v.optional(v.number()), paidAt: v.optional(v.number()) }, returns: v.null(),
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.customerId !== args.customerId || attempt.fingerprint !== args.fingerprint ||
      (attempt.sessionId && attempt.sessionId !== args.sessionId)) throw new Error("Checkout session identity mismatch");
    if (attempt.status === "completed" && args.status !== "complete") return null;
    if (attempt.status === "expired" && args.status !== "expired") throw new Error("Expired Checkout changed");
    const status = args.status === "complete" ? "completed" as const : args.status;
    await ctx.db.patch(attempt._id, { sessionId: args.sessionId, status, url: args.url ?? attempt.url,
      providerExpiresAt: args.expiresAt, subscriptionId: args.subscriptionId ?? attempt.subscriptionId, leaseUntil: 0,
      ...(args.status === "complete" ? { consentVerifiedAt: attempt.consentVerifiedAt ?? Date.now() } : {}) });
    const company = await ctx.db.get(attempt.companyId);
    if (!company || company.stripeCustomerId !== args.customerId) throw new Error("Checkout company identity mismatch");
    await ctx.db.patch(company._id, { billingRevision: (company.billingRevision ?? 0) + 1,
      ...(args.trialStart && attempt.trialDays === 14 ? { standardTrialUsedAt: company.standardTrialUsedAt ?? args.trialStart } : {}),
      ...(args.paidAt ? { subscriptionPriorPaidAt: company.subscriptionPriorPaidAt ?? args.paidAt } : {}) });
    return null;
  },
});

export const attemptForSession = internalQuery({
  args: { ownerId: v.id("users"), sessionId: v.optional(v.string()), candidate: v.optional(v.string()) }, returns: v.union(checkoutDocument, v.null()),
  handler: async (ctx, args) => {
    const { company } = await ownerCompany(ctx, args.ownerId);
    const candidate = args.candidate ? ctx.db.normalizeId("subscriptionCheckoutAttempts", args.candidate) : null;
    const attempt = args.candidate ? candidate ? await ctx.db.get(candidate) : null : args.sessionId
      ? await ctx.db.query("subscriptionCheckoutAttempts").withIndex("by_sessionId", q => q.eq("sessionId", args.sessionId)).unique()
      : company.subscriptionCheckoutAttemptId ? await ctx.db.get(company.subscriptionCheckoutAttemptId) : null;
    if (attempt && (attempt.companyId !== company._id || attempt.ownerId !== args.ownerId)) throw new Error("Checkout access denied");
    return attempt;
  },
});

export const recordHistory = internalMutation({
  args: { ownerId: v.id("users"), customerId: v.string(), trialStart: v.optional(v.number()), paidAt: v.optional(v.number()) }, returns: v.null(),
  handler: async (ctx, args) => {
    const { company } = await ownerCompany(ctx, args.ownerId);
    if (company.stripeCustomerId !== args.customerId) throw new Error("Billing customer changed");
    const trial = args.trialStart === undefined ? company.standardTrialUsedAt : Math.min(company.standardTrialUsedAt ?? args.trialStart, args.trialStart);
    const paid = args.paidAt === undefined ? company.subscriptionPriorPaidAt : Math.min(company.subscriptionPriorPaidAt ?? args.paidAt, args.paidAt);
    if (trial !== company.standardTrialUsedAt || paid !== company.subscriptionPriorPaidAt) await ctx.db.patch(company._id, {
      standardTrialUsedAt: trial, subscriptionPriorPaidAt: paid, billingRevision: (company.billingRevision ?? 0) + 1,
    });
    return null;
  },
});

export const webhookCheckout = internalMutation({
  args: { candidate: v.string(), sessionId: v.string(), customerId: v.string(), subscriptionId: v.string(), fingerprint: v.string(), disclosure: v.string(), consentText: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("subscriptionCheckoutAttempts", args.candidate);
    const attempt = id ? await ctx.db.get(id) : null;
    if (!attempt || attempt.customerId !== args.customerId || attempt.fingerprint !== args.fingerprint ||
      (attempt.sessionId && attempt.sessionId !== args.sessionId) || attempt.disclosure !== args.disclosure || attempt.consentText !== args.consentText)
      throw new Error("Checkout completion identity mismatch");
    await ctx.db.patch(attempt._id, { status: "completed", sessionId: args.sessionId, subscriptionId: args.subscriptionId, leaseUntil: 0, consentVerifiedAt: attempt.consentVerifiedAt ?? Date.now() });
    const company = await ctx.db.get(attempt.companyId);
    if (!company || company.stripeCustomerId !== args.customerId) throw new Error("Checkout company mismatch");
    await ctx.db.patch(company._id, { billingRevision: (company.billingRevision ?? 0) + 1 });
    return null;
  },
});

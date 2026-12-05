import { v } from "convex/values";
import { query, internalQuery, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireSuperadminSession } from "./lib/sessionAuth";
import { companySubscriptionEligibility } from "./lib/subscriptionGating";
import {
  restrictedOperations,
  existingWorkDecision,
} from "./lib/subscriptionOperations";
import { storedSubscriptionPeriodEndMs } from "./lib/stripeSubscriptionCompatibility";
import { isMiniSitePublished, validMiniSiteSlug } from "./lib/miniSiteSeo";
import { areExternalSideEffectsDisabled } from "./lib/environment";
import { customerNoticesEnabled } from "./lib/subscriptionCommunications";
import { noticeKind, noticeStatus } from "./lib/subscriptionNoticeModel";
import {
  auth,
  time,
  text,
  counts,
  mode,
  companyHealth,
  companyCounts,
  checkoutDiagnostic,
  checkoutView,
  checkoutIssue,
  noticeIssue,
  add,
  redacted,
} from "./lib/subscriptionHealthModel";
const paging = { isDone: v.boolean(), continueCursor: v.string() };
const cursor = v.union(v.string(), v.null());
const scoped = {
  ...auth,
  companyId: v.id("companies"),
  refreshKey: v.optional(v.number()),
};
export function controls() {
  return {
    enforced: process.env.SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1 === "true",
    reconciliationEnabled:
      process.env.SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1 === "true",
    noticesEnabled: customerNoticesEnabled(),
    externalSideEffectsDisabled: areExternalSideEffectsDisabled(),
  };
}
export const authorize = internalQuery({
  args: auth,
  returns: mode,
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    return controls();
  },
});
async function retained(ctx: QueryCtx, companyId: Id<"companies">) {
  const results = await Promise.all([
    ctx.db
      .query("jobs")
      .withIndex("by_companyId_status", (q) => q.eq("companyId", companyId))
      .take(1),
    ctx.db
      .query("properties")
      .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
      .take(1),
    ctx.db
      .query("clientRelationships")
      .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
      .take(1),
    ctx.db
      .query("companyResources")
      .withIndex("by_company_status_updated", (q) =>
        q.eq("companyId", companyId),
      )
      .take(1),
    ctx.db
      .query("calendarConnections")
      .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
      .take(1),
    ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
      .take(1),
    ctx.db
      .query("commercialAccounts")
      .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
      .take(1),
  ]);
  return [
    "jobs",
    "properties",
    "client relationships",
    "company documents",
    "calendar definitions",
    "saved microsites",
    "commercial accounts",
  ].filter((_, i) => results[i].length > 0);
}
async function summarize(ctx: QueryCtx, company: Doc<"companies">) {
  const [e, retainedKinds] = await Promise.all([
    companySubscriptionEligibility(ctx, company),
    retained(ctx, company._id),
  ]);
  const relevant = !!(
    company.stripeCustomerId ||
    company.stripeSubscriptionId ||
    company.subscriptionStatus ||
    company.subscriptionIdentityState ||
    company.subscriptionCheckoutAttemptId ||
    company.standardTrialUnusedVerifiedAt !== undefined ||
    company.standardTrialUsedAt !== undefined ||
    company.subscriptionPriorPaidAt !== undefined ||
    e.source === "complimentary"
  );
  const concerns: string[] = [];
  if (relevant && e.state === "unresolved") concerns.push(e.reason);
  if (company.subscriptionIdentityState === "conflict")
    concerns.push("subscription_identity_conflict");
  if (company.subscriptionDelinquencyUncertain)
    concerns.push("delinquency_evidence_incomplete_or_conflicting");
  if (company.stripeSubscriptionId && !company.stripeCustomerId)
    concerns.push("customer_binding_missing");
  return {
    id: company._id,
    name: company.name,
    relevant,
    qa: !!company.qaFixtureKey,
    measuredAt: e.serverNow,
    rawStatus: company.subscriptionStatus ?? null,
    identity: company.subscriptionIdentityState ?? null,
    state: e.state,
    reason: e.reason,
    source: e.source,
    enforced: e.enforced,
    canonicalAllowsOperations: e.allowsOperations,
    effectiveAllowsOperations: e.effectiveAllowsOperations,
    workspaceAccessAllowed: e.workspaceAccessAllowed,
    trialEndsAt: company.subscriptionTrialEnd ?? null,
    graceExpiresAt: e.graceExpiresAt,
    restrictionAt: e.restrictionAt,
    scheduledEnd:
      company.subscriptionCancelAt ??
      (company.cancelAtPeriodEnd
        ? (storedSubscriptionPeriodEndMs(company.currentPeriodEnd) ?? null)
        : null),
    recordedReconciliationAt: company.subscriptionVerifiedAt ?? null,
    retainedKinds,
    concerns: [...new Set(concerns)],
  };
}
const companyArgs = { ...auth, cursor, refreshKey: v.number() };
const companyPage = v.object({
  ...paging,
  page: v.array(companyHealth),
  counts,
});
async function readCompanies(
  ctx: QueryCtx,
  args: { userId: Id<"users">; sessionToken: string; cursor: string | null },
) {
  await requireSuperadminSession(ctx, args.sessionToken, args.userId);
  const result = await ctx.db
    .query("companies")
    .paginate({ cursor: args.cursor, numItems: 25 });
  const page = await Promise.all(result.page.map((row) => summarize(ctx, row)));
  const totals: Record<string, number> = {};
  for (const row of page)
    for (const [key, amount] of Object.entries(companyCounts(row)))
      add(totals, key, amount);
  return {
    page,
    isDone: result.isDone,
    continueCursor: result.continueCursor,
    counts: totals,
  };
}
export const companies = query({
  args: companyArgs,
  returns: companyPage,
  handler: readCompanies,
});
export const scanCompanies = internalQuery({
  args: companyArgs,
  returns: companyPage,
  handler: readCompanies,
});
export const scanRecords = internalQuery({
  args: {
    ...auth,
    cursor,
    refreshKey: v.number(),
    table: v.union(
      v.literal("subscriptionLifecycleEvents"),
      v.literal("subscriptionNotices"),
      v.literal("subscriptionCheckoutAttempts"),
    ),
  },
  returns: v.object({ ...paging, counts }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const totals: Record<string, number> = {},
      now = Date.now();
    if (args.table === "subscriptionLifecycleEvents") {
      const result = await ctx.db
        .query("subscriptionLifecycleEvents")
        .paginate({ cursor: args.cursor, numItems: 100 });
      for (const row of result.page) {
        add(totals, "lifecycleRecords");
        if (row.kind === "Customer reactivated")
          add(totals, "recordedReactivationHistory");
      }
      return {
        isDone: result.isDone,
        continueCursor: result.continueCursor,
        counts: totals,
      };
    }
    if (args.table === "subscriptionNotices") {
      const result = await ctx.db
        .query("subscriptionNotices")
        .paginate({ cursor: args.cursor, numItems: 100 });
      for (const row of result.page) {
        add(totals, "noticeRecords");
        add(totals, "notice:" + row.status);
        if (noticeIssue(row, now)) add(totals, "noticeReview");
        if (
          row.signal?.kind === "payment_recovered" &&
          row.kind === "payment_recovered"
        )
          add(totals, "recordedRecoveryNotices");
        if (row.signal?.kind === "reactivated" && row.kind === "reactivated")
          add(totals, "recordedReactivationNotices");
      }
      return {
        isDone: result.isDone,
        continueCursor: result.continueCursor,
        counts: totals,
      };
    }
    const result = await ctx.db
      .query("subscriptionCheckoutAttempts")
      .paginate({ cursor: args.cursor, numItems: 100 });
    for (const row of result.page) {
      add(totals, "checkoutRecords");
      if (checkoutIssue(row, now)) add(totals, "checkoutReview");
      if (!(await ctx.db.get(row.companyId)))
        add(totals, "checkoutCompanyMissing");
    }
    return {
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      counts: totals,
    };
  },
});
export const diagnostics = query({
  args: scoped,
  returns: v.union(
    v.null(),
    v.object({
      health: companyHealth,
      mode,
      customerRef: text,
      subscriptionRef: text,
      trial: v.object({
        marker: v.string(),
        unusedVerifiedAt: time,
        usedAt: time,
        priorPaidAt: time,
        canonicalTrialEnd: time,
      }),
      evidence: v.object({
        entitlementEstablishedAt: time,
        delinquencyStartedAt: time,
        canonicalWatermarkAt: time,
        noticeSnapshotAt: time,
        noticeSnapshotMatches: v.boolean(),
      }),
      checkout: v.union(v.null(), checkoutDiagnostic),
      checkoutBindingIssue: v.boolean(),
      connectLinked: v.boolean(),
      microsite: v.object({
        exists: v.boolean(),
        savedPublished: v.boolean(),
        effectivePublic: v.boolean(),
      }),
      recoveryGuidance: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const c = await ctx.db.get(args.companyId);
    if (!c) return null;
    const health = await summarize(ctx, c),
      blocked = await restrictedOperations(ctx, c._id);
    const site = await ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q) => q.eq("companyId", c._id))
      .first();
    const attempt = c.subscriptionCheckoutAttemptId
      ? await ctx.db.get(c.subscriptionCheckoutAttemptId)
      : null;
    const boundAttempt = attempt?.companyId === c._id ? attempt : null;
    const snapshot = c.stripeSubscriptionId
      ? await ctx.db
          .query("subscriptionNoticeAccounts")
          .withIndex("by_subscription", (q) =>
            q.eq("snapshot.subscriptionId", c.stripeSubscriptionId!),
          )
          .unique()
      : null;
    const matches =
      !!snapshot &&
      snapshot.snapshot.customerId === c.stripeCustomerId &&
      (!snapshot.companyId || snapshot.companyId === c._id);
    return {
      health,
      mode: controls(),
      customerRef: redacted(c.stripeCustomerId),
      subscriptionRef: redacted(c.stripeSubscriptionId),
      trial: {
        marker:
          c.subscriptionPriorPaidAt !== undefined
            ? "prior_paid"
            : c.standardTrialUsedAt !== undefined
              ? "consumed"
              : c.standardTrialUnusedVerifiedAt !== undefined
                ? "unused_marker"
                : "unknown",
        unusedVerifiedAt: c.standardTrialUnusedVerifiedAt ?? null,
        usedAt: c.standardTrialUsedAt ?? null,
        priorPaidAt: c.subscriptionPriorPaidAt ?? null,
        canonicalTrialEnd: c.subscriptionTrialEnd ?? null,
      },
      evidence: {
        entitlementEstablishedAt:
          c.subscriptionEntitlementEstablishedAt ?? null,
        delinquencyStartedAt: c.subscriptionDelinquencyStartedAt ?? null,
        canonicalWatermarkAt:
          c.stripeSubscriptionEventCreatedAt === undefined
            ? null
            : c.stripeSubscriptionEventCreatedAt * 1000,
        noticeSnapshotAt: matches ? snapshot!.updatedAt : null,
        noticeSnapshotMatches: matches,
      },
      checkout: boundAttempt ? checkoutView(boundAttempt, Date.now()) : null,
      checkoutBindingIssue: !!c.subscriptionCheckoutAttemptId && !boundAttempt,
      connectLinked: !!c.stripeConnectAccountId,
      microsite: {
        exists: !!site,
        savedPublished: !!site && isMiniSitePublished(site),
        effectivePublic:
          !!site &&
          isMiniSitePublished(site) &&
          validMiniSiteSlug(site.slug) &&
          !blocked,
      },
      recoveryGuidance:
        health.state === "unresolved"
          ? "Verify incomplete or conflicting identity/evidence through the existing authorized billing recovery workflow; do not guess a replacement subscription."
          : health.source === "complimentary"
            ? "Complimentary access is explicit. A new purchase is not required; do not reset trial or billing history."
            : [
                  "active",
                  "trialing",
                  "past_due",
                  "unpaid",
                  "incomplete",
                  "paused",
                ].includes(c.subscriptionStatus ?? "")
              ? "Existing subscription or obligations require the owner's verified recovery workflow. Do not create a replacement subscription to bypass them."
              : "Automatic reactivation is not verified by stored diagnostics. Owner recovery must recheck current provider inventory, obligations, trial history and plan capacity.",
    };
  },
});
export const noticeAccounts = query({
  args: { ...scoped, cursor },
  returns: v.object({
    ...paging,
    page: v.array(
      v.object({
        id: v.id("subscriptionNoticeAccounts"),
        subscriptionRef: text,
        updatedAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const result = await ctx.db
      .query("subscriptionNoticeAccounts")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .order("desc")
      .paginate({ cursor: args.cursor, numItems: 10 });
    return {
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      page: result.page.map((row) => ({
        id: row._id,
        subscriptionRef: redacted(row.snapshot.subscriptionId),
        updatedAt: row.updatedAt,
      })),
    };
  },
});
export const notices = query({
  args: { ...scoped, accountId: v.id("subscriptionNoticeAccounts"), cursor },
  returns: v.object({
    ...paging,
    page: v.array(
      v.object({
        id: v.id("subscriptionNotices"),
        kind: noticeKind,
        status: noticeStatus,
        targetAt: v.number(),
        dueAt: v.number(),
        expiresAt: v.number(),
        attempts: v.number(),
        firstAttemptAt: time,
        updatedAt: v.number(),
        providerRef: text,
        needsReview: v.boolean(),
        signalAt: time,
      }),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const account = await ctx.db.get(args.accountId);
    if (!account || account.companyId !== args.companyId)
      throw new Error("Notice account does not belong to this company");
    const result = await ctx.db
      .query("subscriptionNotices")
      .withIndex("by_account", (q) => q.eq("accountId", account._id))
      .order("desc")
      .paginate({ cursor: args.cursor, numItems: 25 });
    return {
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      page: result.page.map((row) => ({
        id: row._id,
        kind: row.kind,
        status: row.status,
        targetAt: row.targetAt,
        dueAt: row.dueAt,
        expiresAt: row.expiresAt,
        attempts: row.attempts,
        firstAttemptAt: row.firstAttemptAt ?? null,
        updatedAt: row.updatedAt,
        providerRef: redacted(row.providerId),
        needsReview: noticeIssue(row, Date.now()),
        signalAt: row.signal?.occurredAt ?? null,
      })),
    };
  },
});
export const calendars = query({
  args: { ...scoped, cursor },
  returns: v.object({
    ...paging,
    subscriptionGatePermitsGeneration: v.boolean(),
    page: v.array(
      v.object({
        id: v.id("calendarConnections"),
        platform: v.string(),
        enabled: v.boolean(),
        subscriptionSuspendedAt: time,
        generationNotBefore: text,
        lastSyncAt: time,
        lastCheckedAt: time,
        lastSyncStatus: v.string(),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const result = await ctx.db
      .query("calendarConnections")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .paginate({ cursor: args.cursor, numItems: 10 });
    return {
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      subscriptionGatePermitsGeneration: !(await restrictedOperations(
        ctx,
        args.companyId,
      )),
      page: result.page.map((row) => ({
        id: row._id,
        platform: row.platform,
        enabled: row.enabled,
        subscriptionSuspendedAt: row.subscriptionSuspendedAt ?? null,
        generationNotBefore: row.subscriptionGenerationNotBefore ?? null,
        lastSyncAt: row.lastSyncAt ?? null,
        lastCheckedAt: row.lastCheckedAt ?? null,
        lastSyncStatus: row.lastSyncStatus,
      })),
    };
  },
});
export const work = query({
  args: {
    ...scoped,
    cursor,
    status: v.union(
      v.literal("in_progress"),
      v.literal("submitted"),
      v.literal("rework_requested"),
    ),
  },
  returns: v.object({
    ...paging,
    page: v.array(
      v.object({
        id: v.id("jobs"),
        scheduledDate: v.string(),
        status: v.string(),
        allowed: v.boolean(),
        reason: v.string(),
        proofPresent: v.boolean(),
        admittedAt: time,
      }),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const result = await ctx.db
      .query("jobs")
      .withIndex("by_companyId_status", (q) =>
        q.eq("companyId", args.companyId).eq("status", args.status),
      )
      .paginate({ cursor: args.cursor, numItems: 10 });
    return {
      isDone: result.isDone,
      continueCursor: result.continueCursor,
      page: await Promise.all(
        result.page.map(async (row) => ({
          id: row._id,
          scheduledDate: row.scheduledDate,
          status: row.status,
          ...(await existingWorkDecision(ctx, row)),
          proofPresent: !!row.subscriptionExecutionAdmission,
          admittedAt: row.subscriptionExecutionAdmission?.startedAt ?? null,
        })),
      ),
    };
  },
});

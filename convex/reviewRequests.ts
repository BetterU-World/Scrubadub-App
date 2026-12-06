import { invitationBusinessReplyTo } from "./lib/reviewInvitationReplyTo";
import {
  invitationOperationReadiness,
  freshCompanyActivation,
  operationRestriction,
} from "./lib/reviewInvitationOperations";
import { invitationSendEligibility } from "./lib/reviewInvitationPolicy";
import { invitationSenderConfig } from "./lib/reviewInvitationSender";
import type { Id } from "./_generated/dataModel";
import { v, type Infer } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireOwnerSession } from "./lib/sessionAuth";
import {
  invitationAudience,
  insertRequest,
  normalizedEmail,
} from "./lib/reviewRequestEligibility";
import {
  requestDelay,
  requestLanguage,
  requestStatus,
  REVIEW_DELIVERY_BLOCKER,
  DAY,
} from "./lib/reviewRequestModel";
import { reviewCompanyEligible } from "./lib/serviceReviewEligibility";
import { reviewInvitation } from "./lib/reviewInvitation";
import { checkRateLimit } from "./lib/rateLimit";
const candidate = v.object({
  relationshipId: v.id("clientRelationships"),
  jobId: v.optional(v.id("jobs")),
  label: v.string(),
  email: v.string(),
  destination: v.string(),
  companyName: v.string(),
  language: requestLanguage,
  permissionGranted: v.optional(v.boolean()),
  deliveryBlocker: v.optional(v.string()),
  existingRequest: v.optional(v.boolean()),
});
const history = v.object({
  id: v.id("reviewRequests"),
  recipientEmail: v.string(),
  source: v.union(v.literal("manual"), v.literal("automatic")),
  requestedAt: v.number(),
  scheduledAt: v.number(),
  status: requestStatus,
  failureReason: v.optional(v.string()),
  completedAt: v.optional(v.number()),
  deliveryAuthorized: v.optional(v.boolean()),
});
export const dashboard = query({
  args: { sessionToken: v.string() },
  returns: v.object({
    eligible: v.boolean(),
    collectionEnabled: v.boolean(),
    deliveryBlocker: v.string(),
    deliveryActivated: v.boolean(),
    operationalReady: v.boolean(),
    businessReplyTo: v.union(v.string(), v.null()),
    enabled: v.boolean(),
    delayHours: requestDelay,
    candidates: v.array(candidate),
    history: v.array(history),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    const company = await ctx.db.get(owner.companyId);
    const eligible = await reviewCompanyEligible(ctx, company);
    const settings = await ctx.db
      .query("reviewRequestSettings")
      .withIndex("by_company", (q) => q.eq("companyId", owner.companyId))
      .unique();
    const link = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
      .unique();
    const candidates: Array<
      Infer<typeof candidate> & { clientUserId?: Id<"clientUsers"> }
    > = [];
    if (eligible && link?.enabled) {
      const relationships = await ctx.db
        .query("clientRelationships")
        .withIndex("by_companyId_status", (q) =>
          q.eq("companyId", owner.companyId).eq("status", "active"),
        )
        .order("desc")
        .take(50);
      for (const relationship of relationships) {
        const a = await invitationAudience(
          ctx,
          owner.companyId,
          relationship._id,
        );
        if (a)
          candidates.push({
            relationshipId: relationship._id,
            label: relationship.displayName,
            ...a,
            email: a.email,
          });
      }
      const jobs = await ctx.db
        .query("jobs")
        .withIndex("by_companyId_status", (q) =>
          q.eq("companyId", owner.companyId).eq("status", "approved"),
        )
        .order("desc")
        .take(50);
      for (const job of jobs) {
        if (!job.clientRelationshipId) continue;
        const a = await invitationAudience(
          ctx,
          owner.companyId,
          job.clientRelationshipId,
          job._id,
        );
        if (a) {
          const r = await ctx.db.get(job.clientRelationshipId);
          candidates.push({
            relationshipId: job.clientRelationshipId,
            jobId: job._id,
            label: (r?.displayName ?? "") + " · " + job.scheduledDate,
            ...a,
            email: a.email,
          });
        }
      }
    }
    const rows = await ctx.db
      .query("reviewRequests")
      .withIndex("by_company_created", (q) =>
        q.eq("companyId", owner.companyId),
      )
      .order("desc")
      .take(50);
    for (const c of candidates) {
      const p = await ctx.db
        .query("reviewInvitationPreferences")
        .withIndex("by_company_email", (q) =>
          q.eq("companyId", owner.companyId).eq("email", c.email),
        )
        .unique();
      const denied = await ctx.db
        .query("reviewInvitationSuppressions")
        .withIndex("by_email", (q) => q.eq("email", c.email))
        .first();
      if (c.jobId)
        c.existingRequest = !!(await ctx.db
          .query("reviewRequests")
          .withIndex("by_company_job", (q) =>
            q.eq("companyId", owner.companyId).eq("jobId", c.jobId),
          )
          .first());
      c.permissionGranted =
        !!p?.granted && p.clientUserId === c.clientUserId && !denied;
    }
    const op = await invitationOperationReadiness(ctx, owner.companyId);
    const activated =
      !!op.operation && freshCompanyActivation(op.operation, settings);
    const businessReplyTo = await invitationBusinessReplyTo(
      ctx,
      owner.companyId,
    );
    const blocker =
      op.reason ??
      (!businessReplyTo
        ? "business_reply_to_required"
        : activated && settings?.reviewReplyTo === businessReplyTo
          ? ""
          : "company_activation_required");
    for (const c of candidates)
      c.deliveryBlocker =
        operationRestriction(op.operation, owner.companyId, c.email) ??
        undefined;
    return {
      eligible,
      collectionEnabled: link?.enabled === true,
      deliveryBlocker: blocker,
      deliveryActivated: activated,
      operationalReady: !op.reason && !!businessReplyTo,
      businessReplyTo,
      enabled: settings?.enabled ?? false,
      delayHours: settings?.delayHours ?? 24,
      candidates: candidates.map(({ clientUserId, ...rest }) => rest),
      history: rows.map((r) => ({
        id: r._id,
        recipientEmail: r.recipientEmail,
        source: r.source,
        requestedAt: r.requestedAt,
        scheduledAt: r.scheduledAt,
        status: r.status,
        failureReason: r.failureReason,
        completedAt: r.completedAt,
        deliveryAuthorized:
          !blocker &&
          !!op.operation &&
          r.operationalEpoch === op.operation.epoch &&
          activated &&
          r.deliveryActivation === settings?.deliveryActivation &&
          r.requestedAt >= op.operation.cutoff,
      })),
    };
  },
});
export const saveSettings = mutation({
  args: {
    sessionToken: v.string(),
    enabled: v.boolean(),
    delayHours: requestDelay,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    if (args.enabled) {
      const company = await ctx.db.get(owner.companyId),
        link = await ctx.db
          .query("companyReviewLinks")
          .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
          .unique();
      if (!link?.enabled || !(await reviewCompanyEligible(ctx, company)))
        throw Error("Review collection unavailable");
    }
    const old = await ctx.db
      .query("reviewRequestSettings")
      .withIndex("by_company", (q) => q.eq("companyId", owner.companyId))
      .unique();
    const now = Date.now();
    const transition = !!old?.enabled !== args.enabled;
    const settings = {
      companyId: owner.companyId,
      enabled: args.enabled,
      delayHours: args.delayHours,
      generation: (old?.generation ?? 0) + (transition ? 1 : 0),
      enabledAt: args.enabled && transition ? now : (old?.enabledAt ?? now),
      updatedAt: now,
    };
    if (old) await ctx.db.patch(old._id, settings);
    else await ctx.db.insert("reviewRequestSettings", settings);
    if (!args.enabled)
      await ctx.scheduler.runAfter(0, internal.reviewRequests.cancelDisabled, {
        companyId: owner.companyId,
        generation: settings.generation,
      });
    return null;
  },
});
export const requestManual = mutation({
  args: {
    sessionToken: v.string(),
    relationshipId: v.id("clientRelationships"),
    jobId: v.optional(v.id("jobs")),
    language: requestLanguage,
    requestKey: v.string(),
    expectedEmail: v.string(),
    expectedDestination: v.string(),
    expectedCompanyName: v.string(),
    confirmed: v.boolean(),
    sendConfirmed: v.optional(v.boolean()),
  },
  returns: v.object({
    requestId: v.id("reviewRequests"),
    status: requestStatus,
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    if (!args.confirmed || !/^\w{32}$/.test(args.requestKey))
      throw Error("Review request confirmation required");
    const a = await invitationAudience(
      ctx,
      owner.companyId,
      args.relationshipId,
      args.jobId,
    );
    if (
      !a ||
      a.email !== normalizedEmail(args.expectedEmail) ||
      a.destination !== args.expectedDestination ||
      a.companyName !== args.expectedCompanyName
    )
      throw Error(
        "Recipient or review destination changed. Review again before confirming.",
      );
    const key = args.jobId ? "job:" + args.jobId : "manual:" + args.requestKey;
    const old = await ctx.db
      .query("reviewRequests")
      .withIndex("by_company_key", (q) =>
        q.eq("companyId", owner.companyId).eq("key", key),
      )
      .unique();
    if (old) {
      if (
        args.sendConfirmed &&
        (!old.deliveryActivation || !old.operationalEpoch)
      )
        throw Error("Historical blocked request cannot be sent");
      if (
        old.clientRelationshipId !== args.relationshipId ||
        old.recipientEmail !== a.email ||
        old.destination !== a.destination ||
        old.language !== args.language
      )
        throw Error(
          "This review request already exists. New changes were not saved.",
        );
      return { requestId: old._id, status: old.status };
    }
    // The same general invitation cannot be recreated by rotating request keys.
    if (!args.jobId) {
      const recent = await ctx.db
        .query("reviewRequests")
        .withIndex("by_company_email_source", (q) =>
          q
            .eq("companyId", owner.companyId)
            .eq("recipientEmail", a.email)
            .eq("source", "manual"),
        )
        .order("desc")
        .first();
      if (recent && Date.now() - recent.requestedAt < DAY)
        throw Error(
          "A review request was already prepared for this customer today",
        );
    }
    await checkRateLimit(ctx, {
      key: "review-request:" + owner.companyId,
      limit: 20,
      windowMs: 3600000,
    });
    const activation = await ctx.db
      .query("reviewRequestSettings")
      .withIndex("by_company", (q) => q.eq("companyId", owner.companyId))
      .unique();
    if (args.sendConfirmed) {
      if (!activation?.deliveryActivation)
        throw Error("Owner activation required");
      const p = await ctx.db
        .query("reviewInvitationPreferences")
        .withIndex("by_company_email", (q) =>
          q.eq("companyId", owner.companyId).eq("email", a.email),
        )
        .unique();
      const denied = await ctx.db
        .query("reviewInvitationSuppressions")
        .withIndex("by_email", (q) => q.eq("email", a.email))
        .first();
      if (
        !p?.granted ||
        !a.clientUserId ||
        p.clientUserId !== a.clientUserId ||
        denied
      )
        throw Error("Customer permission required or suppressed");
      const op = await invitationOperationReadiness(
        ctx,
        owner.companyId,
        a.email,
      );
      if (op.reason || !op.operation)
        throw Error(op.reason ?? "operational_activation_required");
      if (!freshCompanyActivation(op.operation, activation))
        throw Error("Fresh owner activation required");
      invitationSenderConfig();
    }
    reviewInvitation({ ...a, language: args.language });
    const requestId = await insertRequest(ctx, {
      ...a,
      email: a.email,
      companyId: owner.companyId,
      clientRelationshipId: args.relationshipId,
      jobId: args.jobId,
      key,
      source: "manual",
      deliveryActivation: args.sendConfirmed
        ? activation?.deliveryActivation
        : undefined,
      operationalEpoch: args.sendConfirmed
        ? activation?.operationalEpoch
        : undefined,
      scheduledAt: Date.now(),
      language: args.language,
    });
    return { requestId, status: "scheduled" as const };
  },
});
export const cancel = mutation({
  args: { sessionToken: v.string(), requestId: v.id("reviewRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken),
      row = await ctx.db.get(args.requestId);
    if (!row || row.companyId !== owner.companyId)
      throw Error("Request unavailable");
    if (["accepted", "delivered", "suppressed"].includes(row.status))
      return null;
    if (row.inFlightAt) {
      await ctx.db.patch(row._id, {
        cancelRequested: true,
        updatedAt: Date.now(),
      });
      return null;
    }
    if (row.status !== "cancelled")
      await ctx.db.patch(row._id, {
        status: "cancelled",
        cancelRequested: true,
        failureReason: "owner_cancelled",
        updatedAt: Date.now(),
      });
    return null;
  },
});
export const retry = mutation({
  args: {
    sessionToken: v.string(),
    requestId: v.id("reviewRequests"),
    confirmed: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken),
      row = await ctx.db.get(args.requestId);
    if (!row || row.companyId !== owner.companyId)
      throw Error("Request unavailable");
    if (
      args.confirmed &&
      row.deliveryActivation &&
      ["failed", "unknown"].includes(row.status) &&
      !row.cancelRequested
    ) {
      const reason = await invitationSendEligibility(ctx, row);
      if (reason) throw Error(reason);
      await checkRateLimit(ctx, {
        key: "review-request-retry:" + owner.companyId,
        limit: 20,
        windowMs: 3600000,
      });
      await ctx.scheduler.runAfter(0, internal.reviewInvitationActions.send, {
        requestId: row._id,
      });
      return null;
    }
    // No retry can invoke a provider or reset a key while communication safeguards are absent.
    throw Error(
      "Review invitation delivery is blocked until communication safeguards are ready",
    );
  },
});
export const cancelDisabled = internalMutation({
  args: { companyId: v.id("companies"), generation: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("reviewRequests")
      .withIndex("by_company_source_status", (q) =>
        q
          .eq("companyId", args.companyId)
          .eq("source", "automatic")
          .eq("status", "scheduled"),
      )
      .take(100);
    let changed = 0;
    for (const r of rows)
      if ((r.generation ?? 0) < args.generation) {
        await ctx.db.patch(r._id, {
          status: "cancelled",
          failureReason: "automation_disabled",
          updatedAt: Date.now(),
        });
        changed++;
      }
    if (rows.length === 100 && changed)
      await ctx.scheduler.runAfter(
        0,
        internal.reviewRequests.cancelDisabled,
        args,
      );
    return null;
  },
});
export const dispatch = internalMutation({
  args: { requestId: v.id("reviewRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const r = await ctx.db.get(args.requestId);
    if (!r || r.status !== "scheduled" || r.scheduledAt > Date.now())
      return null;
    if (r.deliveryActivation) {
      await ctx.scheduler.runAfter(
        0,
        internal.reviewInvitationActions.send,
        args,
      );
      return null;
    }
    let reason: string | undefined;
    if (r.source === "automatic") {
      const s = await ctx.db
        .query("reviewRequestSettings")
        .withIndex("by_company", (q) => q.eq("companyId", r.companyId))
        .unique();
      if (!s?.enabled || s.generation !== r.generation)
        reason = "automation_disabled";
    }
    const a = await invitationAudience(
      ctx,
      r.companyId,
      r.clientRelationshipId,
      r.jobId,
    );
    if (
      !a ||
      a.email !== r.recipientEmail ||
      a.clientUserId !== r.clientUserId ||
      a.destination !== r.destination ||
      a.companyName !== r.companyName
    )
      reason ??= "recipient_or_service_changed";
    await ctx.db.patch(r._id, {
      status: reason ? "cancelled" : "failed",
      failureReason: reason ?? REVIEW_DELIVERY_BLOCKER,
      updatedAt: Date.now(),
    });
    return null;
  },
});

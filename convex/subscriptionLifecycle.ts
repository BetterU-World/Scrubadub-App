import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  lifecycleSnapshot,
  scrubFeedback,
  feedbackReasons,
  subscriptionLifecycleLaunchAt,
} from "./lib/subscriptionLifecycleModel";
import { queueFounder, type FounderKind } from "./lib/founderNotifications";
import {
  requireOwnerSession,
  requireSuperadminSession,
} from "./lib/sessionAuth";
import { companySubscriptionAllowsWrites } from "./lib/subscriptionGating";

// Explicit rollout boundary: old Stripe deliveries may enrich history but never email.
function notifyFor(at: number) {
  const launch = subscriptionLifecycleLaunchAt();
  return launch !== null && at >= launch;
}
async function feedbackFingerprint(parts: unknown[]) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(parts)),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
async function details(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  subscriptionId: string,
  plan: string,
  context: string,
) {
  const company = await ctx.db.get(companyId);
  const owner = await ctx.db
    .query("users")
    .withIndex("by_companyId_role", (q) =>
      q.eq("companyId", companyId).eq("role", "owner"),
    )
    .first();
  return {
    Company: company?.name ?? "Unavailable",
    Name: owner?.name ?? "Unavailable",
    Email: owner?.email ?? "Unavailable",
    Subscription: subscriptionId,
    Plan: plan,
    Context: context,
    "Current SCRUB access (company policy)": company
      ? (await companySubscriptionAllowsWrites(ctx, company))
        ? "Writes permitted"
        : "Read-only"
      : "Unavailable",
    "Admin path": `/admin/companies/${companyId}`,
  };
}

async function recordFeedback(
  ctx: MutationCtx,
  input: Omit<Doc<"subscriptionCancellationFeedback">, "_id" | "_creationTime">,
  allowNotification: boolean,
) {
  const duplicate = await ctx.db
    .query("subscriptionCancellationFeedback")
    .withIndex("by_fingerprint", (q) => q.eq("fingerprint", input.fingerprint))
    .first();
  if (duplicate) return duplicate._id;
  if (input.episodeId) {
    const prior = await ctx.db
      .query("subscriptionCancellationFeedback")
      .withIndex("by_episode", (q) => q.eq("episodeId", input.episodeId))
      .order("desc")
      .take(100);
    const unchanged = prior.find(
      (f) =>
        f.source === input.source &&
        f.reason === input.reason &&
        (f.comment?.trim() ?? "") === (input.comment?.trim() ?? ""),
    );
    if (unchanged) return unchanged._id;
  }
  const id = await ctx.db.insert("subscriptionCancellationFeedback", input);
  // No episode means intent only, not confirmed cancellation. Never notify about it.
  if (
    input.episodeId &&
    allowNotification &&
    notifyFor(input.createdAt) &&
    (input.comment || (input.reason && input.reason !== "prefer_not_to_say"))
  ) {
    const episode = await ctx.db.get(input.episodeId);
    if (episode)
      await queueFounder(ctx, `feedback:${id}`, "cancellation_feedback", {
        ...(await details(
          ctx,
          input.companyId,
          input.subscriptionId,
          episode.plan,
          episode.context,
        )),
        Source: input.source,
        Reason: input.reason ?? "Not provided",
        Feedback: input.comment ?? "Not provided",
        "Received at": new Date(input.createdAt).toISOString(),
      });
    await ctx.db.patch(id, { notificationHandled: true });
  }
  return id;
}

export const saveIntent = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    intentId: v.string(),
    feedback: scrubFeedback,
    episodeId: v.optional(v.id("subscriptionCancellationEpisodes")),
  },
  returns: v.union(v.id("subscriptionCancellationFeedback"), v.null()),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(args.intentId))
      throw new Error("Invalid feedback intent");
    const reason = args.feedback.reason;
    const comment = args.feedback.comment?.trim();
    if (
      reason &&
      !feedbackReasons.includes(reason as (typeof feedbackReasons)[number])
    )
      throw new Error("Invalid cancellation reason");
    if ((args.feedback.comment?.length ?? 0) > 2000)
      throw new Error("Feedback must be at most 2000 characters");
    if (!reason && !comment) return null;
    const company = await ctx.db.get(owner.companyId);
    if (!company?.stripeSubscriptionId)
      throw new Error("No subscription found");
    if (args.episodeId) {
      const episode = await ctx.db.get(args.episodeId);
      const current = await ctx.db
        .query("subscriptionLifecycleAccounts")
        .withIndex("by_subscription", (q) =>
          q.eq("snapshot.subscriptionId", company.stripeSubscriptionId!),
        )
        .unique();
      if (
        !episode ||
        episode.companyId !== owner.companyId ||
        episode.subscriptionId !== company.stripeSubscriptionId ||
        !current ||
        !(
          current.snapshot.scheduled || current.snapshot.status === "canceled"
        ) ||
        (current.currentEpisodeId
          ? current.currentEpisodeId !== episode._id
          : episode.requestedAt !== current.snapshot.requestedAt) ||
        episode.reversedAt
      )
        throw new Error("Cancellation episode is no longer current");
    }
    return await recordFeedback(
      ctx,
      {
        companyId: company._id,
        subscriptionId: company.stripeSubscriptionId,
        ownerId: owner._id,
        source: "scrub",
        reason,
        comment,
        intentId: args.intentId,
        createdAt: Date.now(),
        episodeId: args.episodeId,
        fingerprint: `scrub:${company.stripeSubscriptionId}:${args.intentId}`,
      },
      !!args.episodeId,
    );
  },
});

export const ownerCancellation = query({
  args: { userId: v.id("users"), sessionToken: v.string() },
  returns: v.union(v.id("subscriptionCancellationEpisodes"), v.null()),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const company = await ctx.db.get(owner.companyId);
    if (!company?.stripeSubscriptionId) return null;
    const account = await ctx.db
      .query("subscriptionLifecycleAccounts")
      .withIndex("by_subscription", (q) =>
        q.eq("snapshot.subscriptionId", company.stripeSubscriptionId!),
      )
      .unique();
    if (
      !account ||
      !(account.snapshot.scheduled || account.snapshot.status === "canceled")
    )
      return null;
    if (account.currentEpisodeId) {
      const current = await ctx.db.get(account.currentEpisodeId);
      return current &&
        current.companyId === owner.companyId &&
        current.subscriptionId === company.stripeSubscriptionId &&
        !current.reversedAt
        ? current._id
        : null;
    }
    const episodes = await ctx.db
      .query("subscriptionCancellationEpisodes")
      .withIndex("by_subscription_request", (q) =>
        q
          .eq("subscriptionId", company.stripeSubscriptionId!)
          .eq("requestedAt", account.snapshot.requestedAt),
      )
      .order("desc")
      .take(101);
    if (episodes.length > 100) return null;
    const current = episodes.filter(
      (e) => e.requestedAt === account.snapshot.requestedAt && !e.reversedAt,
    );
    return current.length === 1 ? current[0]._id : null;
  },
});

export const feedbackForAction = internalQuery({
  args: {
    id: v.id("subscriptionCancellationFeedback"),
    companyId: v.id("companies"),
    subscriptionId: v.string(),
    ownerId: v.id("users"),
  },
  returns: v.union(
    v.null(),
    v.object({
      id: v.id("subscriptionCancellationFeedback"),
      intentId: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (
      !row ||
      row.companyId !== args.companyId ||
      row.subscriptionId !== args.subscriptionId ||
      row.ownerId !== args.ownerId ||
      !row.intentId ||
      row.episodeId
    )
      return null;
    return { id: row._id, intentId: row.intentId };
  },
});

export const reactivationEvidence = internalQuery({
  args: {
    customerId: v.string(),
    subscriptionId: v.string(),
    eventCreated: v.number(),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    const company = await ctx.db
      .query("companies")
      .withIndex("by_stripeCustomerId", (q) =>
        q.eq("stripeCustomerId", args.customerId),
      )
      .first();
    return company?.subscriptionStatus === "canceled" &&
      company.stripeSubscriptionId &&
      company.stripeSubscriptionId !== args.subscriptionId &&
      company.stripeSubscriptionEventCreatedAt !== undefined &&
      args.eventCreated > company.stripeSubscriptionEventCreatedAt
      ? company.stripeSubscriptionId
      : null;
  },
});

export const observe = internalMutation({
  args: {
    snapshot: lifecycleSnapshot,
    eventCreated: v.number(),
    eventId: v.string(),
    previousStatus: v.optional(v.string()),
    previousScheduled: v.optional(v.boolean()),
    previousRequestedAt: v.optional(v.number()),
    feedbackId: v.optional(v.id("subscriptionCancellationFeedback")),
    intentId: v.optional(v.string()),
    historical: v.optional(v.boolean()),
    feedbackChanged: v.optional(v.boolean()),
    reactivatedFrom: v.optional(v.string()),
    deleted: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const s = args.snapshot;
    const continues = [
      "active",
      "trialing",
      "past_due",
      "unpaid",
      "paused",
    ].includes(s.status);
    const company = await ctx.db
      .query("companies")
      .withIndex("by_stripeCustomerId", (q) =>
        q.eq("stripeCustomerId", s.customerId),
      )
      .first();
    if (!company) return null;
    const delivered = await ctx.db
      .query("subscriptionLifecycleEvents")
      .withIndex("by_stripeEventId", (q) => q.eq("stripeEventId", args.eventId))
      .first();
    if (delivered) return null;
    const account = await ctx.db
      .query("subscriptionLifecycleAccounts")
      .withIndex("by_subscription", (q) =>
        q.eq("snapshot.subscriptionId", s.subscriptionId),
      )
      .unique();
    const latest = !account || args.eventCreated > account.eventCreated;
    let accountId = account?._id;
    // Stripe timestamps have second precision. Never choose an arbitrary winner for conflicting ties.
    if (latest) {
      if (account)
        await ctx.db.patch(account._id, {
          snapshot: s,
          eventCreated: args.eventCreated,
        });
      else
        accountId = await ctx.db.insert("subscriptionLifecycleAccounts", {
          companyId: company._id,
          snapshot: s,
          eventCreated: args.eventCreated,
        });
    }
    const payment = await ctx.db
      .query("founderBillingFacts")
      .withIndex("by_customer_subscription", (q) =>
        q.eq("customerId", s.customerId).eq("subscriptionId", s.subscriptionId),
      )
      .unique();
    const paidAt = Number(payment?.payment?.["Paid at"]);
    const cancellationAt = s.requestedAt ?? args.eventCreated;
    let context =
      paidAt > 0 && paidAt * 1000 <= cancellationAt
        ? "Previously paid (verified invoice)"
        : s.status === "trialing" ||
            (!!s.trialEnd && cancellationAt < s.trialEnd)
          ? "Trial; payment history unverified"
          : "Payment history unavailable";
    const at = args.eventCreated;
    const notifications = !args.historical && notifyFor(at);
    const prevStatus =
      args.previousStatus ?? (latest ? account?.snapshot.status : undefined);
    const prevScheduled =
      args.previousScheduled ??
      (latest ? account?.snapshot.scheduled : undefined);
    let episode: Doc<"subscriptionCancellationEpisodes"> | null = null;
    // canceled_at is Stripe's cancellation-request instant (not effective termination).
    const requestAt = s.requestedAt ?? args.previousRequestedAt;
    if (s.scheduled || s.status === "canceled" || prevScheduled) {
      let key = requestAt
        ? `${s.subscriptionId}:${requestAt}`
        : `${s.subscriptionId}:observed:${args.eventId}`;
      const candidates = await ctx.db
        .query("subscriptionCancellationEpisodes")
        .withIndex("by_subscription_request", (q) =>
          q.eq("subscriptionId", s.subscriptionId).eq("requestedAt", requestAt),
        )
        .order("desc")
        .take(101);
      if (candidates.length > 100)
        throw new Error(
          "Cancellation timestamp has too many episodes; manual review required",
        );
      const matches = candidates.filter((e) => e.requestedAt === requestAt);
      episode =
        matches.find((e) => e.requestEventId === args.eventId) ??
        matches.find((e) => !e.reversedAt) ??
        matches[0] ??
        null;
      const pointed = account?.currentEpisodeId
        ? await ctx.db.get(account.currentEpisodeId)
        : null;
      // Explicit cancel_at (including awards) may lack canceled_at. Correlate its
      // subsequent updates/end through the observed open episode, without inventing a request date.
      if (
        !episode &&
        pointed &&
        !pointed.reversedAt &&
        !pointed.terminated &&
        (!requestAt ||
          (!account?.snapshot.requestedAt && s.status === "canceled" && latest))
      )
        episode = pointed;
      if (
        !episode &&
        pointed?.terminated &&
        s.scheduled &&
        s.endsAt &&
        s.endsAt === pointed.endedAt &&
        at < pointed.endedAt
      ) {
        // A delayed explicit-date scheduling event can identify the already observed end.
        await ctx.db.patch(pointed._id, {
          requestedAt: s.requestedAt,
          context,
        });
        episode = await ctx.db.get(pointed._id);
      }
      // A real cancel-after-reversal transition can share Stripe's second timestamp.
      // Preserve a separate episode using the signed request event identity.
      if (
        episode?.reversedAt &&
        s.scheduled &&
        s.status !== "canceled" &&
        prevScheduled === false &&
        episode.requestEventId !== args.eventId &&
        at >= episode.reversedAt
      ) {
        key += `:${args.eventId}`;
        episode = null;
      }
      if (!episode) {
        const id = await ctx.db.insert("subscriptionCancellationEpisodes", {
          key,
          companyId: company._id,
          subscriptionId: s.subscriptionId,
          requestedAt: requestAt,
          observedAt: at,
          plan: s.plan,
          context,
          historical:
            !!args.historical ||
            (requestAt
              ? subscriptionLifecycleLaunchAt() !== null &&
                !notifyFor(requestAt)
              : prevScheduled !== false),
          requestEventId: args.eventId,
          endsAt: s.endsAt,
          terminationReason: s.stripeReason,
        });
        episode = await ctx.db.get(id);
      }
      if (
        episode &&
        accountId &&
        (latest || at >= (account?.eventCreated ?? 0))
      )
        await ctx.db.patch(accountId, { currentEpisodeId: episode._id });
      if (episode && at >= (episode.stateObservedAt ?? 0))
        await ctx.db.patch(episode._id, {
          stateObservedAt: at,
          ...(s.endsAt ? { endsAt: s.endsAt } : {}),
          ...(s.endedAt ? { endedAt: s.endedAt } : {}),
          ...(s.stripeReason ? { terminationReason: s.stripeReason } : {}),
          ...(s.status === "canceled" ? { terminated: true } : {}),
          ...(prevScheduled && !s.scheduled && continues
            ? { reversedAt: at }
            : {}),
        });
    }
    context = episode?.context ?? context;
    // Re-evaluate against the fixed cutoff: an episode may have been captured
    // before notification rollout was configured. Event recency cannot make
    // an ambiguous or pre-launch request new.
    const historicalCancellation =
      !!episode &&
      (episode.historical === true ||
        !notifyFor(episode.requestedAt ?? episode.observedAt));
    // Link only explicit action feedback or an exact intent echoed in Stripe metadata.
    if (episode && (args.feedbackId || args.intentId)) {
      const candidate = args.feedbackId
        ? await ctx.db.get(args.feedbackId)
        : await ctx.db
            .query("subscriptionCancellationFeedback")
            .withIndex("by_fingerprint", (q) =>
              q.eq("fingerprint", `scrub:${s.subscriptionId}:${args.intentId}`),
            )
            .first();
      if (
        candidate &&
        candidate.companyId === company._id &&
        candidate.subscriptionId === s.subscriptionId &&
        candidate.createdAt <= at + 60_000 &&
        (!candidate.episodeId || candidate.episodeId === episode._id)
      ) {
        // A carried-over metadata intent must never attach a later episode's feedback.
        if (candidate.createdAt >= (episode.requestedAt ?? at) - 30 * 60_000) {
          const existingFeedback = await ctx.db
            .query("subscriptionCancellationFeedback")
            .withIndex("by_episode", (q) => q.eq("episodeId", episode!._id))
            .take(100);
          const unchanged = existingFeedback.some(
            (f) =>
              f._id !== candidate._id &&
              f.source === candidate.source &&
              f.reason === candidate.reason &&
              (f.comment ?? "") === (candidate.comment ?? ""),
          );
          await ctx.db.patch(candidate._id, {
            episodeId: episode._id,
            ...(unchanged ? { notificationHandled: true } : {}),
          });
        }
      }
    }
    // Stripe validates its own input; retain the original native response in full.
    const stripeComment = s.stripeComment?.trim() ? s.stripeComment : undefined;
    const stripeMeaningful = !!(s.stripeFeedback || stripeComment);
    if (stripeMeaningful)
      await recordFeedback(
        ctx,
        {
          companyId: company._id,
          subscriptionId: s.subscriptionId,
          episodeId: episode?._id,
          source: "stripe",
          reason: s.stripeFeedback,
          comment: stripeComment,
          createdAt: at,
          notificationHandled:
            !notifications || (historicalCancellation && !args.feedbackChanged),
          fingerprint: await feedbackFingerprint([
            "stripe",
            s.subscriptionId,
            episode?.key ?? requestAt ?? null,
            s.stripeFeedback,
            stripeComment?.trim(),
          ]),
        },
        false,
      );

    const episodeFeedback = episode
      ? await ctx.db
          .query("subscriptionCancellationFeedback")
          .withIndex("by_episode", (q) => q.eq("episodeId", episode!._id))
          .take(101)
      : [];
    if (episodeFeedback.length > 100)
      throw new Error(
        "Cancellation feedback requires manual review: episode exceeds processing bound",
      );
    episodeFeedback.sort((a, b) => b.createdAt - a.createdAt);
    const scrubForEmail = episodeFeedback.find((f) => f.source === "scrub");
    const stripeForEmail = episodeFeedback.find((f) => f.source === "stripe");
    const events: Array<{
      kind: string;
      key: string;
      notification?: FounderKind;
    }> = [];
    if (
      s.scheduled &&
      s.status !== "canceled" &&
      episode &&
      !historicalCancellation &&
      (prevScheduled === false || (!account && !!requestAt))
    )
      events.push({
        kind: "Cancellation requested",
        key: `requested:${episode.key}`,
        notification: "cancellation_requested",
      });
    if (s.status === "canceled" && episode)
      events.push({
        kind: "Subscription ended",
        key: `ended:${episode.key}`,
        notification: "subscription_ended",
      });
    if (prevScheduled && !s.scheduled && continues && episode)
      events.push({
        kind: "Cancellation reversed",
        key: `reversed:${episode.key}`,
        notification: "cancellation_reversed",
      });
    if (latest && ["active", "trialing"].includes(s.status)) {
      const prior = await ctx.db
        .query("subscriptionCancellationEpisodes")
        .withIndex("by_company", (q) => q.eq("companyId", company._id))
        .order("desc")
        .take(100);
      if (
        !account &&
        s.startedAt &&
        (args.reactivatedFrom ||
          prior.some(
            (e) =>
              e.subscriptionId !== s.subscriptionId &&
              e.endedAt &&
              e.endedAt < s.startedAt!,
          ))
      )
        events.push({
          kind: "Customer reactivated",
          key: `reactivated:${s.subscriptionId}`,
          notification: "reactivated",
        });
      else if (!account && s.startedAt && s.startedAt >= at - 1000)
        events.push({
          kind:
            s.status === "trialing"
              ? "Trial started"
              : "Subscription activated",
          key: `started:${s.subscriptionId}`,
        });
      else if (prevStatus === "trialing" && s.status === "active")
        events.push({
          kind: "Trial ended; subscription active (payment unverified)",
          key: `trial-active:${s.subscriptionId}`,
        });
    }
    let cancellationQueued = false;
    for (const event of events) {
      const existing = await ctx.db
        .query("subscriptionLifecycleEvents")
        .withIndex("by_key", (q) => q.eq("key", event.key))
        .unique();
      if (existing) continue;
      await ctx.db.insert("subscriptionLifecycleEvents", {
        companyId: company._id,
        subscriptionId: s.subscriptionId,
        ...{ key: event.key, kind: event.kind },
        stripeEventId: args.eventId,
        at,
        plan: s.plan,
        context,
        episodeId: episode?._id,
      });
      const actualEventAt =
        event.notification === "cancellation_requested"
          ? (episode?.requestedAt ?? (prevScheduled === false ? at : undefined))
          : event.notification === "subscription_ended"
            ? (s.endedAt ??
              (args.deleted || (prevStatus && prevStatus !== "canceled")
                ? at
                : undefined))
            : at;
      if (
        event.notification &&
        notifications &&
        actualEventAt &&
        notifyFor(actualEventAt)
      ) {
        await queueFounder(ctx, `lifecycle:${event.key}`, event.notification, {
          ...(await details(
            ctx,
            company._id,
            s.subscriptionId,
            s.plan,
            context,
          )),
          Event: event.kind,
          "Event date": new Date(at).toISOString(),
          "Subscription status": s.status,
          "Automatic renewal":
            s.scheduled || s.status === "canceled"
              ? "Cancelled"
              : "Not scheduled to cancel",
          "Effective subscription end": s.endsAt
            ? new Date(s.endsAt).toISOString()
            : "Unavailable",
          "Awarded access expiration": s.awardedUntil
            ? new Date(s.awardedUntil).toISOString()
            : "Unavailable",
          "Access note":
            "Subscription cancellation is not proof of loss of SCRUB access. See current access on the admin record.",
          "SCRUB reason": scrubForEmail?.reason ?? "Not provided",
          "SCRUB feedback": scrubForEmail?.comment ?? "Not provided",
          "Stripe reason":
            stripeForEmail?.reason ?? s.stripeReason ?? "Not provided",
          "Stripe feedback": stripeForEmail?.comment ?? "Not provided",
        });
        if (
          event.notification === "cancellation_requested" ||
          event.notification === "subscription_ended"
        )
          cancellationQueued = true;
      }
    }
    // Emit a distinct feedback email only if the event email did not already include it.
    if (episode && !cancellationQueued && notifications) {
      for (const f of episodeFeedback) {
        if (f.notificationHandled || !notifyFor(f.createdAt) || args.historical)
          continue;
        if (!f.comment && (!f.reason || f.reason === "prefer_not_to_say"))
          continue;
        // Existing response emails and event-included responses share a durable marker.
        await queueFounder(ctx, `feedback:${f._id}`, "cancellation_feedback", {
          ...(await details(
            ctx,
            company._id,
            s.subscriptionId,
            s.plan,
            context,
          )),
          Source: f.source,
          Reason: f.reason ?? "Not provided",
          Feedback: f.comment ?? "Not provided",
        });
        await ctx.db.patch(f._id, { notificationHandled: true });
      }
    } else if (episode && cancellationQueued) {
      for (const f of episodeFeedback) {
        await ctx.db.patch(f._id, { notificationHandled: true });
      }
    }
    // Stale/tied deliveries may enrich history; they never drive the account snapshot.
    return null;
  },
});

const recordView = v.object({
  id: v.string(),
  subscriptionId: v.string(),
  kind: v.string(),
  at: v.number(),
  plan: v.string(),
  context: v.string(),
  reason: v.string(),
  comment: v.string(),
});
export const history = query({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    companyId: v.id("companies"),
  },
  returns: v.object({ records: v.array(recordView), limited: v.boolean() }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const [events, feedback] = await Promise.all([
      ctx.db
        .query("subscriptionLifecycleEvents")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .order("desc")
        .take(101),
      ctx.db
        .query("subscriptionCancellationFeedback")
        .withIndex("by_company", (q) => q.eq("companyId", args.companyId))
        .order("desc")
        .take(101),
    ]);
    const records: Array<{
      id: string;
      subscriptionId: string;
      kind: string;
      at: number;
      plan: string;
      context: string;
      reason: string;
      comment: string;
    }> = events.slice(0, 100).map((e) => ({
      id: e._id,
      subscriptionId: e.subscriptionId,
      kind: e.kind,
      at: e.at,
      plan: e.plan,
      context: e.context,
      reason: "",
      comment: "",
    }));
    for (const f of feedback.slice(0, 100)) {
      const episode = f.episodeId ? await ctx.db.get(f.episodeId) : null;
      records.push({
        id: f._id,
        subscriptionId: f.subscriptionId,
        kind: `${f.source} feedback — ${episode ? (episode.reversedAt ? "cancellation reversed" : "confirmed cancellation") : "before cancellation / correlation unavailable"}`,
        at: f.createdAt,
        plan: episode?.plan ?? "Unavailable",
        context: episode?.context ?? "Unverified",
        reason: f.reason ?? "Not provided",
        comment: f.comment ?? "",
      });
    }
    return {
      records: records.sort((a, b) => b.at - a.at),
      limited: events.length > 100 || feedback.length > 100,
    };
  },
});

export const recentActivity = query({
  args: { userId: v.id("users"), sessionToken: v.string() },
  returns: v.array(
    v.object({
      companyId: v.id("companies"),
      company: v.string(),
      ...recordView.fields,
    }),
  ),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const events = await ctx.db
      .query("subscriptionLifecycleEvents")
      .order("desc")
      .take(50);
    return await Promise.all(
      events.map(async (e) => {
        const company = await ctx.db.get(e.companyId);
        const feedback = e.episodeId
          ? await ctx.db
              .query("subscriptionCancellationFeedback")
              .withIndex("by_episode", (q) => q.eq("episodeId", e.episodeId))
              .take(20)
          : [];
        feedback.sort((a, b) => b.createdAt - a.createdAt);
        const primary =
          feedback.find((f) => f.source === "scrub" && f.reason) ??
          feedback.find((f) => f.reason);
        return {
          companyId: e.companyId,
          company: company?.name ?? "Unavailable",
          id: e._id,
          subscriptionId: e.subscriptionId,
          kind: e.kind,
          at: e.at,
          plan: e.plan,
          context: e.context,
          reason: primary?.reason ?? "No feedback available",
          comment: primary?.comment ?? "",
        };
      }),
    );
  },
});

export const feedbackReport = query({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    reason: v.optional(v.string()),
    context: v.optional(v.string()),
    stage: v.optional(v.string()),
    plan: v.optional(v.string()),
  },
  returns: v.object({
    limited: v.boolean(),
    total: v.number(),
    responded: v.number(),
    noFeedback: v.number(),
    unavailable: v.number(),
    reasons: v.record(v.string(), v.number()),
    rows: v.array(
      v.object({
        id: v.id("subscriptionCancellationEpisodes"),
        companyId: v.id("companies"),
        company: v.string(),
        subscriptionId: v.string(),
        at: v.number(),
        plan: v.string(),
        context: v.string(),
        stage: v.string(),
        reason: v.string(),
        terminationReason: v.string(),
        feedback: v.array(
          v.object({
            source: v.string(),
            reason: v.string(),
            comment: v.string(),
          }),
        ),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    await requireSuperadminSession(ctx, args.sessionToken, args.userId);
    const episodes = await ctx.db
      .query("subscriptionCancellationEpisodes")
      .withIndex("by_observedAt", (q) =>
        q
          .gte("observedAt", args.from ?? 0)
          .lte("observedAt", args.to ?? Date.now()),
      )
      .order("desc")
      .take(201);
    const rows = [];
    const reasons: Record<string, number> = {};
    let responded = 0;
    let unavailable = 0;
    for (const e of episodes.slice(0, 200)) {
      const stage = e.reversedAt
        ? "Reversed"
        : e.terminated || e.endedAt
          ? "Ended"
          : "Scheduled";
      if (
        (args.stage && stage !== args.stage) ||
        (args.context && !e.context.startsWith(args.context)) ||
        (args.plan && !e.plan.toLowerCase().includes(args.plan.toLowerCase()))
      )
        continue;
      const feedback = await ctx.db
        .query("subscriptionCancellationFeedback")
        .withIndex("by_episode", (q) => q.eq("episodeId", e._id))
        .order("desc")
        .take(21);
      if (feedback.length > 20)
        throw new Error(
          "Feedback episode exceeds reporting bound; inspect individual customer history",
        );
      feedback.sort((a, b) => b.createdAt - a.createdAt);
      const primary =
        feedback.find((f) => f.source === "scrub" && f.reason) ??
        feedback.find((f) => f.source === "stripe" && f.reason);
      const reason =
        primary?.reason ??
        (feedback.length
          ? "written_feedback_only"
          : e.historical
            ? "historical_feedback_unavailable"
            : "no_feedback");
      if (args.reason && reason !== args.reason) continue;
      if (feedback.length) {
        responded++;
        reasons[reason] = (reasons[reason] ?? 0) + 1;
      } else if (e.historical) unavailable++;
      const company = await ctx.db.get(e.companyId);
      rows.push({
        id: e._id,
        companyId: e.companyId,
        company: company?.name ?? "Unavailable",
        subscriptionId: e.subscriptionId,
        at: e.requestedAt ?? e.observedAt,
        plan: e.plan,
        context: e.context,
        stage,
        reason,
        terminationReason: e.terminationReason ?? "Unavailable",
        feedback: feedback.map((f) => ({
          source: f.source,
          reason: f.reason ?? "Not provided",
          comment: f.comment ?? "",
        })),
      });
    }
    return {
      limited: episodes.length > 200,
      total: rows.length,
      responded,
      noFeedback: rows.length - responded - unavailable,
      unavailable,
      reasons,
      rows,
    };
  },
});

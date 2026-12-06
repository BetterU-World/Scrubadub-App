import { linkCompletedReview } from "./lib/reviewRequestEligibility";
import { companySubscriptionEligibility } from "./lib/subscriptionGating";
import { miniSiteAppearanceValidator } from "./lib/miniSiteAppearance";
import { ConvexError, v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  requireOwnerSession,
  requireVerifiedClientSession,
} from "./lib/sessionAuth";
import { feedbackInput, feedbackContent } from "./lib/feedbackModel";
import {
  reviewCompanyEligible,
  serviceReviewEligible,
} from "./lib/serviceReviewEligibility";
import { checkRateLimit } from "./lib/rateLimit";
import { hashTokenForLookup } from "./lib/tokenHash";
import { publicBrandingUrl } from "./lib/micrositeMedia";
import { isMiniSitePublished } from "./lib/miniSiteSeo";
const PUBLIC_ID = /^[a-f0-9]{40}$/;
const NONCE = /^[a-f0-9]{32}$/;
const linkState = v.object({
  publicId: v.union(v.string(), v.null()),
  enabled: v.boolean(),
  eligible: v.boolean(),
});
export const getCollection = query({
  args: { sessionToken: v.string() },
  returns: linkState,
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    const link = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
      .unique();
    return {
      publicId: link?.publicId ?? null,
      enabled: link?.enabled ?? false,
      eligible: await reviewCompanyEligible(
        ctx,
        await ctx.db.get(owner.companyId),
      ),
    };
  },
});
export const setCollectionEnabled = mutation({
  args: { sessionToken: v.string(), enabled: v.boolean() },
  returns: linkState,
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    const eligible = await reviewCompanyEligible(
      ctx,
      await ctx.db.get(owner.companyId),
    );
    if (args.enabled && !eligible)
      throw new Error("Review collection unavailable");
    const existing = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { enabled: args.enabled });
      return { publicId: existing.publicId, enabled: args.enabled, eligible };
    }
    if (!args.enabled) return { publicId: null, enabled: false, eligible };
    for (let i = 0; i < 10; i++) {
      const bytes = crypto.getRandomValues(new Uint8Array(20));
      const publicId = Array.from(bytes, (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      if (
        !(await ctx.db
          .query("companyReviewLinks")
          .withIndex("by_publicId", (q) => q.eq("publicId", publicId))
          .unique())
      ) {
        await ctx.db.insert("companyReviewLinks", {
          companyId: owner.companyId,
          publicId,
          enabled: true,
          createdAt: Date.now(),
        });
        return { publicId, enabled: true, eligible };
      }
    }
    throw new Error("Unable to provision review link");
  },
});
export const getPublicCompany = query({
  args: { publicId: v.string(), refreshKey: v.optional(v.number()) },
  returns: v.union(
    v.null(),
    v.object({
      companyName: v.string(),
      companyLogoUrl: v.union(v.string(), v.null()),
      appearance: v.optional(miniSiteAppearanceValidator),
      refreshAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    if (!PUBLIC_ID.test(args.publicId)) return null;
    const link = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_publicId", (q) => q.eq("publicId", args.publicId))
      .unique();
    if (!link?.enabled) return null;
    const company = await ctx.db.get(link.companyId);
    if (!company || !(await reviewCompanyEligible(ctx, company))) return null;
    const site = await ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q) => q.eq("companyId", company._id))
      .first();
    return {
      ...(site && isMiniSitePublished(site) && site.appearance
        ? { appearance: site.appearance }
        : {}),
      companyName:
        site?.brandName || company.companyDisplayName || company.name,
      companyLogoUrl:
        site && isMiniSitePublished(site)
          ? site.media?.branding?.logo
            ? await publicBrandingUrl(ctx, site, "logo")
            : (site.logoUrl ?? null)
          : null,
      refreshAt: Math.min(
        Date.now() + 30000,
        (await companySubscriptionEligibility(ctx, company)).nextEvaluationAt ??
          Infinity,
      ),
    };
  },
});
export const submitPublic = mutation({
  args: {
    publicId: v.string(),
    browserKey: v.string(),
    submissionKey: v.string(),
    website: v.optional(v.string()),
    ...feedbackInput,
  },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, args) => {
    if (
      !PUBLIC_ID.test(args.publicId) ||
      !NONCE.test(args.browserKey) ||
      !NONCE.test(args.submissionKey) ||
      args.website
    )
      throw new Error("Invalid review submission");
    const content = feedbackContent(args);
    if (!content.contactName) throw new Error("Reviewer name required");
    const link = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_publicId", (q) => q.eq("publicId", args.publicId))
      .unique();
    if (
      !link?.enabled ||
      !(await reviewCompanyEligible(ctx, await ctx.db.get(link.companyId)))
    )
      throw new Error("Review collection unavailable");
    const fingerprint = await hashTokenForLookup(
      JSON.stringify([
        args.rating,
        content.comment ?? "",
        content.contactName ?? "",
        content.contactEmail ?? "",
        args.publicationConsent === true,
        args.publicationConsent === true
          ? (args.publicDisplayName?.trim() ?? "")
          : "",
      ]),
    );
    const key = await hashTokenForLookup(args.submissionKey);
    const previous = await ctx.db
      .query("clientFeedback")
      .withIndex("by_company_submission", (q) =>
        q.eq("companyId", link.companyId).eq("submissionKey", key),
      )
      .unique();
    if (previous) {
      if (previous.submissionFingerprint !== fingerprint)
        throw new ConvexError({
          code: "REVIEW_RETRY_MISMATCH",
          message: "Submission retry does not match original feedback",
        });
      return { ok: true };
    }
    const rateKey =
      "reviews:" + link._id + ":" + (await hashTokenForLookup(args.browserKey));
    await checkRateLimit(ctx, {
      key: rateKey,
      limit: 3,
      windowMs: 600000,
    });
    const counter = await ctx.db
      .query("rateLimits")
      .withIndex("by_key", (q) => q.eq("key", rateKey))
      .first();
    if (counter?.count === 1)
      await ctx.scheduler.runAfter(600000, internal.reviews.cleanupReviewRate, {
        key: rateKey,
        windowStart: counter.windowStartMs,
      });

    const duplicate = await ctx.db
      .query("clientFeedback")
      .withIndex("by_company_fingerprint_createdAt", (q) =>
        q
          .eq("companyId", link.companyId)
          .eq("submissionFingerprint", fingerprint)
          .gte("createdAt", Date.now() - 86400000),
      )
      .first();
    if (duplicate) throw new Error("This feedback has already been received");
    await ctx.db.insert("clientFeedback", {
      ...content,
      companyId: link.companyId,
      source: "company_link",
      verification: "unverified",
      submissionKey: key,
      submissionFingerprint: fingerprint,
    });
    return { ok: true };
  },
});
// Review-specific security housekeeping, not review-request automation. A stale
// callback must never delete a counter that a subsequent window has reused.
export const cleanupReviewRate = internalMutation({
  args: { key: v.string(), windowStart: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!args.key.startsWith("reviews:")) return null;
    const row = await ctx.db
      .query("rateLimits")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();
    if (
      row &&
      row.windowStartMs === args.windowStart &&
      row.windowStartMs + 600000 <= Date.now()
    )
      await ctx.db.delete(row._id);
    return null;
  },
});
export const submitService = mutation({
  args: {
    clientUserId: v.id("clientUsers"),
    sessionToken: v.string(),
    jobId: v.id("jobs"),
    ...feedbackInput,
  },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, args) => {
    const client = await requireVerifiedClientSession(
      ctx,
      args.sessionToken,
      args.clientUserId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job || !(await serviceReviewEligible(ctx, job, client)))
      throw new Error("Service review unavailable");
    const prior = await ctx.db
      .query("clientFeedback")
      .withIndex("by_job_reviewer", (q) =>
        q.eq("jobId", job._id).eq("authenticatedClientUserId", client._id),
      )
      .unique();
    const content = feedbackContent(args);
    if (prior) {
      // Only customer-controlled review fields define a retry. Profile/contact,
      // moderation and timestamp changes must not rewrite an existing review.
      const identical =
        prior.rating === content.rating &&
        (prior.comment ?? "") === (content.comment ?? "") &&
        (prior.publicationConsent === true) === content.publicationConsent &&
        (!content.publicationConsent ||
          prior.publicDisplayName === content.publicDisplayName);
      if (!identical)
        throw new ConvexError({
          code: "REVIEW_ALREADY_SUBMITTED",
          message:
            "This service already has a review. These changes were not saved.",
        });
      return { ok: true };
    }
    const feedbackId = await ctx.db.insert("clientFeedback", {
      ...content,
      companyId: job.companyId,
      source: "client_service",
      verification: "approved_service",
      jobId: job._id,
      clientRelationshipId: job.clientRelationshipId,
      authenticatedClientUserId: client._id,
      contactName: client.displayName,
      contactEmail: client.email,
    });
    await linkCompletedReview(ctx, job, client._id, feedbackId);
    return { ok: true };
  },
});

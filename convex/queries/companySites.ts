import { feedbackCompany } from "../lib/feedbackModel";
import { isPublicTestimonial } from "../lib/feedbackConsent";
import { restrictedOperations } from "../lib/subscriptionOperations";
import { companySubscriptionEligibility } from "../lib/subscriptionGating";
import { reliabilityEnforced } from "../lib/subscriptionEligibility";
import { applicationsAvailable, resolveApplication } from "../lib/applicationAvailability";
import { miniSiteTemplateValidator } from "../lib/miniSiteTemplateValidator";
import { query, type QueryCtx } from "../_generated/server";
import { miniSiteAppearanceValidator } from "../lib/miniSiteAppearance";
import { v } from "convex/values";
import { requireOwnerSession } from "../lib/sessionAuth";
import { isMiniSitePublished, normalizedAdditionalAreas, validMiniSiteSlug } from "../lib/miniSiteSeo";
import type { Doc, Id } from "../_generated/dataModel";
import { miniSiteSectionEnabled, publicMiniSiteSections, publicMiniSiteSectionsValidator } from "../lib/miniSiteSections";
import { listPublicCompanyAddOns, publicCompanyAddOnValidator } from "../lib/publicCompanyAddOns";
import { publicMiniSitePresentation, publicMiniSitePresentationValidator } from "../lib/miniSitePresentation";
import { publicMicrositeMedia } from "../lib/micrositeMediaModel";
import { publicBrandingUrl, publicMediaForSite } from "../lib/micrositeMedia";
import { publicResources } from "../lib/micrositeResourcesModel";
import { projectedResources } from "../lib/micrositeResources";

const DEFAULT_PUBLIC_REVIEW_LIMIT = 6;
const MAX_PUBLIC_REVIEW_LIMIT = 24;
const publicReviewValidator = v.object({
  id: v.id("clientFeedback"),
  rating: v.number(),
  comment: v.union(v.string(), v.null()),
  displayName: v.union(v.string(), v.null()),
  createdAt: v.number(),
});

// Match the old by_status_createdAt descending index order, including ties.
function newestFeedbackFirst(a: Doc<"clientFeedback">, b: Doc<"clientFeedback">) {
  return b.createdAt - a.createdAt || b._creationTime - a._creationTime ||
    (a._id === b._id ? 0 : a._id < b._id ? 1 : -1);
}

/**
 * Public query – load a mini-site by its slug.
 * Also returns the company's publicRequestToken so the public page can
 * link to /r/:token.  companyId is NOT exposed.
 */
export const getBySlug = query({
  args: { slug: v.string(), refreshKey: v.optional(v.number()) },
  returns: v.union(v.null(), v.object({
    slug: v.string(),
    templateId: miniSiteTemplateValidator,
    appearance: v.optional(miniSiteAppearanceValidator),
    brandName: v.string(),
    bio: v.string(),
    serviceArea: v.string(),
    additionalServiceAreas: v.array(v.string()),
    logoUrl: v.union(v.string(), v.null()),
    heroImageUrl: v.union(v.string(), v.null()),
    managedLogo: v.optional(v.boolean()),
    publicRequestToken: v.union(v.string(), v.null()),
    services: v.array(v.string()),
    publicEmail: v.union(v.string(), v.null()),
    publicPhone: v.union(v.string(), v.null()),
    metaDescription: v.union(v.string(), v.null()),
    searchIndexEligible: v.boolean(),
    refreshAt: v.number(),
    sections: publicMiniSiteSectionsValidator,
    presentation: v.optional(publicMiniSitePresentationValidator),
    media: v.optional(publicMicrositeMedia),
    resources: v.optional(publicResources),
  })),
  handler: async (ctx, args) => {
    const site = await ctx.db
      .query("companySites")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();

    if (!site || !validMiniSiteSlug(args.slug) || !isMiniSitePublished(site)) return null;

    const company = await ctx.db.get(site.companyId);
    if (!company || await restrictedOperations(ctx, company._id)) return null;
    const presentation = publicMiniSitePresentation(site.presentation, site.services ?? [], site.sections);
    const branding = site.media?.branding;
    const [media, logoUrl, heroImageUrl] = await Promise.all([
      site.media ? publicMediaForSite(ctx, site) : undefined,
      branding?.logo ? publicBrandingUrl(ctx, site, "logo") : site.logoUrl ?? null,
      branding?.hero ? publicBrandingUrl(ctx, site, "hero") : site.heroImageUrl ?? null,
    ]);
    const resources = site.resources ? await projectedResources(ctx, site) : [];

    // Explicit public mini-site fields only. Company profile contact details
    // may be operational or personal and must never leak through this query.
    return {
      refreshAt: Math.min(Date.now() + 30_000, reliabilityEnforced() ? (await companySubscriptionEligibility(ctx, company)).nextEvaluationAt ?? Infinity : Infinity),
      slug: site.slug,
      templateId: site.templateId,
      ...(site.appearance ? { appearance: site.appearance } : {}),
      brandName: site.brandName,
      bio: site.bio,
      serviceArea: site.serviceArea,
      additionalServiceAreas: miniSiteSectionEnabled(site.sections, "serviceArea")
        ? normalizedAdditionalAreas(site.additionalServiceAreas ?? [], site.serviceArea)
        : [],
      logoUrl,
      heroImageUrl,
      ...(branding?.logo && logoUrl ? { managedLogo: true } : {}),
      publicRequestToken: company.publicRequestToken ?? null,
      services: miniSiteSectionEnabled(site.sections, "services") ? site.services ?? [] : [],
      publicEmail: site.publicEmail ?? null,
      publicPhone: site.publicPhone ?? null,
      metaDescription: site.metaDescription ?? null,
      searchIndexEligible: !company.qaFixtureKey,
      sections: publicMiniSiteSections(site.sections).filter(({ id }) =>
        (id !== "businessHours" || presentation.hours?.length) &&
        (id !== "socialProfiles" || presentation.socials?.length) &&
        (id !== "gallery" || media?.gallery.length) &&
        (id !== "team" || media?.team.length) && (id !== "resources" || resources.length)),
      ...(Object.keys(presentation).length ? { presentation } : {}),
      ...(media?.gallery.length || media?.team.length ? { media } : {}),
      ...(resources.length ? { resources } : {}),
    };
  },
});

/** Public sitemap feed with a deliberately small projection. */
export const listPublishedSlugs = query({
  args: { cursor: v.optional(v.string()), refreshKey: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("companySites").paginate({ cursor: args.cursor ?? null, numItems: 200 });
    const slugs: string[] = [];
    for (const site of page.page) {
      if (!validMiniSiteSlug(site.slug) || !isMiniSitePublished(site)) continue;
      const company = await ctx.db.get(site.companyId);
      if (!company || company.qaFixtureKey || await restrictedOperations(ctx, company._id)) continue;
      slugs.push(site.slug);
    }
    return { slugs: slugs.sort(), continueCursor: page.continueCursor, isDone: page.isDone };
  },
});

/**
 * Auth-gated query – get the current company's site config for the
 * owner setup page.  Returns null if no site has been created yet.
 */
export const getMySite = query({
  args: {
    companyId: v.id("companies"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    if (user.companyId !== args.companyId) {
      throw new Error("Access denied");
    }

    const site = await ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .first();

    if (!site) return null;

    const company = await ctx.db.get(args.companyId);
    return {
      ...site,
      publicRequestToken: company?.publicRequestToken ?? null,
    };
  },
});

/**
 * Public query – check whether a slug is already taken.
 * Used for real-time validation in the setup form.
 */
export const isSlugAvailable = query({
  args: { slug: v.string(), refreshKey: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("companySites")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    return !existing;
  },
});

/**
 * Public query – return reviewed client feedback for a company microsite.
 * Only shows status="reviewed" feedback. Strips contact emails/phones.
 * Returns first name or initial only.
 */
export const getReviewedFeedbackBySlug = query({
  args: { slug: v.string(), limit: v.optional(v.number()), refreshKey: v.optional(v.number()) },
  returns: v.array(publicReviewValidator),
  handler: async (ctx, args) => {
    const requestedLimit = args.limit ?? DEFAULT_PUBLIC_REVIEW_LIMIT;
    if (!Number.isFinite(requestedLimit)) throw new Error("Review limit must be a finite number");
    const cap = Math.max(0, Math.min(MAX_PUBLIC_REVIEW_LIMIT, Math.floor(requestedLimit)));
    if (cap === 0 || !validMiniSiteSlug(args.slug)) return [];

    const site = await ctx.db
      .query("companySites")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (!site || !isMiniSitePublished(site) || await restrictedOperations(ctx, site.companyId) || !miniSiteSectionEnabled(site.sections, "reviews")) return [];
    if (!await ctx.db.get(site.companyId)) return [];

    return await listFeaturedReviews(ctx, site.companyId, cap);
  },
});

async function listFeaturedReviews(ctx: QueryCtx, companyId: Id<"companies">, cap: number) {
  // Company ownership lives on the request. Check every company request to
  // preserve exact top-N selection; never cap requests before finding reviews.
  // Retain at most N winners and read at most N eligible reviews per request.
  let candidates: Array<{ feedback: Doc<"clientFeedback"> }> = [];
  const direct = ctx.db.query("clientFeedback").withIndex("by_company_publication_createdAt", q => q.eq("companyId",companyId).eq("status","reviewed").eq("featuredOnSite",true).eq("publicationConsent",true)).order("desc");
  for await (const feedback of direct) { if(isPublicTestimonial(feedback) && await feedbackCompany(ctx,feedback)===companyId) candidates.push({feedback}); if(candidates.length===cap)break; }
  const requests = ctx.db
    .query("clientRequests")
    .withIndex("by_companyId", (q) => q.eq("companyId", companyId));
  for await (const request of requests) {
    const oldestWinner = candidates.length === cap ? candidates[cap - 1].feedback.createdAt : undefined;
    const feedback = await ctx.db
      .query("clientFeedback")
      .withIndex("by_request_status_featured_consent_createdAt", (q) => {
        const range = q.eq("clientRequestId", request._id).eq("status", "reviewed").eq("featuredOnSite", true).eq("publicationConsent", true);
        // Keep timestamp ties for the global creation-time/ID tie breakers.
        return oldestWinner === undefined ? range : range.gte("createdAt", oldestWinner);
      })
      .order("desc");
    const eligible: Doc<"clientFeedback">[] = [];
    for await (const entry of feedback) {
      if (entry.companyId === undefined && isPublicTestimonial(entry)) eligible.push(entry);
      if (eligible.length === cap) break;
    }
    candidates.push(...eligible.map((entry) => ({ feedback: entry })));
    candidates.sort((a, b) => newestFeedbackFirst(a.feedback, b.feedback));
    candidates = candidates.slice(0, cap);
  }

  return candidates.map(({ feedback: f }) => {
    const displayName = f.publicDisplayName ?? null;

    return {
      id: f._id,
      rating: f.rating,
      comment: f.comment ?? null,
      displayName,
      createdAt: f.createdAt,
    };
  });
}

export const getPreviewContent = query({
  args: {
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    includeAddOns: v.boolean(),
    includeReviews: v.boolean(),
  },
  returns: v.object({
    addOns: v.array(publicCompanyAddOnValidator),
    reviews: v.array(publicReviewValidator),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const [addOns, reviews] = await Promise.all([
      args.includeAddOns ? listPublicCompanyAddOns(ctx, owner.companyId) : [],
      args.includeReviews ? listFeaturedReviews(ctx, owner.companyId, DEFAULT_PUBLIC_REVIEW_LIMIT) : [],
    ]);
    return { addOns, reviews };
  },
});

/** Operational projection: never returns unpublished marketing content or media. */
export const getApplicationBySlug = query({
  args: { slug: v.string(), refreshKey: v.optional(v.number()) },
  returns: v.union(v.null(), v.object({ brandName: v.string(), websitePublished: v.boolean(), appearance: v.optional(miniSiteAppearanceValidator) })),
  handler: async (ctx, { slug }) => {
    const resolved = await resolveApplication(ctx, slug);
    if (!resolved) return null;
    const { site, company } = resolved;
    const published = isMiniSitePublished(site);
    return { brandName: published && site.brandName.trim() ? site.brandName : company.name,
      websitePublished: published,
      ...(published && site.appearance ? { appearance: site.appearance } : {}) };
  },
});
export const getIntakeLinks = query({
  args: { sessionToken: v.string() },
  returns: v.object({ token: v.union(v.string(), v.null()), slug: v.union(v.string(), v.null()), applicationsEnabled: v.boolean(), websitePublished: v.boolean(), companyName: v.string() }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    const company = await ctx.db.get(owner.companyId);
    if (!company) throw new Error("Company not found");
    const site = await ctx.db.query("companySites").withIndex("by_companyId", q => q.eq("companyId", company._id)).first();
    return { token: company.publicRequestToken ?? null, slug: site?.slug ?? null,
      applicationsEnabled: site ? applicationsAvailable(site) : false,
      websitePublished: site ? isMiniSitePublished(site) : false, companyName: company.name };
  },
});

import {selectionInput,listPresentationTestimonials} from "../lib/testimonialSelection";
import { companyService, configuredServicesEnabled, legacyServices } from "../lib/companyServices";
import { canManageBusinessConfiguration } from "../lib/auth";
import { requireOwnerManagerSession } from "../lib/sessionAuth";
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
    requestServiceIds: v.optional(v.array(v.union(v.string(), v.null()))),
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
      ...(configuredServicesEnabled(company._id) && miniSiteSectionEnabled(site.sections, "services") ? {
        requestServiceIds: site.serviceDefinitions?.filter(item => !item.archived).map(item => item.requestEnabled ? item.id : null) ?? [],
      } : {}),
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

    return await listPresentationTestimonials(ctx, site.companyId,site.testimonialSelection,args.limit===undefined&&site.testimonialSelection!==undefined?MAX_PUBLIC_REVIEW_LIMIT:cap);
  },
});


export const getPreviewContent = query({
  args: {
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    includeAddOns: v.boolean(),
    includeReviews: v.boolean(),
    testimonialSelection: selectionInput,
  },
  returns: v.object({
    addOns: v.array(publicCompanyAddOnValidator),
    reviews: v.array(publicReviewValidator),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const site=await ctx.db.query("companySites").withIndex("by_companyId",q=>q.eq("companyId",owner.companyId)).first();
    const selected=args.testimonialSelection===undefined?site?.testimonialSelection:args.testimonialSelection??undefined;
    const [addOns, reviews] = await Promise.all([
      args.includeAddOns ? listPublicCompanyAddOns(ctx, owner.companyId) : [],
      args.includeReviews ? listPresentationTestimonials(ctx, owner.companyId,selected,selected===undefined?DEFAULT_PUBLIC_REVIEW_LIMIT:MAX_PUBLIC_REVIEW_LIMIT) : [],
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

export const getMyServices = query({
  args: { sessionToken: v.string() },
  returns: v.object({ revision: v.number(), services: v.array(companyService) }),
  handler: async (ctx, args) => {
    const actor = await requireOwnerManagerSession(ctx, args.sessionToken);
    if (!canManageBusinessConfiguration(actor)) throw Error("Business configuration permission required");
    const site = await ctx.db.query("companySites").withIndex("by_companyId", q => q.eq("companyId", actor.companyId)).unique();
    return { revision: site?.serviceRevision ?? 0, services: site?.serviceDefinitions ?? legacyServices(site) };
  },
});

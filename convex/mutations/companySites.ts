import {selectionInput,validateTestimonialSelection} from "../lib/testimonialSelection";
import { companyServiceInput, legacyServices, reconcileServices, serviceProjection } from "../lib/companyServices";
import { canManageBusinessConfiguration } from "../lib/auth";
import { requireOwnerManagerSession } from "../lib/sessionAuth";
import { requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { applicationsAvailable } from "../lib/applicationAvailability";
import { generateUniqueSlug } from "../lib/provisionSiteSlug";
import { miniSiteTemplateValidator } from "../lib/miniSiteTemplateValidator";
import { mutation } from "../_generated/server";
import { miniSiteAppearanceValidator, validateMiniSiteAppearance } from "../lib/miniSiteAppearance";
import { v } from "convex/values";
import { requireOwnerSession } from "../lib/sessionAuth";
import { validateSlug } from "../lib/slugs";
import { isMiniSitePublished, normalizedAdditionalAreas } from "../lib/miniSiteSeo";
import { miniSiteSectionsValidator, validateMiniSiteSections } from "../lib/miniSiteSections";
import { miniSitePresentationValidator, SITE_CONTENT_LIMITS, validateMiniSitePresentation } from "../lib/miniSitePresentation";
import { micrositeMediaConfig } from "../lib/micrositeMediaModel";
import { commitMicrositeMedia } from "../lib/micrositeMedia";
import { micrositeResources } from "../lib/micrositeResourcesModel";
import { validateResourceEntries } from "../lib/micrositeResources";

/** Generate a cryptographically random hex token (Web Crypto API). */
function generateRandomToken(length = 40): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, length);
}

/**
 * Create or update the company's mini-site.
 * One site per company (upsert by companyId).
 */
export const upsertSite = mutation({
  args: {
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    companyId: v.id("companies"),
    slug: v.string(),
    templateId: miniSiteTemplateValidator,
    appearance: v.optional(v.union(v.null(), miniSiteAppearanceValidator)),
    brandName: v.string(),
    bio: v.string(),
    serviceArea: v.string(),
    additionalServiceAreas: v.optional(v.array(v.string())),
    isPublished: v.optional(v.boolean()),
    logoUrl: v.optional(v.string()),
    heroImageUrl: v.optional(v.string()),
    services: v.optional(v.array(v.string())),
    serviceIds: v.optional(v.array(v.union(v.string(), v.null()))),
    expectedServiceRevision: v.optional(v.number()),
    publicEmail: v.optional(v.string()),
    publicPhone: v.optional(v.string()),
    metaDescription: v.optional(v.string()),
    sections: v.optional(miniSiteSectionsValidator),
    presentation: v.optional(miniSitePresentationValidator),
    testimonialSelection: selectionInput,
    media: v.optional(micrositeMediaConfig),
    resources: v.optional(micrositeResources),
  },
  returns: v.id("companySites"),
  handler: async (ctx, args) => {
    const user = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    if (user.companyId !== args.companyId) {
      throw new Error("Access denied");
    }

    const slug = args.slug.trim().toLowerCase();
    validateSlug(slug);
    if (args.isPublished && (!args.brandName.trim() || !args.bio.trim() || !args.serviceArea.trim())) {
      throw new Error("Add a business name, description, and primary service area before publishing.");
    }

    // Check slug uniqueness (exclude own site)
    const slugHolder = await ctx.db
      .query("companySites")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();

    const existing = await ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .first();

    if (existing && applicationsAvailable(existing) && slug !== existing.slug) {
      throw new Error("Disable worker applications before changing this slug. Existing links may stop working.");
    }
    if (slugHolder && slugHolder._id !== existing?._id) {
      throw new Error("This slug is already taken.");
    }
    if(args.testimonialSelection)await validateTestimonialSelection(ctx,args.companyId,args.testimonialSelection,existing?.testimonialSelection);
    const appearanceUpdate = args.appearance === undefined ? {} : {
      appearance: args.appearance === null ? undefined : validateMiniSiteAppearance(args.appearance),
    };
    const media = args.media && {
      ...args.media,
      branding: args.media.branding ?? existing?.media?.branding,
    };
    if (media) await commitMicrositeMedia(ctx, args.companyId, user._id, existing?.media, media);
    const branding = (media ?? existing?.media)?.branding;
    if (args.resources) await validateResourceEntries(ctx, args.companyId, args.resources, existing?.resources);

    // Validate & sanitize services list
    const services = (args.services ?? [])
      .map((s) => s.trim().slice(0, SITE_CONTENT_LIMITS.serviceName))
      .filter((s) => s.length > 0)
      .slice(0, SITE_CONTENT_LIMITS.services);

    let definitions = existing?.serviceDefinitions;
    if (args.serviceIds !== undefined) {
      if (args.serviceIds.length !== services.length || (args.expectedServiceRevision ?? 0) !== (existing?.serviceRevision ?? 0)) throw Error("Services changed. Reload before saving");
      definitions = reconcileServices(definitions, services.map((name, index) => {
        const id = args.serviceIds![index] ?? undefined;
        const previous = definitions?.find(item => item.id === id);
        const detail = args.presentation?.serviceDetails?.find(item => item.index === index && item.name === name);
        return { id, name, description: detail?.description, included: detail?.included, excluded: detail?.excluded,
          category: previous?.category ?? "custom", icon: previous?.icon ?? "sparkles", requestEnabled: previous?.requestEnabled ?? false, archived: false };
      }));
    } else if (definitions) {
      // Old clients may save other site fields, but cannot rename/reorder canonical identities.
      const projected = serviceProjection(definitions);
      if (JSON.stringify(services) !== JSON.stringify(projected.services)) throw Error("Services changed. Reload before saving");
      definitions = reconcileServices(definitions, definitions.map(item => {
        const index = definitions!.filter(value => !value.archived).findIndex(value => value.id === item.id);
        const detail = args.presentation?.serviceDetails?.find(value => value.index === index && value.name === item.name);
        return item.archived || !args.presentation ? item : { ...item, description: detail?.description, included: detail?.included, excluded: detail?.excluded };
      }));
    }

    const canonicalProjection = definitions && serviceProjection(definitions);
    const nextPresentation = canonicalProjection ? {
      ...(args.presentation ? validateMiniSitePresentation(args.presentation, services) : existing?.presentation),
      serviceDetails: canonicalProjection.serviceDetails,
    } : args.presentation ? validateMiniSitePresentation(args.presentation, services) : existing?.presentation ? {
      ...existing.presentation,
      serviceDetails: existing.presentation.serviceDetails?.filter(({ index, name }) => services[index] === name),
    } : undefined;
    const servicesChanged = JSON.stringify(definitions ?? services) !== JSON.stringify(existing?.serviceDefinitions ?? existing?.services ?? []) ||
      JSON.stringify(nextPresentation?.serviceDetails) !== JSON.stringify(existing?.presentation?.serviceDetails);
    const data = {
      companyId: args.companyId,
      serviceRevision: (existing?.serviceRevision ?? 0) + (servicesChanged ? 1 : 0),
      ...(definitions ? { serviceDefinitions: definitions } : {}),
      ...(args.testimonialSelection!==undefined?{testimonialSelection:args.testimonialSelection??undefined}:{}),
      applicationsEnabled: existing ? applicationsAvailable(existing) : false,
      slug,
      templateId: args.templateId,
      ...appearanceUpdate,
      brandName: args.brandName.trim(),
      bio: args.bio.trim(),
      serviceArea: args.serviceArea.trim(),
      additionalServiceAreas: normalizedAdditionalAreas(args.additionalServiceAreas ?? existing?.additionalServiceAreas ?? [], args.serviceArea),
      isPublished: args.isPublished ?? (existing ? isMiniSitePublished(existing) : false),
      logoUrl: branding?.logo ? undefined : args.logoUrl,
      heroImageUrl: branding?.hero ? undefined : args.heroImageUrl,
      services: canonicalProjection?.services ?? (services.length > 0 ? services : undefined),
      publicEmail: args.publicEmail?.trim() || undefined,
      publicPhone: args.publicPhone?.trim() || undefined,
      metaDescription: args.metaDescription?.trim().slice(0, 160) || undefined,
      ...(args.sections ? { sections: validateMiniSiteSections(
        args.sections,
        existing ? existing.sections : [],
      ) } : {}),
      ...(nextPresentation ? { presentation: nextPresentation } : {}),
      ...(media ? { media } : {}),
      ...(args.resources ? { resources: args.resources } : {}),
    };

    if (existing) {
      await ctx.db.patch(existing._id, data);
      return existing._id;
    }

    return await ctx.db.insert("companySites", { sections: [], ...data });
  },
});

/** Shared company service editing; does not publish or require a marketing site. */
export const saveServices = mutation({
  args: { sessionToken: v.string(), expectedRevision: v.number(), services: v.array(companyServiceInput) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requireOwnerManagerSession(ctx, args.sessionToken);
    if (!canManageBusinessConfiguration(actor)) throw Error("Business configuration permission required");
    await requireSubscriptionOperation(ctx, actor.companyId, "operational_configuration");
    const company = await ctx.db.get(actor.companyId);
    if (!company) throw Error("Company not found");
    const site = await ctx.db.query("companySites").withIndex("by_companyId", q => q.eq("companyId", actor.companyId)).unique();
    if (args.expectedRevision !== (site?.serviceRevision ?? 0)) throw Error("Services changed. Reload before saving");
    // Tenant-local legacy placeholders are accepted only during the first initialization.
    const legacy = legacyServices(site);
    const inputs = args.services.map(input => {
      if (!site?.serviceDefinitions && input.id?.startsWith("legacy_")) {
        const old = legacy.find(item => item.id === input.id);
        if (!old) throw Error("Services changed. Reload before saving");
        return { ...input, id: undefined };
      }
      return input;
    });
    const definitions = reconcileServices(site?.serviceDefinitions, inputs);
    const projection = serviceProjection(definitions);
    const data = { serviceDefinitions: definitions, serviceRevision: (site?.serviceRevision ?? 0) + 1,
      isPublished: site ? isMiniSitePublished(site) : false,
      services: projection.services, presentation: { ...site?.presentation, serviceDetails: projection.serviceDetails } };
    if (site) await ctx.db.patch(site._id, data);
    else await ctx.db.insert("companySites", { ...data, companyId: actor.companyId,
      slug: await generateUniqueSlug(ctx, company.name), templateId: "A", brandName: company.name,
      bio: "", serviceArea: "", applicationsEnabled: false, sections: [] });
    return null;
  },
});

/**
 * Ensure the company has a publicRequestToken.
 * If one exists, returns it. Otherwise generates and persists a new one.
 * Owner-only; scoped to the owner's company.
 */
export const ensurePublicRequestToken = mutation({
  returns: v.object({ token: v.string(), generated: v.boolean() }),
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    companyId: v.id("companies"),
  },
  handler: async (ctx, args) => {
    const user = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    await requireSubscriptionOperation(ctx, user.companyId, "operational_configuration");
    if (user.companyId !== args.companyId) {
      throw new Error("Access denied");
    }

    const company = await ctx.db.get(args.companyId);
    if (!company) throw new Error("Company not found");

    if (company.publicRequestToken) {
      return { token: company.publicRequestToken, generated: false };
    }

    const token = generateRandomToken();
    await ctx.db.patch(args.companyId, { publicRequestToken: token });
    return { token, generated: true };
  },
});

/** Repairs only the slug reservation; never publishes marketing content. */
export const setApplicationsEnabled = mutation({
  args: { sessionToken: v.string(), enabled: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    if (args.enabled) await requireSubscriptionOperation(ctx, owner.companyId, "operational_configuration");
    const company = await ctx.db.get(owner.companyId);
    if (!company) throw new Error("Company not found");
    const site = await ctx.db.query("companySites").withIndex("by_companyId", q => q.eq("companyId", company._id)).first();
    if (site) await ctx.db.patch(site._id, { applicationsEnabled: args.enabled });
    else await ctx.db.insert("companySites", { companyId: company._id,
      slug: await generateUniqueSlug(ctx, company.name), templateId: "A", brandName: company.name,
      bio: "", serviceArea: "", isPublished: false, sections: [], applicationsEnabled: args.enabled });
    return null;
  },
});

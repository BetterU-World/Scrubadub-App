import {
  selectionInput,
  testimonialSelection,
  validateTestimonialSelection,
  listPresentationTestimonials,
} from "./lib/testimonialSelection";
import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireOwnerSession } from "./lib/sessionAuth";
import { reviewCompanyEligible } from "./lib/serviceReviewEligibility";
import { companySubscriptionEligibility } from "./lib/subscriptionGating";
import { ensureCompanyReviewLocator } from "./lib/companyReviewLocator";
import {
  displayTheme,
  displayLayout,
  validateDisplaySize,
} from "./lib/testimonialDisplayModel";
import { TestimonialReadBudgetExceeded } from "./lib/publicTestimonials";
import { isMiniSitePublished } from "./lib/miniSiteSeo";
import { publicBrandingUrl } from "./lib/micrositeMedia";
const configuration = v.object({
  publicId: v.union(v.string(), v.null()),
  enabled: v.boolean(),
  selection: v.optional(testimonialSelection),
  eligible: v.boolean(),
  theme: displayTheme,
  layout: displayLayout,
  limit: v.number(),
  height: v.number(),
});
export const getConfiguration = query({
  args: { sessionToken: v.string() },
  returns: configuration,
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    const row = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
      .unique();
    return {
      publicId: row?.publicId ?? null,
      enabled: row?.displayEnabled === true,
      ...(row?.displaySelection !== undefined
        ? { selection: row.displaySelection }
        : {}),
      eligible: await reviewCompanyEligible(
        ctx,
        await ctx.db.get(owner.companyId),
      ),
      theme: row?.displayTheme ?? ("light" as const),
      layout: row?.displayLayout ?? ("cards" as const),
      limit: row?.displayLimit ?? 6,
      height: row?.displayHeight ?? 640,
    };
  },
});
export const configure = mutation({
  args: {
    sessionToken: v.string(),
    enabled: v.boolean(),
    theme: displayTheme,
    layout: displayLayout,
    limit: v.number(),
    height: v.number(),
    selection: selectionInput,
  },
  returns: v.object({ publicId: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    validateDisplaySize(args.limit, args.height);
    const eligible = await reviewCompanyEligible(
      ctx,
      await ctx.db.get(owner.companyId),
    );
    if (args.enabled && !eligible)
      throw Error("Testimonial display unavailable");
    let row = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId))
      .unique();
    if (args.selection)
      await validateTestimonialSelection(
        ctx,
        owner.companyId,
        args.selection,
        row?.displaySelection,
      );
    if (!row && !args.enabled) return { publicId: null };
    row ??= await ensureCompanyReviewLocator(ctx, owner.companyId);
    await ctx.db.patch(row._id, {
      displayEnabled: args.enabled,
      ...(args.selection !== undefined
        ? { displaySelection: args.selection ?? undefined }
        : {}),
      displayTheme: args.theme,
      displayLayout: args.layout,
      displayLimit: args.limit,
      displayHeight: args.height,
    });
    return { publicId: row.publicId };
  },
});
export const getPublic = query({
  args: {
    publicId: v.string(),
    limit: v.optional(v.number()),
    refreshKey: v.optional(v.number()),
  },
  returns: v.union(
    v.null(),
    v.object({
      companyName: v.string(),
      companyLogoUrl: v.union(v.string(), v.null()),
      theme: displayTheme,
      layout: displayLayout,
      refreshAt: v.number(),
      testimonials: v.array(
        v.object({
          rating: v.number(),
          comment: v.union(v.string(), v.null()),
          displayName: v.string(),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    if (!/^[a-f0-9]{40}$/.test(args.publicId)) return null;
    if (
      args.limit !== undefined &&
      (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 12)
    )
      return null;
    const registry = await ctx.db
      .query("companyReviewLinks")
      .withIndex("by_publicId", (q) => q.eq("publicId", args.publicId))
      .unique();
    if (!registry?.displayEnabled) return null;
    const company = await ctx.db.get(registry.companyId);
    if (!company || !(await reviewCompanyEligible(ctx, company))) return null;
    let reviews;
    try {
      reviews = await listPresentationTestimonials(
        ctx,
        company._id,
        registry.displaySelection,
        args.limit ?? registry.displayLimit ?? 6,
        true,
      );
    } catch (e) {
      if (e instanceof TestimonialReadBudgetExceeded) return null;
      throw e;
    }
    const site = await ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q) => q.eq("companyId", company._id))
      .first();
    const published = !!site && isMiniSitePublished(site);
    let logo = published
      ? site.media?.branding?.logo
        ? await publicBrandingUrl(ctx, site, "logo")
        : (site.logoUrl ?? null)
      : null;
    try {
      if (logo) {
        const url = new URL(logo);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          logo.length > 2048
        )
          logo = null;
      }
    } catch {
      logo = null;
    }
    const eligibility = await companySubscriptionEligibility(ctx, company);
    return {
      companyName: (
        (published ? site?.brandName : undefined) ||
        company.companyDisplayName ||
        company.name
      ).slice(0, 200),
      companyLogoUrl: logo,
      theme: registry.displayTheme ?? ("light" as const),
      layout: registry.displayLayout ?? ("cards" as const),
      refreshAt: Math.min(
        Date.now() + 30000,
        eligibility.nextEvaluationAt ?? Infinity,
      ),
      testimonials: reviews.map((r) => ({
        rating: r.rating,
        comment: r.comment?.slice(0, 1000) ?? null,
        displayName: r.displayName!,
      })),
    };
  },
});

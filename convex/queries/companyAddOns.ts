import { restrictedOperations } from "../lib/subscriptionOperations";
import { companyAddOnSelectionVersion } from "../lib/companyAddOnSelection";
import { query } from "../_generated/server";
import { v } from "convex/values";
import { canManageBusinessConfiguration } from "../lib/auth";
import { COMPANY_ADD_ON_PRESETS } from "../lib/companyAddOnPresets";
import { requireOwnerManagerSession, requireOwnerOrManagerCapability } from "../lib/sessionAuth";
import { listPublicCompanyAddOns, publicCompanyAddOnValidator } from "../lib/publicCompanyAddOns";
import { isMiniSitePublished } from "../lib/miniSiteSeo";
import { miniSiteSectionEnabled } from "../lib/miniSiteSections";

async function requireCatalogManager(ctx: any, sessionToken: string, claimedUserId?: any) {
  const user = await requireOwnerManagerSession(ctx, sessionToken, claimedUserId);
  if (!canManageBusinessConfiguration(user)) throw new Error("Business configuration permission required");
  return user;
}

function stableOrder(a: any, b: any) {
  return a.displayOrder - b.displayOrder || a.createdAt - b.createdAt || String(a._id).localeCompare(String(b._id));
}

export const list = query({
  args: { userId: v.optional(v.id("users")), sessionToken: v.string(), includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await requireCatalogManager(ctx, args.sessionToken, args.userId);
    const records = await ctx.db.query("companyAddOns").withIndex("by_companyId", (q: any) => q.eq("companyId", user.companyId)).collect();
    return records.filter((record: any) => args.includeArchived || record.archivedAt === undefined).sort(stableOrder);
  },
});

export const listPresets = query({
  args: { userId: v.optional(v.id("users")), sessionToken: v.string() },
  handler: async (ctx, args) => {
    await requireCatalogManager(ctx, args.sessionToken, args.userId);
    return COMPANY_ADD_ON_PRESETS;
  },
});

export const listPublic = query({
  args: { slug: v.optional(v.string()), publicRequestToken: v.optional(v.string()), refreshKey: v.optional(v.number()) },
  returns: v.array(publicCompanyAddOnValidator),
  handler: async (ctx, args) => {
    if ((args.slug ? 1 : 0) + (args.publicRequestToken ? 1 : 0) !== 1) throw new Error("Provide exactly one public company identifier");
    let companyId;
    if (args.slug) {
      const site = await ctx.db.query("companySites").withIndex("by_slug", (q: any) => q.eq("slug", args.slug!.trim().toLowerCase())).first();
      companyId = site && isMiniSitePublished(site) && miniSiteSectionEnabled(site.sections, "addOns")
        ? site.companyId : undefined;
    } else {
      const company = await ctx.db.query("companies").withIndex("by_publicRequestToken", (q: any) => q.eq("publicRequestToken", args.publicRequestToken!)).first();
      companyId = company?._id;
    }
    return companyId && !await restrictedOperations(ctx, companyId) ? await listPublicCompanyAddOns(ctx, companyId) : [];
  },
});

// Sales projection deliberately excludes configuration/internal metadata.
export const forSales = query({
 args: { userId: v.id("users"), sessionToken: v.string() },
 returns: v.array(v.object({ _id: v.id("companyAddOns"), name: v.string(), pricingMethod: v.union(v.literal("flat"),v.literal("starting_at"),v.literal("per_unit")), priceCents:v.number(), unitLabel:v.optional(v.string()), selectionVersion:v.string() })),
 handler: async (ctx,args) => {
  const user=await requireOwnerOrManagerCapability(ctx,args.sessionToken,args.userId,"canManageSalesAndCommercial");
  if(await restrictedOperations(ctx,user.companyId)) return [];
  const items=await ctx.db.query("companyAddOns").withIndex("by_companyId_active_displayOrder",q=>q.eq("companyId",user.companyId).eq("isActive",true)).take(100);
  return items.filter(x=>x.archivedAt===undefined).map(x=>({_id:x._id,name:x.name,pricingMethod:x.pricingMethod,priceCents:x.priceCents,unitLabel:x.unitLabel,selectionVersion:companyAddOnSelectionVersion(x)}));
 }
});

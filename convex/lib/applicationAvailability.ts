import { restrictedOperations } from "./subscriptionOperations";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isMiniSitePublished, validMiniSiteSlug } from "./miniSiteSeo";

/** Undefined preserves legacy publication behavior until the next owner write. */
export function applicationsAvailable(site: Doc<"companySites">) {
  return site.applicationsEnabled ?? isMiniSitePublished(site);
}
export async function resolveApplication(ctx: { db: QueryCtx["db"] }, slug: string) {
  if (!validMiniSiteSlug(slug)) return null;
  const site = await ctx.db.query("companySites").withIndex("by_slug", q => q.eq("slug", slug)).first();
  if (!site || !applicationsAvailable(site)) return null;
  const company = await ctx.db.get(site.companyId);
  return company && !await restrictedOperations(ctx, company._id) ? { site, company } : null;
}

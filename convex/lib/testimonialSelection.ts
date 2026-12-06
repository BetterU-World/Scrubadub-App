import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { feedbackCompany } from "./feedbackModel";
import { isPublicTestimonial } from "./feedbackConsent";
import { listFeaturedReviews } from "./publicTestimonials";

export const testimonialSelection = v.array(v.id("clientFeedback"));
export const selectionInput = v.optional(
  v.union(v.null(), testimonialSelection),
);
export const MAX_TESTIMONIAL_SELECTION = 24;
export async function validateTestimonialSelection(
  ctx: Pick<QueryCtx, "db">,
  companyId: Id<"companies">,
  ids: Id<"clientFeedback">[],
  prior: Id<"clientFeedback">[] = [],
) {
  if (
    ids.length > MAX_TESTIMONIAL_SELECTION ||
    new Set(ids).size !== ids.length
  )
    throw Error("Choose at most 24 distinct testimonials");
  for (const id of ids) {
    const row = await ctx.db.get(id);
    if (!row) {
      if (prior.includes(id)) continue;
      throw Error("Testimonial is unavailable");
    }
    if (
      (await feedbackCompany(ctx, row)) !== companyId ||
      (!isPublicTestimonial(row) && !prior.includes(id))
    )
      throw Error("Testimonial is unavailable");
  }
}
/** Selection is presentation only. Always recheck current canonical publication and ownership. */
export async function listPresentationTestimonials(
  ctx: QueryCtx,
  companyId: Id<"companies">,
  selection: Id<"clientFeedback">[] | undefined,
  cap: number,
  bounded = false,
) {
  if (selection === undefined)
    return listFeaturedReviews(ctx, companyId, cap, bounded);
  if (
    selection.length > MAX_TESTIMONIAL_SELECTION ||
    new Set(selection).size !== selection.length
  )
    return [];
  const result: Awaited<ReturnType<typeof listFeaturedReviews>> = [];
  for (const id of selection) {
    const row = await ctx.db.get(id);
    if (
      row &&
      isPublicTestimonial(row) &&
      (await feedbackCompany(ctx, row)) === companyId
    )
      result.push({
        id: row._id,
        rating: row.rating,
        comment: row.comment ?? null,
        displayName: row.publicDisplayName!,
        createdAt: row.createdAt,
      });
    if (result.length === cap) break;
  }
  return result;
}

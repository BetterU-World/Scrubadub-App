import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireOwnerSession } from "./lib/sessionAuth";
import {
  listFeaturedReviews,
  TestimonialReadBudgetExceeded,
} from "./lib/publicTestimonials";
import {
  listPresentationTestimonials,
  testimonialSelection,
  MAX_TESTIMONIAL_SELECTION,
} from "./lib/testimonialSelection";
export const options = query({
  args: {
    sessionToken: v.string(),
    selected: v.optional(testimonialSelection),
  },
  returns: v.object({
    available: v.boolean(),
    items: v.array(
      v.object({
        id: v.id("clientFeedback"),
        rating: v.number(),
        comment: v.union(v.string(), v.null()),
        displayName: v.string(),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken);
    if ((args.selected?.length ?? 0) > MAX_TESTIMONIAL_SELECTION)
      throw Error("Too many selections");
    let available = true;
    let rows: Awaited<ReturnType<typeof listFeaturedReviews>> = [];
    try {
      rows = await listFeaturedReviews(
        ctx,
        owner.companyId,
        MAX_TESTIMONIAL_SELECTION,
        true,
      );
    } catch (e) {
      if (!(e instanceof TestimonialReadBudgetExceeded)) throw e;
      available = false;
    }
    const selected = await listPresentationTestimonials(
      ctx,
      owner.companyId,
      args.selected ?? [],
      MAX_TESTIMONIAL_SELECTION,
    );
    const unique = new Map([...rows, ...selected].map((row) => [row.id, row]));
    return {
      available,
      items: [...unique.values()].map((row) => ({
        id: row.id,
        rating: row.rating,
        comment: row.comment?.slice(0, 1000) ?? null,
        displayName: row.displayName!,
      })),
    };
  },
});

import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { feedbackCompany } from "./feedbackModel";
import { isPublicTestimonial } from "./feedbackConsent";
export class TestimonialReadBudgetExceeded extends Error {}
// Match the old by_status_createdAt descending index order, including ties.
function newestFeedbackFirst(
  a: Doc<"clientFeedback">,
  b: Doc<"clientFeedback">,
) {
  return (
    b.createdAt - a.createdAt ||
    b._creationTime - a._creationTime ||
    (a._id === b._id ? 0 : a._id < b._id ? 1 : -1)
  );
}

export async function listFeaturedReviews(
  ctx: QueryCtx,
  companyId: Id<"companies">,
  cap: number,
  bounded = false,
) {
  let scanned = 0;
  // Company ownership lives on the request. Check every company request to
  // preserve exact top-N selection; never cap requests before finding reviews.
  // Retain at most N winners and read at most N eligible reviews per request.
  let candidates: Array<{ feedback: Doc<"clientFeedback"> }> = [];
  const direct = ctx.db
    .query("clientFeedback")
    .withIndex("by_company_publication_createdAt", (q) =>
      q
        .eq("companyId", companyId)
        .eq("status", "reviewed")
        .eq("featuredOnSite", true)
        .eq("publicationConsent", true),
    )
    .order("desc");
  for await (const feedback of direct) {
    if (bounded && ++scanned > 500) throw new TestimonialReadBudgetExceeded();
    if (
      isPublicTestimonial(feedback) &&
      (await feedbackCompany(ctx, feedback)) === companyId
    )
      candidates.push({ feedback });
    if (candidates.length === cap) break;
  }
  const requests = ctx.db
    .query("clientRequests")
    .withIndex("by_companyId", (q) => q.eq("companyId", companyId));
  let requestsScanned = 0,
    legacyScanned = 0;
  for await (const request of requests) {
    if (bounded && ++requestsScanned > 4000)
      throw new TestimonialReadBudgetExceeded();
    const oldestWinner =
      candidates.length === cap
        ? candidates[cap - 1].feedback.createdAt
        : undefined;
    const feedback = await ctx.db
      .query("clientFeedback")
      .withIndex("by_request_status_featured_consent_createdAt", (q) => {
        const range = q
          .eq("clientRequestId", request._id)
          .eq("status", "reviewed")
          .eq("featuredOnSite", true)
          .eq("publicationConsent", true);
        // Keep timestamp ties for the global creation-time/ID tie breakers.
        return oldestWinner === undefined
          ? range
          : range.gte("createdAt", oldestWinner);
      })
      .order("desc");
    const eligible: Doc<"clientFeedback">[] = [];
    for await (const entry of feedback) {
      if (bounded && ++legacyScanned > 2000)
        throw new TestimonialReadBudgetExceeded();
      if (entry.companyId === undefined && isPublicTestimonial(entry))
        eligible.push(entry);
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

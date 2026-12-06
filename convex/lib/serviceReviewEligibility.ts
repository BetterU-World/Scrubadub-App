import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { clientVisibleService } from "./clientSchedulingEvents";
import { companySubscriptionEligibility } from "./subscriptionGating";
export async function reviewCompanyEligible(
  ctx: Pick<QueryCtx, "db">,
  company: Doc<"companies"> | null,
) {
  return (
    !!company &&
    (await companySubscriptionEligibility(ctx, company))
      .effectiveAllowsOperations
  );
}
export async function serviceReviewEligible(
  ctx: QueryCtx,
  job: Doc<"jobs">,
  client: Doc<"clientUsers">,
) {
  if (
    job.status !== "approved" ||
    !Number.isFinite(job.approvedAt) ||
    !job.clientRelationshipId
  )
    return false;
  // An outgoing shared service remains the original company's review. Ambiguous
  // or unfinished handoffs cannot supply verified service attribution.
  const shares = await ctx.db
    .query("sharedJobs")
    .withIndex("by_originalJobId", (q) => q.eq("originalJobId", job._id))
    .take(2);
  if (
    shares.length > 1 ||
    shares.some(
      (share) =>
        share.fromCompanyId !== job.companyId || share.status !== "completed",
    )
  )
    return false;
  const relationship = await ctx.db.get(job.clientRelationshipId);
  return (
    !!relationship &&
    relationship.status === "active" &&
    relationship.clientUserId === client._id &&
    relationship.companyId === job.companyId &&
    (await reviewCompanyEligible(ctx, await ctx.db.get(job.companyId))) &&
    (await clientVisibleService(ctx, job, client._id))
  );
}

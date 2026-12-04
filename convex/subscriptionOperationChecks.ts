import { internalQuery, query } from "./_generated/server";
import { v } from "convex/values";
import { requireOwnerSession } from "./lib/sessionAuth";
import { existingWorkDecision, restrictedOperations, restrictionBoundary } from "./lib/subscriptionOperations";

/** Fresh server action admission for an already queued cross-tenant assignment notification. */
export const sharedAssignmentAvailable = internalQuery({
  args: { jobId: v.id("jobs"), checkedAt: v.number() }, returns: v.boolean(),
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job) return false;
    const share = await ctx.db.query("sharedJobs").withIndex("by_copiedJobId", q => q.eq("copiedJobId", job._id)).unique();
    return !!share && ["pending", "accepted"].includes(share.status) && !await restrictedOperations(ctx, share.fromCompanyId) && !await restrictedOperations(ctx, share.toCompanyId);
  },
});
/** A diagnostic review path, never an owner-supplied/backdated execution grant. */
export const reviewExistingWork = query({
  args: { sessionToken: v.string(), userId: v.optional(v.id("users")), jobId: v.id("jobs"), refreshKey: v.optional(v.number()) },
  returns: v.object({ jobId: v.id("jobs"), allowed: v.boolean(), boundaryKnown: v.boolean(), proofPresent: v.boolean(),
    reason: v.union(v.literal("eligible"), v.literal("admitted_execution"), v.literal("boundary_review"), v.literal("execution_review")) }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== owner.companyId) throw new Error("Access denied");
    return { jobId: job._id, ...(await existingWorkDecision(ctx, job)), boundaryKnown: (await restrictionBoundary(ctx, job.companyId)) !== null,
      proofPresent: !!job.subscriptionExecutionAdmission };
  },
});

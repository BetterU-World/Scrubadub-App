import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireOwnerSession } from "./lib/sessionAuth";
import { historicalEligibility } from "./lib/historicalClientAssociation";
import { logAudit } from "./lib/helpers";

const auth = { userId: v.id("users"), sessionToken: v.string(), jobId: v.id("jobs") };
export const inspect = query({
  args: { ...auth, clientId: v.optional(v.id("clientRelationships")) },
  returns: v.object({ eligible: v.boolean(), reason: v.string(), matched: v.array(v.string()),
    contact: v.union(v.null(), v.object({ name: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()) })) }),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== owner.companyId) throw Error("Job unavailable");
    const client = args.clientId ? await ctx.db.get(args.clientId) : undefined;
    if (args.clientId && !client) return { eligible: false, reason: "client", matched: [], contact: null };
    const result = await historicalEligibility(ctx, job, client);
    return { ...result, contact: job.serviceContactSnapshot ?? null };
  },
});

export const associate = mutation({
  args: { ...auth, clientId: v.id("clientRelationships"), confirmed: v.boolean(), explanation: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const job = await ctx.db.get(args.jobId), client = await ctx.db.get(args.clientId);
    if (!job || job.companyId !== owner.companyId || !client || client.companyId !== owner.companyId) throw Error("Job or client unavailable");
    const explanation = args.explanation.trim();
    if (!args.confirmed || explanation.length < 20 || explanation.length > 1000) throw Error("Confirm the customer and explain the historical evidence (20–1000 characters).");
    const result = await historicalEligibility(ctx, job, client);
    if (!result.eligible) throw Error("Historical association unavailable: " + result.reason);
    const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
    await logAudit(ctx, { companyId: owner.companyId, userId: owner._id, action: "associate_historical_job_client",
      entityType: "job", entityId: job._id, details: JSON.stringify({
        version: 1, source: "invoice_creation", propertyId: job.propertyId,
        propertyClientRelationshipId: property?.clientRelationshipId ?? null, previousClientRelationshipId: null, clientRelationshipId: client._id,
        evidence: { source: "job.serviceContactSnapshot", matchedFields: result.matched, jobCreatedAt: job._creationTime },
        confirmed: true, explanation,
      }) });
    await ctx.db.patch(job._id, { clientRelationshipId: client._id });
    return null;
  },
});

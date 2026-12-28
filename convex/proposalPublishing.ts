import { recurringProposalQuote } from "./lib/proposalWorkspaceModel";
import { v, ConvexError } from "convex/values";
import { query, mutation, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { proposalReadiness, assertIndependentReady } from "./lib/proposalReadiness";
import { safeProposalPayload } from "./proposalDeliveryInternal";
import { proposalIssueContent, proposalIssueContentValidator } from "./lib/proposalIssueContent";

const auth = { userId: v.id("users"), sessionToken: v.string() };
const issueArgs = { ...auth, proposalId: v.id("proposals"), expectedRevision: v.number(), reviewDigest: v.string(), operationKey: v.string(), reviewed: v.literal(true) };
async function owned(ctx: MutationCtx | QueryCtx, args: { userId: Id<"users">; sessionToken: string; proposalId: Id<"proposals"> }) {
  const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
  const proposal = await ctx.db.get(args.proposalId);
  if (!proposal || proposal.companyId !== actor.companyId) throw new ConvexError("proposalWorkspace.errors.unavailable");
  return { actor, proposal };
}
export const review = query({
  args: { ...auth, proposalId: v.id("proposals") },
  returns: v.object({ revision: v.number(), digest: v.string(), emailMissing: v.array(v.string()), linkMissing: v.array(v.string()), portalMissing: v.array(v.string()),
    recurringQuote: v.optional(recurringProposalQuote), recipient: v.union(v.string(), v.null()), content: proposalIssueContentValidator, issueNumber: v.union(v.number(), v.null()), linkExists: v.boolean(), pending: v.boolean(), canRetryEmail: v.boolean(), status: v.string(), operationalRequestRequired: v.boolean() }),
  handler: async (ctx, args) => {
    const { proposal } = await owned(ctx, args);
    const [email, link, portal] = await Promise.all([proposalReadiness(ctx, proposal, "email"), proposalReadiness(ctx, proposal, "link"), proposalReadiness(ctx, proposal, "portal")]);
    const payload = await safeProposalPayload(ctx, proposal);
    const attempt = proposal.pendingDeliveryAttemptId ? await ctx.db.get(proposal.pendingDeliveryAttemptId) : null;
    if (attempt && (attempt.companyId !== proposal.companyId || attempt.documentKind !== "proposal" || attempt.documentId !== String(proposal._id))) throw new ConvexError("proposalDelivery.changed");
    const preparedId = attempt ? ctx.db.normalizeId("proposalIssues", attempt.issueId) : null;
    const issueId = proposal.responseIssueId ?? proposal.currentIssueId ?? preparedId;
    const issue = issueId ? await ctx.db.get(issueId) : null;
    if (issue && (issue.companyId !== proposal.companyId || issue.proposalId !== proposal._id || issue.withdrawnAt || (!issue.issuedAt && issue._id !== preparedId))) throw new ConvexError("proposalDelivery.changed");
    return { revision: proposal.updatedAt, digest: link.digest, emailMissing: email.missing, linkMissing: link.missing, portalMissing: portal.missing,
      recurringQuote: proposal.recurringQuote, recipient: payload.recipientEmail, content: issue?.content ?? proposalIssueContent(payload), issueNumber: issue?.issuedAt ? issue.issueNumber : null,
      linkExists: !!issue?.tokenHash, pending: !!proposal.pendingDeliveryAttemptId, canRetryEmail: !!attempt && (attempt.result === "unknown" || (attempt.result === "pending" && Date.now() - attempt.attemptedAt >= 5 * 60000)), status: proposal.status, operationalRequestRequired: proposal.status === "accepted" && !proposal.clientRequestId };
  },
});
const issuedResult = v.object({ issueId: v.id("proposalIssues"), revision: v.number(), tokenNonce: v.optional(v.string()) });
/** Shared issue-bound publication. No email provider is invoked by link or portal publication. */
export const issue = internalMutation({
  args: { ...issueArgs, method: v.union(v.literal("link"), v.literal("portal")), renew: v.boolean(), tokenNonce: v.optional(v.string()), tokenHash: v.optional(v.string()) },
  returns: issuedResult,
  handler: async (ctx, args) => {
    const { actor, proposal } = await owned(ctx, args);
    await requireSubscriptionOperation(ctx, actor.companyId, "new_operational_work");
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(args.operationKey)) throw new ConvexError("proposalDelivery.changed");
    const prior = await ctx.db.query("proposalWorkspaceOperations").withIndex("by_companyId_actorId_operationKey", q => q.eq("companyId", actor.companyId).eq("actorId", actor._id).eq("operationKey", args.operationKey)).unique();
    if (prior) {
      const issue = prior.issueId ? await ctx.db.get(prior.issueId) : null;
      if (prior.proposalId !== proposal._id || prior.operationKind !== args.method || prior.resultRevision !== proposal.updatedAt || !issue || issue.withdrawnAt || !issue.issuedAt || proposal.currentIssueId !== issue._id) throw new ConvexError("proposalDelivery.changed");
      return { issueId: issue._id, revision: prior.resultRevision, tokenNonce: args.method === "link" ? issue.tokenNonce : undefined };
    }
    if (proposal.updatedAt !== args.expectedRevision || proposal.pendingDeliveryAttemptId || !["draft", "sent"].includes(proposal.status)) throw new ConvexError("proposalDelivery.changed");
    await assertIndependentReady(ctx, proposal, args.method, args.reviewDigest);
    const now = Date.now();
    let issue = proposal.currentIssueId ? await ctx.db.get(proposal.currentIssueId) : null;
    if (issue && (issue.companyId !== proposal.companyId || issue.proposalId !== proposal._id || issue.withdrawnAt || !issue.issuedAt)) throw new ConvexError("proposalDelivery.changed");
    if (!issue) {
      const last = await ctx.db.query("proposalIssues").withIndex("by_proposal", q => q.eq("proposalId", proposal._id)).order("desc").first();
      const content = proposalIssueContent(await safeProposalPayload(ctx, proposal, { forNewIssue: true }));
      const id = await ctx.db.insert("proposalIssues", { companyId: proposal.companyId, proposalId: proposal._id, issueNumber: (last?.issueNumber ?? 0) + 1,
        appliedEstimateRevisionId: proposal.appliedEstimateRevisionId, content, preparedAt: now, issuedAt: now });
      issue = await ctx.db.get(id);
    }
    if (!issue) throw new ConvexError("proposalDelivery.changed");
    if (args.method === "link") {
      const expired = !!issue.tokenCreatedAt && now - issue.tokenCreatedAt >= 60 * 86400000;
      if (expired && !args.renew) throw new ConvexError("proposalDelivery.expired");
      if (!issue.tokenNonce || args.renew) {
        if (!args.tokenNonce || !args.tokenHash) throw new ConvexError("proposalDelivery.changed");
        await ctx.db.patch(issue._id, { tokenNonce: args.tokenNonce, tokenHash: args.tokenHash, tokenCreatedAt: now });
        issue = (await ctx.db.get(issue._id))!;
      }
    }
    const revision = Math.max(now, proposal.updatedAt + 1);
    await ctx.db.patch(proposal._id, { publicationVersion: proposal.status === "draft" ? 1 : proposal.publicationVersion,
      status: "sent", sentAt: proposal.sentAt ?? now, currentIssueId: issue._id, updatedAt: revision,
      ...(args.method === "portal" ? { portalPublishedIssueId: issue._id } : {}) });
    if (proposal.clientRequestId && proposal.status === "draft") await ctx.db.patch(proposal.clientRequestId, { leadStage: "proposal_sent", lastStageChangedAt: now });
    await ctx.db.insert("transactionalDocumentDeliveryAttempts", { companyId: proposal.companyId, documentKind: "proposal", documentId: String(proposal._id), issueId: String(issue._id), channel: args.method, attemptedAt: now, resultAt: now, result: "owner_reported" });
    await ctx.db.insert("proposalWorkspaceOperations", { companyId: actor.companyId, actorId: actor._id, operationKey: args.operationKey, proposalId: proposal._id, resultRevision: revision, issueId: issue._id, operationKind: args.method });
    return { issueId: issue._id, revision, tokenNonce: args.method === "link" ? issue.tokenNonce : undefined };
  },
});
export const revokeLink = mutation({
  args: { ...auth, proposalId: v.id("proposals"), expectedRevision: v.number() }, returns: v.null(),
  handler: async (ctx, args) => {
    const { proposal } = await owned(ctx, args);
    if (proposal.updatedAt !== args.expectedRevision || proposal.pendingDeliveryAttemptId || !proposal.currentIssueId) throw new ConvexError("proposalDelivery.changed");
    const issue = await ctx.db.get(proposal.currentIssueId);
    if (!issue || issue.companyId !== proposal.companyId || issue.proposalId !== proposal._id) throw new ConvexError("proposalDelivery.changed");
    await ctx.db.patch(issue._id, { tokenHash: undefined, tokenNonce: undefined, tokenCreatedAt: undefined });
    await ctx.db.patch(proposal._id, { updatedAt: Math.max(Date.now(), proposal.updatedAt + 1) });
    return null;
  },
});

"use node";

import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { generateSecureToken, hashToken, proposalIssueToken } from "./lib/tokens";
import { sendProposalEmail } from "./lib/email";
import { requireOwnerOrManagerCapability } from "./lib/sessions";
import { requireAppUrl } from "./lib/environment";

function appUrl() {
  return requireAppUrl();
}

function cleanToken(token: string) {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 256) {
    throw new Error("Proposal link unavailable or expired");
  }
  return trimmed;
}

export const publishProposal = action({
  args: { userId: v.id("users"), sessionToken: v.string(), proposalId: v.id("proposals"), expectedRevision: v.number(),
    reviewDigest: v.string(), operationKey: v.string(), reviewed: v.literal(true), method: v.union(v.literal("link"), v.literal("portal")), renew: v.boolean() },
  returns: v.object({ issueId: v.id("proposalIssues"), revision: v.number(), url: v.optional(v.string()) }),
  handler: async (ctx, args): Promise<{ issueId: Id<"proposalIssues">; revision: number; url?: string }> => {
    const baseUrl = args.method === "link" ? appUrl() : undefined;
    const nonce = args.method === "link" ? generateSecureToken() : undefined;
    const result = await ctx.runMutation(internal.proposalPublishing.issue, { ...args, tokenNonce: nonce, tokenHash: nonce ? hashToken(proposalIssueToken(nonce)) : undefined });
    return { issueId: result.issueId, revision: result.revision,
      url: args.method === "link" && result.tokenNonce ? `${baseUrl}/proposal/${proposalIssueToken(result.tokenNonce)}` : undefined };
  },
});

export const sendProposal = action({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    proposalId: v.id("proposals"),
    expectedRecipientEmail: v.optional(v.string()),
    expectedProposalRevision: v.optional(v.number()),
    expectedReviewDigest: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ success: true; sentAt: number }> => {
    const owner = await requireOwnerOrManagerCapability(
      ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial"
    );
    const ownerArgs = { companyId: owner.companyId, proposalId: args.proposalId };
    const baseUrl = appUrl();
    const tokenNonce = generateSecureToken();
    const prepared = await ctx.runMutation(
      (internal as any).proposalDeliveryInternal.prepareProposalEmail,
      { ...ownerArgs, tokenNonce, tokenHash: hashToken(proposalIssueToken(tokenNonce)),
        expectedRecipientEmail: args.expectedRecipientEmail, expectedProposalRevision: args.expectedProposalRevision, expectedReviewDigest: args.expectedReviewDigest, userId: args.userId, sessionToken: args.sessionToken }
    );
    const viewUrl = `${baseUrl}/proposal/${proposalIssueToken(prepared.tokenNonce)}`;
    let sent = false;
    try {
      sent = await sendProposalEmail({
        email: prepared.recipientEmail,
        viewUrl,
        companyName: prepared.content.company.companyName,
        companyLogoUrl: prepared.content.company.companyLogoUrl ?? undefined,
        companyEmail: prepared.content.company.companyEmail ?? undefined,
        replyTo: prepared.replyTo ?? undefined,
        companyPhone: prepared.content.company.companyPhone ?? undefined,
        clientName: prepared.content.clientName,
        documentLocale: prepared.content.presentation?.locale,
        proposal: prepared.content.proposal,
      });
    } catch {
      await ctx.runMutation(internal.proposalDeliveryInternal.finishProposalEmail,
        { ...ownerArgs, attemptId: prepared.attemptId, result: "unknown" });
      throw new Error("Proposal email result is unknown");
    }
    if (sent) {
      try {
        const result = await ctx.runMutation(
          (internal as any).proposalDeliveryInternal.finishProposalEmail,
          { ...ownerArgs, attemptId: prepared.attemptId, result: "provider_accepted" }
        );
        return { success: true, sentAt: result.sentAt };
      } catch {
        try {
          await ctx.runMutation((internal as any).proposalDeliveryInternal.finishProposalEmail,
            { ...ownerArgs, attemptId: prepared.attemptId, result: "unknown" });
        } catch { /* The pending record remains durable for operator reconciliation. */ }
        throw new Error("The email provider accepted the proposal, but SCRUB could not confirm its final state. Retry may send a duplicate email with the same proposal link.");
      }
    }
    await ctx.runMutation((internal as any).proposalDeliveryInternal.finishProposalEmail,
      { ...ownerArgs, attemptId: prepared.attemptId, result: "failed" });
    throw new Error("The proposal email could not be sent. Please try again.");
  },
});

export const getProposalByToken = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<any> => {
    const token = cleanToken(args.token);
    return await ctx.runQuery(
      (internal as any).proposalDeliveryInternal.getClientProposalByTokenHash,
      { proposalTokenHash: hashToken(token) }
    );
  },
});

export const respondToProposal = action({
  args: {
    token: v.string(),
    decision: v.union(v.literal("accepted"), v.literal("declined")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<any> => {
    const token = cleanToken(args.token);
    await ctx.runMutation((internal as any).rateLimitInternal.enforce, {
      key: `proposal:${token.slice(0, 12)}:respond`,
      limit: 5,
      windowMs: 60_000,
    });

    return await ctx.runMutation(
      (internal as any).proposalDeliveryInternal.respondToProposalByTokenHash,
      {
        proposalTokenHash: hashToken(token),
        decision: args.decision,
        note: args.note,
      }
    );
  },
});

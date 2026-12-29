import { requireSubscriptionOperation } from "./subscriptionOperations";
import { notifyProposalDecision } from "./proposalDecisionNotifications";
import { assertProposalReadyForDelivery } from "./proposalAddOnLineItems";
/** Shared immutable-issue decision path for bearer and authenticated portal access. */
export async function recordIssuedProposalDecision(ctx: any, proposal: any, issue: any, decision: "accepted" | "declined", source: "client_token" | "client_portal", note?: string, clientUserId?: any) {
  if (["accepted", "declined"].includes(proposal.status)) return;
  if (proposal.status !== "sent" || proposal.currentIssueId !== issue._id || issue.withdrawnAt || !issue.issuedAt) throw new Error("Proposal unavailable");
  if (decision === "accepted") {
    await requireSubscriptionOperation(ctx, proposal.companyId, "new_operational_work");
    assertProposalReadyForDelivery(proposal);
  }
  const now = Math.max(Date.now(), proposal.updatedAt + 1);
  await ctx.db.patch(proposal._id, { status: decision, [decision === "accepted" ? "acceptedAt" : "declinedAt"]: now,
    responseIssueId: issue._id, responseSource: source, responseClientUserId: clientUserId,
    proposalResponseNote: note?.trim().slice(0, 1000) || undefined, updatedAt: now });
  if (proposal.clientRequestId) {
    const request = await ctx.db.get(proposal.clientRequestId);
    if (!request || request.companyId !== proposal.companyId) throw new Error("Request unavailable");
    await ctx.db.patch(request._id, { leadStage: decision, lastStageChangedAt: now, ...(decision === "declined" && request.status !== "converted" ? { status: "declined" } : {}) });
  }
  await notifyProposalDecision(ctx, proposal, decision, source);
}

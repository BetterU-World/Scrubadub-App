import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireVerifiedClientSession } from "./lib/sessionAuth";
import { proposalIssueContentValidator } from "./lib/proposalIssueContent";
import { recordIssuedProposalDecision } from "./lib/issuedProposalDecision";
const auth = { clientUserId: v.id("clientUsers"), sessionToken: v.string(), proposalId: v.id("proposals") };
async function visible(ctx: any, args: any) {
  const user = await requireVerifiedClientSession(ctx, args.sessionToken, args.clientUserId);
  const p = await ctx.db.get(args.proposalId);
  const customer = p?.clientRelationshipId ? await ctx.db.get(p.clientRelationshipId) : null;
  const issue = p?.currentIssueId ? await ctx.db.get(p.currentIssueId) : null;
  if (!p || !customer || customer.companyId !== p.companyId || customer.status !== "active" || customer.clientUserId !== user._id ||
    p.portalPublishedIssueId !== p.currentIssueId || !issue || issue.companyId !== p.companyId || issue.proposalId !== p._id || !issue.issuedAt || issue.withdrawnAt || !["sent", "accepted", "declined"].includes(p.status)) throw new Error("Proposal unavailable");
  return { p, issue };
}
export const get = query({ args: auth, returns: v.object({ content: proposalIssueContentValidator, issueId: v.id("proposalIssues"), issueNumber: v.number(), status: v.string() }),
  handler: async (ctx, args) => { const { p, issue } = await visible(ctx, args); return { content: issue.content, issueId: issue._id, issueNumber: issue.issueNumber, status: p.status }; },
});
export const respond = mutation({ args: { ...auth, issueId: v.id("proposalIssues"), decision: v.union(v.literal("accepted"), v.literal("declined")) }, returns: v.null(),
  handler: async (ctx, args) => { const { p, issue } = await visible(ctx, args); if (issue._id !== args.issueId) throw new Error("Proposal changed");
    await recordIssuedProposalDecision(ctx, p, issue, args.decision, "client_portal", undefined, args.clientUserId); return null; },
});

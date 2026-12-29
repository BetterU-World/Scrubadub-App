const CLIENT_VISIBLE_PROPOSAL_STATUSES = new Set(["sent", "accepted", "declined"]);

export function isClientVisibleProposal(proposal: { status: string; sourceKind?: string; archivedAt?: number; publicationVersion?: number; currentIssueId?: unknown; portalPublishedIssueId?: unknown }) {
  return (proposal.publicationVersion === 1 ? !!proposal.currentIssueId && proposal.portalPublishedIssueId === proposal.currentIssueId : proposal.sourceKind !== "independent") && proposal.archivedAt === undefined && CLIENT_VISIBLE_PROPOSAL_STATUSES.has(proposal.status);
}

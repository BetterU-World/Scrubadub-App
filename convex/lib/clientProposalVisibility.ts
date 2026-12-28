const CLIENT_VISIBLE_PROPOSAL_STATUSES = new Set(["sent", "accepted", "declined"]);

export function isClientVisibleProposal(proposal: { status: string; sourceKind?: string; archivedAt?: number }) {
  return proposal.sourceKind !== "independent" && proposal.archivedAt === undefined && CLIENT_VISIBLE_PROPOSAL_STATUSES.has(proposal.status);
}

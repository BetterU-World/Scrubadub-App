/** Independent proposals enter the existing lifecycle only through reviewed publication. */
export function assertSupportedProposalLifecycle<T extends { sourceKind?: string; clientRequestId?: unknown; clientName?: string; archivedAt?: number; publicationVersion?: number }>(proposal: T): asserts proposal is T & { clientName: string } {
  if (proposal.archivedAt !== undefined || (proposal.sourceKind === "independent" ? proposal.publicationVersion !== 1 : !proposal.clientRequestId || !proposal.clientName)) {
    throw new Error("This private proposal is not available for delivery or a customer decision yet");
  }
}
export function assertOperationalProposal<T extends { sourceKind?: string; clientRequestId?: unknown; clientName?: string; archivedAt?: number; publicationVersion?: number }>(proposal: T): asserts proposal is T & { clientRequestId: NonNullable<T["clientRequestId"]>; clientName: string } {
  assertSupportedProposalLifecycle(proposal);
  if (!proposal.clientRequestId) throw new Error("Associate a compatible service request before preparing operational work");
}

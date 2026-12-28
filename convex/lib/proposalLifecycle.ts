/** Independent origin is permanent in 03A, including after explicit association. */
export function assertSupportedProposalLifecycle<T extends { sourceKind?: string; clientRequestId?: unknown; clientName?: string; archivedAt?: number }>(proposal: T): asserts proposal is T & { clientRequestId: NonNullable<T["clientRequestId"]>; clientName: string } {
  if (proposal.sourceKind === "independent" || !proposal.clientRequestId || !proposal.clientName || proposal.archivedAt !== undefined) {
    throw new Error("This private proposal is not available for delivery or a customer decision yet");
  }
}

import { prepareRecurringContract } from "./lib/recurringFinancialContract";
import { recordIssuedProposalDecision } from "./lib/issuedProposalDecision";
import { assertIndependentReady } from "./lib/proposalReadiness";
import { requireOwnerOrManagerCapability } from "./lib/sessionAuth";
import { assertSupportedProposalLifecycle } from "./lib/proposalLifecycle";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { internalMutation, internalQuery } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { resolveOperationalEmailIdentity } from "./lib/operationalEmailIdentity";
import { assertProposalReadyForDelivery, calculateProposalTotals, proposalAddOnLineAmount } from "./lib/proposalAddOnLineItems";
import { proposalIssueContent } from "./lib/proposalIssueContent";
import { smartEstimatesAuthoringEnabled } from "./lib/smartEstimatesRelease";
import { getCompanyIdentity } from "./lib/companyIdentity";
import { notifyProposalDecision } from "./lib/proposalDecisionNotifications";

const PROPOSAL_TOKEN_EXPIRY_MS = 60 * 24 * 60 * 60 * 1000;
const PENDING_DELIVERY_RECOVERY_MS = 5 * 60 * 1000;
const PROPOSAL_LINK_UNAVAILABLE_ERROR = "Proposal link unavailable or expired";

function proposalTokenIsExpired(proposal: any, now = Date.now()) {
  return (
    typeof proposal.proposalTokenCreatedAt !== "number" ||
    now - proposal.proposalTokenCreatedAt >= PROPOSAL_TOKEN_EXPIRY_MS
  );
}

function formatFrequency(value: string | undefined) {
  const labels: Record<string, string> = {
    one_time: "One-time",
    weekly: "Weekly",
    biweekly: "Biweekly",
    monthly: "Monthly",
    quarterly: "Quarterly",
    custom: "Custom",
  };
  return value ? labels[value] ?? value : null;
}

function formatCents(cents: number | undefined, locale: "en" | "es") {
  if (cents == null) return null;
  return new Intl.NumberFormat(locale === "es" ? "es-US" : "en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function cleanNote(value: string | undefined, max = 1000) {
  const trimmed = value?.trim().slice(0, max);
  return trimmed || undefined;
}

async function companyBranding(ctx: any, companyId: any, branded: boolean) {
  if (branded) {
    const [identity, emailIdentity] = await Promise.all([getCompanyIdentity(ctx, companyId), resolveOperationalEmailIdentity(ctx, companyId)]);
    return { companyName: identity.companyName, companyLogoUrl: identity.logoUrl, companyEmail: identity.email,
      companyPhone: identity.phone, replyTo: emailIdentity.replyTo ?? null };
  }
  const [company, site, emailIdentity] = await Promise.all([
    ctx.db.get(companyId),
    ctx.db
      .query("companySites")
      .withIndex("by_companyId", (q: any) => q.eq("companyId", companyId))
      .first(),
    resolveOperationalEmailIdentity(ctx, companyId),
  ]);

  return {
    companyName:
      site?.brandName ??
      company?.companyDisplayName ??
      company?.name ??
      "Your Cleaning Company",
    companyLogoUrl: site?.logoUrl ?? null,
    companyEmail: site?.publicEmail ?? company?.contactEmail ?? null,
    companyPhone: site?.publicPhone ?? company?.contactPhone ?? null,
    replyTo: emailIdentity.replyTo ?? null,
  };
}

export async function safeProposalPayload(ctx: any, proposal: any, { forNewIssue = false } = {}) {
  const branded = proposal.status === "draft" && await smartEstimatesAuthoringEnabled(ctx, proposal.companyId, "brandedProposal");
  if (forNewIssue && proposal.status === "draft" && proposal.presentation && !branded) {
    throw new ConvexError({
      code: "BRANDED_PROPOSAL_AUTHORING_REQUIRED",
      message: "Branded proposal authoring is disabled. Re-enable it before issuing this draft. Its saved content and pricing are unchanged.",
    });
  }
  const presentation = branded ? proposal.presentation ?? { locale: "en" } : undefined;
  const money = (cents: number | undefined) => formatCents(cents, presentation?.locale ?? "en");
  const [request, relationship, branding, property] = await Promise.all([
    proposal.clientRequestId ? ctx.db.get(proposal.clientRequestId) : null,
    proposal.clientRelationshipId ? ctx.db.get(proposal.clientRelationshipId) : null,
    companyBranding(ctx, proposal.companyId, branded),
    proposal.propertyId ? ctx.db.get(proposal.propertyId) : null,
  ]);

  const totals = calculateProposalTotals(proposal);
  const addOnLineItems = (proposal.addOnLineItems ?? []).map((line: any) => ({
    name: line.name,
    pricingMethod: line.pricingMethod,
    unitPriceCents: line.unitPriceCents,
    unitPriceLabel: money(line.unitPriceCents),
    unitLabel: line.unitLabel ?? null,
    quantity: line.quantity ?? null,
    finalizedPriceCents: line.finalizedPriceCents ?? null,
    finalizedPriceLabel: money(line.finalizedPriceCents),
    billingCadence: line.billingCadence,
    lineTotalCents: proposalAddOnLineAmount(line),
    lineTotalLabel: money(proposalAddOnLineAmount(line) ?? undefined),
  }));
  const prepared = prepareRecurringContract(proposal);
  return {
    ...(proposal.billingIntention && !prepared.contract ? { financialPreparationIncomplete: true } : {}),
    presentation,
    ...(prepared.contract ? { financialContract: prepared.contract } : {}),
    company: branding,
    recipientEmail: proposalEmailRecipient(proposal, request, relationship).email,
    clientName: proposal.clientName || (relationship?.companyId === proposal.companyId ? relationship.displayName : ""),
    proposal: {
      title: proposal.title,
      businessName: proposal.businessName ?? null,
      propertyAddress: proposal.propertyAddress ?? (property?.companyId === proposal.companyId && (!property.clientRelationshipId || property.clientRelationshipId === proposal.clientRelationshipId) ? property.address : null),
      serviceFrequency: proposal.serviceFrequency ?? null,
      serviceFrequencyLabel: formatFrequency(proposal.serviceFrequency),
      serviceFrequencyNotes: proposal.serviceFrequencyNotes ?? null,
      scopeOfWork: proposal.scopeOfWork ?? null,
      notes: proposal.notes ?? null,
      monthlyPriceCents: proposal.monthlyPriceCents ?? null,
      monthlyPriceLabel: money(proposal.monthlyPriceCents),
      oneTimePriceCents: proposal.oneTimePriceCents ?? null,
      oneTimePriceLabel: money(proposal.oneTimePriceCents),
      addOnLineItems,
      totals: {
        ...totals,
        monthlyTotalLabel: totals.hasMonthlyPricing ? money(totals.monthlyTotalCents) : null,
        oneTimeTotalLabel: totals.hasOneTimePricing ? money(totals.oneTimeTotalCents) : null,
      },
      status: proposal.status,
      sentAt: proposal.sentAt ?? null,
      acceptedAt: proposal.acceptedAt ?? null,
      declinedAt: proposal.declinedAt ?? null,
      proposalResponseNote: proposal.proposalResponseNote ?? null,
    },
  };
}

export function proposalEmailRecipient(proposal: { companyId: string; clientRelationshipId?: string; sourceKind?: string; preliminaryEmail?: string },
  request: { companyId: string; requesterEmail: string } | null,
  relationship: { companyId: string; email?: string; displayName: string } | null) {
  const scoped = relationship?.companyId === proposal.companyId ? relationship : null;
  const requestEmail = request?.companyId === proposal.companyId ? request.requesterEmail.trim().toLowerCase() : null;
  const relationshipEmail = scoped?.email?.trim().toLowerCase();
  const email = proposal.sourceKind === "independent" ? proposal.preliminaryEmail?.trim().toLowerCase() || relationshipEmail : relationshipEmail ?? requestEmail;
  return {
    email: email || null,
    canSend: !!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
    relationshipName: scoped?.displayName ?? null,
    mismatch: Boolean(requestEmail && relationshipEmail && requestEmail !== relationshipEmail),
    invalidRelationship: Boolean(proposal.clientRelationshipId && !scoped),
  };
}

function issuedPayload(issue: any, proposal: any) {
  return {
    ...issue.content,
    issueNumber: issue.issueNumber,
    proposal: {
      ...issue.content.proposal,
      status: proposal.status,
      sentAt: proposal.sentAt ?? null,
      acceptedAt: proposal.acceptedAt ?? null,
      declinedAt: proposal.declinedAt ?? null,
      proposalResponseNote: proposal.proposalResponseNote ?? null,
    },
  };
}

async function nextIssueNumber(ctx: any, proposalId: any) {
  const latest = await ctx.db.query("proposalIssues")
    .withIndex("by_proposal", (q: any) => q.eq("proposalId", proposalId))
    .order("desc").first();
  return (latest?.issueNumber ?? 0) + 1;
}

function issueTokenExpired(issue: any, now = Date.now()) {
  return !issue.tokenCreatedAt || now - issue.tokenCreatedAt >= PROPOSAL_TOKEN_EXPIRY_MS;
}

/** Prepare and lock in one transaction, before making an external provider call. */
export const prepareProposalEmail = internalMutation({
  args: {
    companyId: v.id("companies"), proposalId: v.id("proposals"),
    tokenNonce: v.string(), tokenHash: v.string(),
    expectedRecipientEmail: v.optional(v.string()), expectedProposalRevision: v.optional(v.number()),
    expectedReviewDigest: v.optional(v.string()), userId: v.optional(v.id("users")), sessionToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const proposal = await ctx.db.get(args.proposalId);
    if (!proposal || proposal.companyId !== args.companyId) throw new Error("Access denied");
    if (args.expectedProposalRevision !== undefined && args.expectedProposalRevision !== proposal.updatedAt) {
      throw new Error("Proposal draft changed. Review the current offer before sending.");
    }
    if (proposal.status === "accepted" || proposal.status === "declined") throw new Error("Accepted or declined proposals cannot be sent");
    const now = proposal.sourceKind === "independent" || proposal.publicationVersion === 1 ? Math.max(Date.now(), proposal.updatedAt + 1) : Date.now();
    const previousAttempt = proposal.pendingDeliveryAttemptId
      ? await ctx.db.get(proposal.pendingDeliveryAttemptId) : null;
    const stalePending = previousAttempt?.result === "pending" && now - previousAttempt.attemptedAt >= PENDING_DELIVERY_RECOVERY_MS;
    if (proposal.pendingDeliveryAttemptId && (!previousAttempt ||
      (previousAttempt.result !== "unknown" && !stalePending) ||
      previousAttempt.companyId !== args.companyId || previousAttempt.documentId !== String(proposal._id))) {
      throw new Error("A proposal delivery attempt is still pending");
    }
    await requireSubscriptionOperation(ctx, proposal.companyId, "new_operational_work");
    if (proposal.sourceKind === "independent" || args.expectedReviewDigest !== undefined) {
      if (!args.userId || !args.sessionToken || args.expectedProposalRevision === undefined) throw new Error("Review this proposal before delivery");
      const actor = await requireOwnerOrManagerCapability(ctx, args.sessionToken, args.userId, "canManageSalesAndCommercial");
      if (actor.companyId !== proposal.companyId) throw new Error("Access denied");
      await assertIndependentReady(ctx, proposal, "email", args.expectedReviewDigest);
    }
    assertProposalReadyForDelivery(proposal.sourceKind === "independent" ? { ...proposal, publicationVersion: 1 } : proposal);
    let issue = previousAttempt
      ? await ctx.db.get(previousAttempt.issueId as any) as any
      : proposal.currentIssueId ? await ctx.db.get(proposal.currentIssueId) : null;
    if (issue && (issue.companyId !== args.companyId || issue.proposalId !== proposal._id || issue.withdrawnAt ||
      (!issue.issuedAt && !previousAttempt))) {
      throw new Error("Active proposal issue is invalid");
    }
    if (proposal.status === "draft" && issue && !previousAttempt) throw new Error("Draft proposal cannot have an active issue");
    const currentPayload = await safeProposalPayload(ctx, proposal, { forNewIssue: !issue });
    const recipientEmail = currentPayload.recipientEmail?.trim().toLowerCase();
    if (args.expectedRecipientEmail !== undefined && args.expectedRecipientEmail !== recipientEmail) {
      throw new Error("Proposal recipient changed. Review the destination before sending.");
    }
    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      throw new Error("Add a valid client email before sending this proposal");
    }
    if (stalePending && previousAttempt) await ctx.db.patch(previousAttempt._id, { result: "unknown", resultAt: now });
    if (!issue) {
      const issueId = await ctx.db.insert("proposalIssues", {
        companyId: args.companyId, proposalId: proposal._id,
        issueNumber: await nextIssueNumber(ctx, proposal._id),
        appliedEstimateRevisionId: proposal.appliedEstimateRevisionId,
        content: proposalIssueContent(currentPayload),
        publicationVersion: proposal.sourceKind === "independent" || args.expectedReviewDigest !== undefined ? 1 : undefined,
        preparedAt: now, tokenNonce: args.tokenNonce, tokenHash: args.tokenHash,
        tokenCreatedAt: now,
      });
      issue = await ctx.db.get(issueId);
    } else if (!issue.tokenNonce || issueTokenExpired(issue, now)) {
      await ctx.db.patch(issue._id, { tokenNonce: args.tokenNonce, tokenHash: args.tokenHash, tokenCreatedAt: now });
      issue = await ctx.db.get(issue._id);
    }
    if (!issue) throw new Error("Proposal issue could not be prepared");
    const attemptId = await ctx.db.insert("transactionalDocumentDeliveryAttempts", {
      companyId: args.companyId, documentKind: "proposal", documentId: String(proposal._id),
      issueId: String(issue._id), channel: "email", recipientEmail,
      attemptedAt: now, result: "pending",
    });
    await ctx.db.patch(proposal._id, { pendingDeliveryAttemptId: attemptId, updatedAt: now });
    return {
      attemptId, issueId: issue._id, tokenNonce: issue.tokenNonce!,
      recipientEmail, replyTo: currentPayload.company.replyTo,
      content: issue.content,
    };
  },
});

export const finishProposalEmail = internalMutation({
  args: {
    companyId: v.id("companies"), proposalId: v.id("proposals"),
    attemptId: v.id("transactionalDocumentDeliveryAttempts"),
    result: v.union(v.literal("provider_accepted"), v.literal("failed"), v.literal("unknown")),
  },
  handler: async (ctx, args) => {
    const proposal = await ctx.db.get(args.proposalId);
    const attempt = await ctx.db.get(args.attemptId);
    if (!proposal || proposal.companyId !== args.companyId || !attempt || attempt.companyId !== args.companyId ||
      attempt.documentKind !== "proposal" || attempt.documentId !== String(proposal._id) ||
      proposal.pendingDeliveryAttemptId !== attempt._id || attempt.result !== "pending") throw new Error("Delivery attempt is no longer current");
    const issue = await ctx.db.get(attempt.issueId as any) as any;
    if (!issue || issue.proposalId !== proposal._id || issue.companyId !== args.companyId || issue.withdrawnAt) throw new Error("Proposal issue is no longer current");
    const now = proposal.sourceKind === "independent" || proposal.publicationVersion === 1 ? Math.max(Date.now(), proposal.updatedAt + 1) : Date.now();
    await ctx.db.patch(attempt._id, { result: args.result, resultAt: now });
    if (args.result === "unknown") return { sentAt: proposal.sentAt ?? null };
    if (args.result === "failed") {
      if (!issue.issuedAt) await ctx.db.patch(issue._id, { withdrawnAt: now });
      await ctx.db.patch(proposal._id, { pendingDeliveryAttemptId: undefined, updatedAt: now });
      return { sentAt: proposal.sentAt ?? null };
    }
    if (!issue.issuedAt) await ctx.db.patch(issue._id, { issuedAt: now });
    assertSupportedProposalLifecycle(proposal.sourceKind === "independent" ? { ...proposal, publicationVersion: 1 } : proposal);
    const wasDraft = proposal.status === "draft";
    await ctx.db.patch(proposal._id, {
      publicationVersion: proposal.sourceKind === "independent" || issue.publicationVersion === 1 ? 1 : proposal.publicationVersion,
      status: wasDraft ? "sent" : proposal.status,
      sentAt: proposal.sentAt ?? now,
      currentIssueId: issue._id,
      pendingDeliveryAttemptId: undefined,
      proposalTokenHash: undefined,
      proposalTokenCreatedAt: undefined,
      updatedAt: now,
    });
    if (wasDraft) if (proposal.clientRequestId) await ctx.db.patch(proposal.clientRequestId, { leadStage: "proposal_sent", lastStageChangedAt: now });
    return { sentAt: proposal.sentAt ?? now };
  },
});

function clientProposalPayload(payload: any) {
  return {
    company: payload.company,
    clientName: payload.clientName,
    legacyBaseOnly: true,
    proposal: { ...payload.proposal, totals: { ...payload.proposal.totals,
      monthlyTotalLabel: null, oneTimeTotalLabel: null } },
  };
}

export const getProposalForOwnerDelivery = internalQuery({
  args: {
    companyId: v.id("companies"),
    proposalId: v.id("proposals"),
  },
  handler: async (ctx, args) => {
    const proposal = await ctx.db.get(args.proposalId);
    if (!proposal) throw new Error("Proposal not found");
    if (proposal.companyId !== args.companyId) throw new Error("Access denied");
    if (proposal.status === "accepted" || proposal.status === "declined") {
      throw new Error("Accepted or declined proposals cannot be sent");
    }
    assertProposalReadyForDelivery(proposal);

    return await safeProposalPayload(ctx, proposal);
  },
});

export const getClientProposalByTokenHash = internalQuery({
  args: { proposalTokenHash: v.string() },
  handler: async (ctx, args) => {
    const issue = await ctx.db.query("proposalIssues")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", args.proposalTokenHash))
      .first();
    if (issue) {
      const proposal = await ctx.db.get(issue.proposalId);
      if (!proposal || (proposal.sourceKind === "independent" && proposal.publicationVersion !== 1) || proposal.companyId !== issue.companyId || proposal.currentIssueId !== issue._id ||
        issue.withdrawnAt || !issue.issuedAt || issueTokenExpired(issue) || proposal.status === "draft") return null;
      return issuedPayload(issue, proposal);
    }
    const proposal = await ctx.db
      .query("proposals")
      .withIndex("by_proposalTokenHash", (q) =>
        q.eq("proposalTokenHash", args.proposalTokenHash)
      )
      .first();

    if (!proposal || proposal.sourceKind === "independent" || proposal.currentIssueId || proposalTokenIsExpired(proposal) || proposal.status === "draft") return null;
    return clientProposalPayload(await safeProposalPayload(ctx, proposal));
  },
});

export const respondToProposalByTokenHash = internalMutation({
  args: {
    proposalTokenHash: v.string(),
    decision: v.union(v.literal("accepted"), v.literal("declined")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const issue = await ctx.db.query("proposalIssues")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", args.proposalTokenHash))
      .first();
    if (issue) {
      const proposal = await ctx.db.get(issue.proposalId);
      if (!proposal || (proposal.sourceKind === "independent" && proposal.publicationVersion !== 1) || proposal.companyId !== issue.companyId || proposal.currentIssueId !== issue._id ||
        issue.withdrawnAt || !issue.issuedAt || issueTokenExpired(issue)) throw new Error(PROPOSAL_LINK_UNAVAILABLE_ERROR);
      if (proposal.status === "accepted" || proposal.status === "declined") return issuedPayload(issue, proposal);
      if (proposal.status !== "sent") throw new Error("This proposal is not ready for response");
      assertSupportedProposalLifecycle(proposal);
      await recordIssuedProposalDecision(ctx, proposal, issue, args.decision, "client_token", args.note);
      return issuedPayload(issue, await ctx.db.get(proposal._id));
    }
    const proposal = await ctx.db
      .query("proposals")
      .withIndex("by_proposalTokenHash", (q) =>
        q.eq("proposalTokenHash", args.proposalTokenHash)
      )
      .first();

    if (!proposal || proposal.sourceKind === "independent" || proposal.currentIssueId || proposalTokenIsExpired(proposal)) {
      throw new Error(PROPOSAL_LINK_UNAVAILABLE_ERROR);
    }
    if (proposal.status === "accepted" || proposal.status === "declined") {
      return clientProposalPayload(await safeProposalPayload(ctx, proposal));
    }
    assertSupportedProposalLifecycle(proposal);
    if (proposal.status !== "sent") {
      throw new Error("This proposal is not ready for response");
    }

    const now = proposal.publicationVersion === 1 ? Math.max(Date.now(), proposal.updatedAt + 1) : Date.now();
    if (args.decision === "accepted") {
        await requireSubscriptionOperation(ctx, proposal.companyId, "new_operational_work");
      assertProposalReadyForDelivery(proposal);
      await ctx.db.patch(proposal._id, {
        status: "accepted",
        acceptedAt: now,
        proposalResponseNote: cleanNote(args.note),
        responseSource: "client_token",
        updatedAt: now,
      });
      if (proposal.clientRequestId) await ctx.db.patch(proposal.clientRequestId, {
        leadStage: "accepted",
        lastStageChangedAt: now,
      });
      await notifyProposalDecision(ctx, proposal, "accepted", "client_token");
    } else {
      const request = proposal.clientRequestId ? await ctx.db.get(proposal.clientRequestId) : null;
      const requestPatch: Record<string, unknown> = {
        leadStage: "declined",
        lastStageChangedAt: now,
      };
      if (request && request.status !== "converted") requestPatch.status = "declined";

      await ctx.db.patch(proposal._id, {
        status: "declined",
        declinedAt: now,
        proposalResponseNote: cleanNote(args.note),
        responseSource: "client_token",
        updatedAt: now,
      });
      if (proposal.clientRequestId) await ctx.db.patch(proposal.clientRequestId, requestPatch);
      await notifyProposalDecision(ctx, proposal, "declined", "client_token");
    }

    const updated = await ctx.db.get(proposal._id);
    return clientProposalPayload(await safeProposalPayload(ctx, updated));
  },
});

import { assertRecurringInvoiceProvenance } from "../lib/recurringInvoiceProvenance";
import { serviceReviewEligible } from "../lib/serviceReviewEligibility";
import { restrictedOperations } from "../lib/subscriptionOperations";
import { clientSchedulingEvents, currentClientLocation, clientVisibleService } from "../lib/clientSchedulingEvents";
import { query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { requireVerifiedClientSession } from "../lib/sessionAuth";
import { companyAddOnSelectionVersion } from "../lib/companyAddOnSelection";
import { isClientVisibleProposal } from "../lib/clientProposalVisibility";
import { activeServiceAgreementIssue } from "../lib/serviceAgreementIssuedContent";
import { invoiceDisplayLines, invoiceType } from "../lib/invoiceModel";
import {
  AUTHENTICATED_REQUEST_SERVICES,
  AUTHENTICATED_REQUEST_TIME_WINDOWS,
  deriveClientRequestStatus,
} from "../lib/clientRequestPortal";

import { invoicePaymentLifecycle } from "../lib/invoicePaymentExperience";
import { invoicePaymentsEnabled } from "../lib/environment";

const CAP = 500;
const authArgs = {
  clientUserId: v.id("clientUsers"),
  sessionToken: v.string(),
};

async function clientContext(
  ctx: any,
  args: { clientUserId: any; sessionToken: string },
) {
  const clientUser = await requireVerifiedClientSession(
    ctx,
    args.sessionToken,
    args.clientUserId,
  );
  const relationships = (
    await ctx.db
      .query("clientRelationships")
      .withIndex("by_clientUserId", (q: any) =>
        q.eq("clientUserId", clientUser._id),
      )
      .take(CAP)
  ).filter((relationship: any) => relationship.status === "active");
  const companies = await Promise.all(
    relationships.map((relationship: any) =>
      ctx.db.get(relationship.companyId),
    ),
  );
  const companyNameById = new Map(
    companies
      .filter(Boolean)
      .map((company: any) => [String(company._id), company.name]),
  );
  const relationshipIdsByCompany = new Map<string, Set<string>>();
  for (const relationship of relationships) {
    const companyId = String(relationship.companyId);
    const ids = relationshipIdsByCompany.get(companyId) ?? new Set<string>();
    ids.add(String(relationship._id));
    relationshipIdsByCompany.set(companyId, ids);
  }
  const relationshipSummaries = relationships.map((relationship: any) => ({
    _id: relationship._id,
    companyId: relationship.companyId,
    companyName:
      companyNameById.get(String(relationship.companyId)) ?? "Provider",
    displayName: relationship.displayName,
    businessName: relationship.businessName,
    clientType: relationship.clientType,
    status: relationship.status,
  }));
  const companyNameByRelationshipId = new Map(
    relationshipSummaries.map((relationship: any) => [
      String(relationship._id),
      relationship.companyName,
    ]),
  );
  return {
    clientUser,
    relationshipIdsByCompany,
    relationshipSummaries,
    companyNameByRelationshipId,
  };
}

async function relatedRecords(
  ctx: any,
  context: any,
  table: string,
  index: string,
) {
  const records: any[] = [];
  for (const [
    companyId,
    relationshipIds,
  ] of context.relationshipIdsByCompany.entries()) {
    const companyRecords = await ctx.db
      .query(table)
      .withIndex(index, (q: any) => q.eq("companyId", companyId))
      .take(CAP);
    records.push(
      ...companyRecords.filter((record: any) =>
        relationshipIds.has(String(record.clientRelationshipId)),
      ),
    );
  }
  return records;
}

function providerName(context: any, record: any) {
  return (
    context.companyNameByRelationshipId.get(
      String(record.clientRelationshipId),
    ) ?? "Provider"
  );
}

async function issuedProposalContent(ctx: any, proposal: any) {
  const issueId = ["accepted", "declined"].includes(proposal.status)
    ? proposal.responseIssueId ?? proposal.currentIssueId
    : proposal.currentIssueId;
  if (!issueId) return null;
  const issue = await ctx.db.get(issueId);
  return issue && issue.proposalId === proposal._id && issue.companyId === proposal.companyId && !issue.withdrawnAt && issue.issuedAt
    ? issue.content : null;
}

export const getClientServices = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const [jobs, properties, commercialAccounts] = await Promise.all([
      relatedRecords(ctx, context, "jobs", "by_companyId_scheduledDate"),
      relatedRecords(ctx, context, "properties", "by_companyId"),
      relatedRecords(ctx, context, "commercialAccounts", "by_companyId"),
    ]);
    const propertyById = new Map(
      properties.map((item: any) => [String(item._id), item]),
    );
    const accountById = new Map(
      commercialAccounts.map((item: any) => [String(item._id), item]),
    );
    const visibleJobs = [];
    for (const job of jobs) if (await clientVisibleService(ctx, job, context.clientUser._id)) visibleJobs.push(job);
    const reviewStates = new Map<string, { reviewSubmitted: boolean; reviewAvailable: boolean }>();
    for (const job of visibleJobs) {
      const prior=await ctx.db.query("clientFeedback").withIndex("by_job_reviewer",q=>q.eq("jobId",job._id).eq("authenticatedClientUserId",context.clientUser._id)).unique();
      reviewStates.set(String(job._id),{reviewSubmitted:!!prior,reviewAvailable:!prior && await serviceReviewEligible(ctx,job,context.clientUser)});
    }
    const project = (job: any) => {
      const property: any = job.propertyId
        ? propertyById.get(String(job.propertyId))
        : null;
      const account: any = job.commercialAccountId
        ? accountById.get(String(job.commercialAccountId))
        : null;
      return {
        _id: job._id,
        type: job.type,
        // A worker refusal does not revoke the company's canonical request commitment.
        status: job.status === "exception_review" ? "in_progress" : job.status === "denied" && job.sourceClientRequestId ? "confirmed" : job.status,
        scheduledDate: job.scheduledDate,
        startTime: job.startTime,
        completedAt: job.completedAt,
        ...reviewStates.get(String(job._id)),
        providerName: providerName(context, job),
        locationName: property?.name ?? account?.clientName,
        locationAddress: property?.address ?? account?.serviceAddress,
      };
    };
    const today = new Date().toISOString().slice(0, 10);
    return {
      clientName: context.clientUser.displayName,
      schedulingUpdates: await clientSchedulingEvents(ctx, context.clientUser),
      current: visibleJobs
        .filter((job: any) => job.status === "in_progress" || job.status === "exception_review")
        .map(project),
      upcoming: visibleJobs
        .filter(
          (job: any) =>
            job.scheduledDate >= today &&
            !["in_progress", "exception_review", "cancelled", "approved"].includes(job.status),
        )
        .sort((a: any, b: any) =>
          a.scheduledDate.localeCompare(b.scheduledDate),
        )
        .map(project),
      recent: visibleJobs
        .filter((job: any) => job.completedAt || job.status === "approved")
        .sort((a: any, b: any) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
        .slice(0, 50)
        .map(project),
    };
  },
});

export const getClientDocuments = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const [proposals, agreements] = await Promise.all([
      relatedRecords(ctx, context, "proposals", "by_companyId"),
      relatedRecords(ctx, context, "serviceAgreements", "by_company"),
    ]);
    return {
      clientName: context.clientUser.displayName,
      proposals: (await Promise.all(proposals
        .filter(isClientVisibleProposal)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(async (proposal: any) => {
          const content = await issuedProposalContent(ctx, proposal);
          if ((proposal.currentIssueId || proposal.responseIssueId) && !content) return null;
          return {
          _id: proposal._id, portalAvailable: proposal.portalPublishedIssueId === proposal.currentIssueId && !!proposal.currentIssueId,
          title: content?.proposal.title ?? proposal.title,
          businessName: content ? content.proposal.businessName : proposal.businessName,
          propertyAddress: content ? content.proposal.propertyAddress : proposal.propertyAddress,
          serviceFrequency: content ? content.proposal.serviceFrequency : proposal.serviceFrequency,
          monthlyPriceCents: content ? content.proposal.monthlyPriceCents : proposal.monthlyPriceCents,
          oneTimePriceCents: content ? content.proposal.oneTimePriceCents : proposal.oneTimePriceCents,
          monthlyTotalCents: content?.proposal.totals.hasMonthlyPricing ? content.proposal.totals.monthlyTotalCents : undefined,
          oneTimeTotalCents: content?.proposal.totals.hasOneTimePricing ? content.proposal.totals.oneTimeTotalCents : undefined,
          basePriceOnly: !content && (proposal.addOnLineItems?.length ?? 0) > 0,
          status: proposal.status,
          providerName: content?.company.companyName ?? providerName(context, proposal),
          };
        }))).filter(Boolean),
      agreements: (await Promise.all(agreements
        .filter((agreement: any) =>
          ["sent", "signed", "cancelled"].includes(agreement.status),
        )
        .sort((a: any, b: any) => b.updatedAt - a.updatedAt)
        .map(async (agreement: any) => {
          const issue = await activeServiceAgreementIssue(ctx, agreement);
          if (agreement.currentIssueId && !issue) return null;
          const content = issue?.content ?? agreement;
          return {
            _id: agreement._id,
            title: content.title,
            status: agreement.status,
            effectiveStartDate: content.effectiveStartDate,
            renewalDate: content.renewalDate,
            serviceFrequency: content.serviceFrequency,
            contractAmountCents: content.contractAmountCents,
            declinedAt: agreement.declinedAt,
            providerName: issue ? content.companyName : providerName(context, agreement),
          };
        }))).filter(Boolean),
    };
  },
});

export const getClientBilling = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const invoices = await relatedRecords(
      ctx,
      context,
      "invoices",
      "by_company",
    );
    return {
      clientName: context.clientUser.displayName,
      invoices: await Promise.all(invoices
        .filter((invoice: any) => invoice.status === "issued" || invoice.status === "paid")
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(async (invoice: any) => {
          await assertRecurringInvoiceProvenance(ctx, invoice);
          const [attempts, exceptions, company] = await Promise.all([
            ctx.db.query("invoicePaymentAttempts").withIndex("by_invoiceId", q => q.eq("invoiceId", invoice._id)).collect(),
            ctx.db.query("invoicePaymentExceptions").withIndex("by_invoiceIdCandidate", q => q.eq("invoiceIdCandidate", String(invoice._id))).collect(),
            ctx.db.get(invoice.companyId as Id<"companies">),
          ]);
          const lifecycle = invoicePaymentLifecycle(invoice, attempts, exceptions);
          const canPayOnline = invoice.status === "issued" && !lifecycle.needsAttention && lifecycle.state !== "processing" &&
            invoicePaymentsEnabled() && company?.stripeConnectArchitecture === "merchant_direct_v2" && !!company.stripeConnectAccountId && invoice.totalCents >= 50;
          return {
          _id: invoice._id,
          paymentProcessing: lifecycle.state === "processing",
          paymentState: lifecycle.state,
          paymentNeedsAttention: lifecycle.needsAttention,
          canPayOnline,
          paymentSource: invoice.paymentSource === "online" || invoice.paymentSource === "outside" ? invoice.paymentSource : null,
          paidAt: invoice.status === "paid" ? invoice.paidAt ?? null : null,
          invoiceType: invoiceType(invoice),
          serviceSnapshot: invoice.serviceSnapshot,
          recurringSummary: invoice.recurringSource ? { kind: invoice.recurringSource.kind, scope: invoice.recurringSource.publicScope, address: invoice.recurringSource.propertyAddress, timezone: invoice.recurringSource.billingTimezone, serviceDate: invoice.recurringSource.serviceDate, periodStart: invoice.recurringSource.periodStart, periodEndExclusive: invoice.recurringSource.periodEndExclusive, lines: invoice.recurringSource.lines.map((l: any) => ({ name: l.name, cents: l.amountCents })) } : undefined,
          invoiceNumber: invoice.invoiceNumber,
          title: invoice.title,
          status: invoice.status,
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          totalCents: invoice.totalCents,
          baseSubtotalCents: invoice.baseSubtotalCents ?? invoice.subtotalCents,
          addOnSubtotalCents: invoice.addOnSubtotalCents ?? 0,
          addOnLineItems: invoiceDisplayLines(invoice),
          providerName: providerName(context, invoice),
          };
        })),
    };
  },
});

export const getClientLocations = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const [properties, accounts] = await Promise.all([
      relatedRecords(ctx, context, "properties", "by_companyId"),
      relatedRecords(ctx, context, "commercialAccounts", "by_companyId"),
    ]);
    return {
      clientName: context.clientUser.displayName,
      properties: properties.map((property: any) => ({
        _id: property._id,
        name: property.name,
        address: property.address,
        type: property.type,
        active: property.active,
        providerName: providerName(context, property),
      })),
      commercialAccounts: accounts.map((account: any) => ({
        _id: account._id,
        name: account.clientName,
        address: account.serviceAddress,
        serviceFrequency: account.serviceFrequency,
        status: account.status,
        providerName: providerName(context, account),
      })),
    };
  },
});

export const getClientAccount = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    return {
      clientUser: {
        displayName: context.clientUser.displayName,
        email: context.clientUser.email,
        phone: context.clientUser.phone,
        language: context.clientUser.language,
      },
      relationships: context.relationshipSummaries,
    };
  },
});

async function requestLinkedRecords(ctx: any, request: any, clientUserId: Id<"clientUsers">) {
  const [proposals, agreements, scheduleProposals] = await Promise.all([
    ctx.db
      .query("proposals")
      .withIndex("by_clientRequestId", (q: any) =>
        q.eq("clientRequestId", request._id),
      )
      .take(CAP),
    ctx.db
      .query("serviceAgreements")
      .withIndex("by_clientRequest", (q: any) =>
        q.eq("clientRequestId", request._id),
      )
      .take(CAP),
    ctx.db
      .query("clientRequestScheduleProposals")
      .withIndex("by_clientRequestId_createdAt", (q: any) =>
        q.eq("clientRequestId", request._id),
      )
      .order("desc")
      .take(CAP),
  ]);
  const safeProposals = proposals.filter((item: any) => item.companyId === request.companyId && item.clientRelationshipId === request.clientRelationshipId);
  const proposalIds = new Set(
    safeProposals.map((proposal: any) => String(proposal._id)),
  );
  const directJobs = await ctx.db
    .query("jobs")
    .withIndex("by_sourceClientRequestId", (q: any) =>
      q.eq("sourceClientRequestId", request._id),
    )
    .take(CAP);
  const companyJobs = await ctx.db
    .query("jobs")
    .withIndex("by_companyId_scheduledDate", (q: any) =>
      q.eq("companyId", request.companyId),
    )
    .take(CAP);
  const jobs = [
    ...directJobs,
    ...companyJobs.filter(
      (job: any) =>
        job.sourceProposalId && proposalIds.has(String(job.sourceProposalId)),
    ),
  ].filter(
    (job, index, all) =>
      all.findIndex((item) => item._id === job._id) === index,
  );
  const safeJobs = [];
  for (const job of jobs) {
    if (job.sourceClientRequestId === request._id &&
        (job.propertyId !== request.propertyId || job.commercialAccountId !== request.commercialAccountId)) continue;
    if (job.companyId === request.companyId && job.clientRelationshipId === request.clientRelationshipId &&
        await clientVisibleService(ctx, job, clientUserId)) safeJobs.push(job);
  }
  const visibleAgreements = (await Promise.all(agreements
    .filter((agreement: any) =>
      agreement.companyId === request.companyId &&
      agreement.clientRelationshipId === request.clientRelationshipId &&
      ["sent", "signed", "cancelled"].includes(agreement.status))
    .map(async (agreement: any) => {
      if (!agreement.currentIssueId) return agreement;
      return await activeServiceAgreementIssue(ctx, agreement) ? agreement : null;
    })))
    .filter(Boolean);
  return {
    proposals: safeProposals,
    agreements: visibleAgreements,
    jobs: safeJobs,
    scheduleProposals: scheduleProposals.filter((item: any) => item.companyId === request.companyId && item.clientRelationshipId === request.clientRelationshipId),
    location: await currentClientLocation(ctx, request),
  };
}

function projectClientRequest(context: any, request: any, linked: any) {
  const today = new Date().toISOString().slice(0, 10);
  const activeJob =
    linked.jobs.find((job: any) => job.status === "in_progress" || job.status === "exception_review") ??
    linked.jobs.find(
      (job: any) =>
        !["cancelled", "approved"].includes(job.status) &&
        job.scheduledDate >= today,
    ) ??
    linked.jobs.find(
      (job: any) => job.status === "approved" || job.completedAt,
    );
  const currentScheduleProposal =
    linked.scheduleProposals.find((item: any) => item.status === "pending") ??
    null;
  const latestScheduleProposal =
    [...linked.scheduleProposals].sort(
      (a: any, b: any) => b.createdAt - a.createdAt,
    )[0] ?? null;
  const timelineFacts = {
    request: {
      status: request.status,
      submittedAt: request.createdAt,
      contactedAt: request.contactedAt,
      declinedAt: request.declinedAt,
    },
    proposals: linked.proposals.filter(isClientVisibleProposal).map((item: any) => ({
      status: item.status,
      sentAt: item.sentAt,
      acceptedAt: item.acceptedAt,
      declinedAt: item.declinedAt,
    })),
    agreements: linked.agreements.map((item: any) => ({
      _id: item._id,
      status: item.status,
      sentAt: item.sentAt,
      signedAt: item.signedAt,
      clientRespondedAt: item.clientRespondedAt,
      declinedAt: item.declinedAt,
    })),
    jobs: linked.jobs.map((item: any) => ({
      status: item.status === "exception_review" ? "in_progress" : item.status,
      scheduledDate: item.scheduledDate,
      startTime: item.startTime,
      startedAt: item.startedAt,
      completedAt: item.completedAt,
      approvedAt: item.approvedAt,
    })),
    scheduleProposals: linked.scheduleProposals.map((item: any) => ({
      status: item.status,
      createdAt: item.createdAt,
      acceptedAt: item.acceptedAt,
      declinedAt: item.declinedAt,
    })),
  };
  return {
    _id: request._id,
    requestedService: request.requestedService,
    providerName: providerName(context, request),
    locationName: linked.location?.name,
    locationAddress: linked.location?.address,
    submittedAt: request.createdAt,
    declinedAt: request.declinedAt,
    clientFacingDecisionNote: request.clientFacingDecisionNote,
    requestedDate: request.requestedDate,
    timeWindow: request.timeWindow,
    status:
      activeJob || request.status === "declined"
        ? deriveClientRequestStatus({
            requestStatus: request.status,
            ...linked,
            jobs: linked.jobs.map((job: any) => ({ ...job, status: job.status === "exception_review" ? "in_progress" : job.status })),
            today,
          })
        : currentScheduleProposal
          ? "new_time_proposed"
          : latestScheduleProposal?.status === "declined"
            ? "awaiting_business_response"
            : deriveClientRequestStatus({
                requestStatus: request.status,
                ...linked,
                jobs: linked.jobs.map((job: any) => ({ ...job, status: job.status === "exception_review" ? "in_progress" : job.status })),
                today,
              }),
    actionRequired:
      Boolean(currentScheduleProposal) ||
      linked.agreements.some((item: any) => item.status === "sent") ||
      linked.proposals.some((item: any) => item.status === "sent"),
    currentScheduleProposal: currentScheduleProposal
      ? {
          _id: currentScheduleProposal._id,
          proposedDate: currentScheduleProposal.proposedDate,
          proposedStartTime: currentScheduleProposal.proposedStartTime,
          durationMinutes: currentScheduleProposal.durationMinutes,
          jobType: currentScheduleProposal.jobType,
          clientNote: currentScheduleProposal.clientNote,
          createdAt: currentScheduleProposal.createdAt,
        }
      : null,
    scheduledService: activeJob
      ? {
          _id: activeJob._id,
          scheduledDate: activeJob.scheduledDate,
          startTime: activeJob.startTime,
          durationMinutes: activeJob.durationMinutes,
          status: activeJob.status === "exception_review" ? "in_progress" : activeJob.status,
          clientSchedulingNote: activeJob.clientSchedulingNote,
        }
      : null,
    timelineFacts,
  };
}

export const getClientRequestOptions = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const providers = [];
    for (const relationship of context.relationshipSummaries) {
      const [properties, accounts, addOns] = await Promise.all([
        ctx.db
          .query("properties")
          .withIndex("by_companyId_clientRelationshipId", (q: any) =>
            q
              .eq("companyId", relationship.companyId)
              .eq("clientRelationshipId", relationship._id),
          )
          .collect(),
        ctx.db
          .query("commercialAccounts")
          .withIndex("by_companyId_clientRelationshipId_updatedAt", (q: any) =>
            q
              .eq("companyId", relationship.companyId)
              .eq("clientRelationshipId", relationship._id),
          )
          .collect(),
        ctx.db
          .query("companyAddOns")
          .withIndex("by_companyId_active_displayOrder", (q: any) =>
            q.eq("companyId", relationship.companyId).eq("isActive", true),
          )
          .collect(),
      ]);
      providers.push({
        ...relationship,
        canRequestService: !await restrictedOperations(ctx, relationship.companyId),
        locations: [
          ...properties
            .filter((item: any) => item.active)
            .map((item: any) => ({
              type: "property",
              id: item._id,
              name: item.name,
              address: item.address,
            })),
          ...accounts
            .filter((item: any) => item.status === "active")
            .map((item: any) => ({
              type: "commercial_account",
              id: item._id,
              name: item.clientName,
              address: item.serviceAddress,
            })),
        ],
        addOns: addOns
          .filter((item: any) => item.isPublic && item.archivedAt === undefined)
          .map((item: any) => ({
            id: item._id,
            name: item.name,
            description: item.description,
            pricingMethod: item.pricingMethod,
            priceCents: item.priceCents,
            unitLabel: item.unitLabel,
            selectionVersion: companyAddOnSelectionVersion(item),
          })),
      });
    }
    return {
      clientName: context.clientUser.displayName,
      providers,
      services: AUTHENTICATED_REQUEST_SERVICES,
      timeWindows: AUTHENTICATED_REQUEST_TIME_WINDOWS,
    };
  },
});

export const listClientRequests = query({
  args: authArgs,
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const requests: any[] = [];
    for (const relationship of context.relationshipSummaries) {
      const related = await ctx.db
        .query("clientRequests")
        .withIndex("by_companyId_clientRelationshipId_createdAt", (q: any) =>
          q
            .eq("companyId", relationship.companyId)
            .eq("clientRelationshipId", relationship._id),
        )
        .order("desc")
        .take(100);
      requests.push(
        ...related.filter((request: any) => request.status !== "archived" &&
          (!request.originClientUserId || request.originClientUserId === context.clientUser._id)),
      );
    }
    const authorizedRequests = [];
    for (const request of requests) if ((!request.propertyId && !request.commercialAccountId) || await currentClientLocation(ctx, request)) authorizedRequests.push(request);
    const projected = await Promise.all(
      authorizedRequests.map(async (request) =>
        projectClientRequest(
          context,
          request,
          await requestLinkedRecords(ctx, request, context.clientUser._id),
        ),
      ),
    );
    return {
      clientName: context.clientUser.displayName,
      requests: projected.sort((a, b) => b.submittedAt - a.submittedAt),
    };
  },
});

export const getClientRequestDetail = query({
  args: { ...authArgs, requestId: v.id("clientRequests") },
  handler: async (ctx, args) => {
    const context = await clientContext(ctx, args);
    const request = await ctx.db.get(args.requestId);
    if (!request?.clientRelationshipId)
      return { clientName: context.clientUser.displayName, request: null };
    const relationship = context.relationshipSummaries.find(
      (item: any) =>
        item._id === request.clientRelationshipId &&
        item.companyId === request.companyId,
    );
    if (!relationship || (request.originClientUserId && request.originClientUserId !== context.clientUser._id) ||
        request.status === "archived" || ((request.propertyId || request.commercialAccountId) && !await currentClientLocation(ctx, request)))
      return { clientName: context.clientUser.displayName, request: null };
    const linked = await requestLinkedRecords(ctx, request, context.clientUser._id);
    const summary = projectClientRequest(context, request, linked);
    return {
      clientName: context.clientUser.displayName,
      request: {
        ...summary,
        schedulingEvents: await clientSchedulingEvents(ctx, context.clientUser, request._id),
        notes: request.notes,
        requestedAddOns: request.requestedAddOnSnapshots ?? [],
        proposals: (await Promise.all(linked.proposals.filter(isClientVisibleProposal).map(async (item: any) => {
          const content = await issuedProposalContent(ctx, item);
          if ((item.currentIssueId || item.responseIssueId) && !content) return null;
          return { _id: item._id, title: content?.proposal.title ?? item.title, status: item.status };
        }))).filter(Boolean),
        agreements: (await Promise.all(linked.agreements
          .filter((item: any) =>
            ["sent", "signed", "cancelled"].includes(item.status),
          )
          .map(async (item: any) => {
            const issue = await activeServiceAgreementIssue(ctx, item);
            if (item.currentIssueId && !issue) return null;
            return {
              _id: item._id,
              title: issue?.content.title ?? item.title,
              status: item.status,
              declinedAt: item.declinedAt,
            };
          }))).filter(Boolean),
      },
    };
  },
});

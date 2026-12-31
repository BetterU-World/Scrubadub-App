import { approveRecurringObligations } from "../lib/recurringFinancial";
import { canLinkQuickLocation, clientTypeValidator, createRelationshipForActor } from "../lib/clientRelationships";
import { createCanonicalJobForActor, type CanonicalJobCreation } from "../lib/canonicalJobCreation";
import { scheduleApprovedReviewRequest } from "../lib/reviewRequestEligibility";
import { requireSafePropertyChange } from "../lib/historicalClientAssociation";
import { admitJobExecution, requireExistingWork, requireSubscriptionOperation } from "../lib/subscriptionOperations";
import { recordClientSchedulingEvent } from "../lib/clientSchedulingEvents";
import { operationalWorkerAvailable } from "../lib/operationalWorkerEligibility";
import { notifyJobScheduleChange } from "../lib/jobScheduleNotifications";
import { assertSchedule, sameSchedule, scheduleWindow } from "../lib/jobScheduleModel";
import { requireSharedJobAccepted } from "../lib/sharedJobAuthorization";
import { freezePerformedWorkers } from "../lib/performedWorkers";
import { retireLegacyOutgoing } from "../lib/legacyOutgoingRetirement";
import { mutation, type MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import { logAudit, createNotification } from "../lib/helpers";
import {
  requireOwnerManagerSession,
  requireOwnerSession,
} from "../lib/sessionAuth";
import { requireActiveSubscription } from "../lib/subscriptionGating";
import {
  getJobRecipientUserIds,
} from "../lib/teams";
import { MAX_JOB_PAUSE_CYCLES, normalizePauseNote } from "../lib/jobTiming";
import { copyAcceptedProposalAddOnSnapshots } from "../lib/acceptedProposalAddOnSnapshots";
import { createJobFromClientRequest } from "../lib/clientRequestScheduling";
import {
  requireAssignedJobExecutor,
} from "../lib/jobExecutionAuth";
import { ensureJobExecutionForm } from "../lib/jobExecutionForm";
import { submitJobExecution } from "../lib/jobSubmission";
import { requestWorkerDeclineReview } from "../lib/workerDeclineReviews";
import { applyJobAssignmentChange } from "../lib/jobAssignments";
import { workerDeclineResult } from "../lib/workerDeclineReviewModel";
import { hasOwnerOrManagerPermission } from "../lib/auth";
import { acceptedOneTimeProposalPrice, checkedPriceSnapshot } from "../lib/jobPricing";

const requestJobTypeValidator = v.union(
  v.literal("standard"),
  v.literal("deep_clean"),
  v.literal("turnover"),
  v.literal("move_in_out"),
  v.literal("maintenance"),
  v.literal("post_construction"),
);

export const confirmClientRequestSchedule = mutation({
  args: {
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    requestId: v.id("clientRequests"),
    scheduledDate: v.string(),
    startTime: v.string(),
    durationMinutes: v.number(),
    type: requestJobTypeValidator,
    clientSchedulingNote: v.optional(v.string()),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireOwnerManagerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    await requireSubscriptionOperation(ctx, actor.companyId, "new_operational_work");
    if (actor.role === "manager" && actor.canManageSchedule !== true)
      throw new Error("Schedule management permission required");
    const request = await ctx.db.get(args.requestId);
    if (!request) throw new Error("Request not found");
    if (request.companyId !== actor.companyId) throw new Error("Access denied");
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(args.idempotencyKey))
      throw new Error("Invalid scheduling key");
    const result = await createJobFromClientRequest(ctx, request, args, {
      userId: actor._id,
      action: "schedule_client_request",
      details: { idempotencyKey: args.idempotencyKey },
    });
    const pending = await ctx.db
      .query("clientRequestScheduleProposals")
      .withIndex("by_clientRequestId_status", (q) =>
        q.eq("clientRequestId", request._id).eq("status", "pending"),
      )
      .collect();
    const now = Date.now();
    for (const proposal of pending)
      await ctx.db.patch(proposal._id, {
        status: "withdrawn",
        withdrawnAt: now,
        respondedAt: now,
      });
    return {
      jobId: result.job!._id,
      scheduledDate: result.job!.scheduledDate,
      startTime: result.job!.startTime,
      durationMinutes: result.job!.durationMinutes,
      replayed: result.replayed,
    };
  },
});

const pauseReasonValidator = v.union(
  v.literal("break"),
  v.literal("waiting_for_access"),
  v.literal("supplies"),
  v.literal("client_interruption"),
  v.literal("travel_between_service_areas"),
  v.literal("equipment_issue"),
  v.literal("other"),
);

const cancelReasonValidator = v.union(
  v.literal("client_cancelled"),
  v.literal("weather"),
  v.literal("property_unavailable"),
  v.literal("staff_unavailable"),
  v.literal("duplicate_booking"),
  v.literal("scheduling_conflict"),
  v.literal("pricing_disagreement"),
  v.literal("safety_concern"),
  v.literal("other"),
);

function findOpenPauseIndex(history: Array<{ resumedAt?: number }>) {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].resumedAt === undefined) return index;
  }
  return -1;
}

async function createCanonicalJob(ctx: MutationCtx, args: CanonicalJobCreation & { userId?: Id<"users">; sessionToken: string }) {
  const owner = await requireOwnerManagerSession(ctx, args.sessionToken, args.userId);
  return createCanonicalJobForActor(ctx, owner, args);
}

export const create = mutation({
  returns: v.id("jobs"),
  args: {
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    companyId: v.id("companies"),
    propertyId: v.id("properties"),
    cleanerIds: v.array(v.id("users")),
    assignedTeamId: v.optional(v.id("teams")),
    type: v.union(
      v.literal("standard"),
      v.literal("deep_clean"),
      v.literal("turnover"),
      v.literal("move_in_out"),
      v.literal("maintenance"),
      v.literal("post_construction"),
    ),
    scheduledDate: v.string(),
    startTime: v.optional(v.string()),
    durationMinutes: v.number(),
    notes: v.optional(v.string()),
    requireConfirmation: v.optional(v.boolean()),
    assignedManagerId: v.optional(v.id("users")),
    proposalId: v.optional(v.id("proposals")),
    clientRequestId: v.optional(v.id("clientRequests")),
  },
  handler: async (ctx, args) => {
    const actor = await requireOwnerManagerSession(ctx, args.sessionToken, args.userId);
    if (!hasOwnerOrManagerPermission(actor, "canCreateJobs") || actor.companyId !== args.companyId) throw new Error("Job creation permission required");
    await requireActiveSubscription(ctx, args.companyId);
    let sourceProposalId: typeof args.proposalId | undefined;
    let acceptedProposalAddOnSnapshots: Doc<"jobs">["acceptedProposalAddOnSnapshots"];
    if (args.proposalId) {
      const property = await ctx.db.get(args.propertyId);
      if (!property || property.companyId !== args.companyId) throw new Error("Property not found");
      const copied = await copyAcceptedProposalAddOnSnapshots(ctx, args.proposalId, args.companyId);
      if (!args.clientRequestId || copied.proposal.clientRequestId !== args.clientRequestId) throw new Error("Accepted proposal must match the source request");
      const request = await ctx.db.get(args.clientRequestId);
      if (!request || request.companyId !== args.companyId) throw new Error("Source request not found");
      if (request.propertyId && request.propertyId !== args.propertyId) throw new Error("Job property must match the accepted proposal request");
      if (copied.proposal.clientRelationshipId && copied.proposal.clientRelationshipId !== property.clientRelationshipId) throw new Error("Job client must match the accepted proposal");
      sourceProposalId = copied.proposal._id;
      acceptedProposalAddOnSnapshots = copied.snapshots;
    }
    const jobId = await createCanonicalJob(ctx, { ...args, sourceProposalId, acceptedProposalAddOnSnapshots });
    if (sourceProposalId && args.clientRequestId) {
      const request = await ctx.db.get(args.clientRequestId);
      const property = await ctx.db.get(args.propertyId);
      const proposal = await ctx.db.get(sourceProposalId);
      const priced = request && property?.clientRelationshipId && proposal
        ? await acceptedOneTimeProposalPrice(ctx, proposal, request, property.clientRelationshipId)
        : null;
      await ctx.db.patch(jobId, priced ? {
        customerChargeCents: priced.snapshot.totalCents,
        customerPricingStatus: "accepted",
        customerPricingSource: "accepted_proposal",
        customerPricingRevision: 1,
        customerPricingSnapshot: priced.snapshot,
        customerPriceProposalId: priced.proposalId,
        customerPriceProposalIssueId: priced.issueId,
        customerPriceConsent: priced.consent,
      } : { customerPricingStatus: "pending", customerPricingSource: "legacy_unknown" });
    }
    return jobId;
  },
});

export const createQuick = mutation({
  returns: v.id("jobs"),
  args: {
    userId: v.optional(v.id("users")), sessionToken: v.string(), companyId: v.id("companies"),
    propertyId: v.optional(v.id("properties")),
    newProperty: v.optional(v.object({ address: v.string(), name: v.optional(v.string()), type: v.union(v.literal("residential"), v.literal("commercial"), v.literal("vacation_rental"), v.literal("office")) })),
    updatePropertyContact: v.optional(v.boolean()),
    selfAssign: v.optional(v.boolean()),
    client: v.optional(v.union(
      v.object({ kind: v.literal("linked"), id: v.id("clientRelationships") }),
      v.object({ kind: v.literal("select"), id: v.id("clientRelationships"), confirmLocation: v.boolean() }),
      v.object({ kind: v.literal("create"), displayName: v.string(), email: v.optional(v.string()), clientType: clientTypeValidator, confirmLocation: v.boolean() }),
    )),
    contact: v.optional(v.object({ name: v.optional(v.string()), phone: v.optional(v.string()), email: v.optional(v.string()) })),
    customerChargeCents: v.optional(v.number()),
    cleanerIds: v.array(v.id("users")), assignedTeamId: v.optional(v.id("teams")),
    type: requestJobTypeValidator, scheduledDate: v.string(), startTime: v.optional(v.string()),
    durationMinutes: v.number(), notes: v.optional(v.string()), requireConfirmation: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireOwnerManagerSession(ctx, args.sessionToken, args.userId);
    if (actor.companyId !== args.companyId || !hasOwnerOrManagerPermission(actor, "canCreateJobs")) throw new Error("Job creation permission required");
    if (args.selfAssign && (actor.role !== "owner" || args.type === "maintenance")) {
      throw new Error("Only owners can self-assign a cleaning");
    }
    if (args.customerChargeCents !== undefined && actor.role === "manager" && !actor.canManageSalesAndCommercial) throw new Error("Pricing permission required");
    if (args.customerChargeCents !== undefined && (!Number.isSafeInteger(args.customerChargeCents) || args.customerChargeCents < 0)) throw new Error("Invalid customer charge");
    if (!!args.propertyId === !!args.newProperty) throw new Error("Choose one location");
    let propertyId = args.propertyId;
    const mayManageProperty = hasOwnerOrManagerPermission(actor, "canManageClients");
    if (args.newProperty) {
      if (!mayManageProperty) throw new Error("Property management permission required");
      const address = args.newProperty.address.trim();
      if (!address) throw new Error("Address is required");
      propertyId = await ctx.db.insert("properties", {
        companyId: args.companyId, address, name: args.newProperty.name?.trim() || address,
        type: args.newProperty.type, amenities: [], active: true, managementStatus: "unmanaged",
        contactName: args.contact?.name?.trim() || undefined,
        contactPhone: args.contact?.phone?.trim() || undefined,
        contactEmail: args.contact?.email?.trim() || undefined,
      });
      await logAudit(ctx, { companyId: args.companyId, userId: actor._id, action: "create_property", entityType: "property", entityId: propertyId });
    } else {
      const property = await ctx.db.get(propertyId!);
      if (!property || property.companyId !== args.companyId || !property.active) throw new Error("Active property not found");
      if (args.updatePropertyContact) {
        if (!mayManageProperty) throw new Error("Property management permission required");
        await ctx.db.patch(property._id, { contactName: args.contact?.name?.trim() || undefined, contactPhone: args.contact?.phone?.trim() || undefined, contactEmail: args.contact?.email?.trim() || undefined });
        await logAudit(ctx, { companyId: args.companyId, userId: actor._id, action: "update_property", entityType: "property", entityId: property._id });
      }
    }
    // The property is the source of the job snapshot. Never replace an existing link.
    const client = args.client;
    if (client) {
      if (args.type === "maintenance") throw new Error("Cleaning client required");
      if (args.customerChargeCents !== undefined && args.customerChargeCents <= 0) throw new Error("Invalid base charge");
      const location = await ctx.db.get(propertyId!);
      if (!location || location.companyId !== actor.companyId || !location.active) throw new Error("Active property not found");
      if (client.kind === "linked") {
        if (location.clientRelationshipId !== client.id) throw new Error("Location client changed");
      } else {
        if (!mayManageProperty) throw new Error("Client management permission required");
        await requireSubscriptionOperation(ctx, actor.companyId, "new_operational_work");
        if (location.clientRelationshipId || (args.propertyId && (!client.confirmLocation || !await canLinkQuickLocation(ctx, location)))) {
          throw new Error("Location requires client review");
        }
      }
      if (client.kind === "create") {
        const email = client.email?.trim().toLowerCase() || undefined;
        if (!client.displayName.trim() || client.displayName.trim().length > 200 ||
            (email && (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) throw new Error("Invalid client details");
        if (email && await ctx.db.query("clientRelationships").withIndex("by_companyId_email", q =>
          q.eq("companyId", actor.companyId).eq("email", email)).first()) throw new Error("Client email already recorded");
        await createRelationshipForActor(ctx, actor, {
          originatingPropertyId: location._id, displayName: client.displayName, clientType: client.clientType, email, status: "active",
        });
      } else {
        const relationship = await ctx.db.get(client.id);
        if (!relationship || relationship.companyId !== actor.companyId || relationship.status !== "active") {
          throw new Error("Active client relationship required");
        }
        if (client.kind === "select") {
          await ctx.db.patch(location._id, { clientRelationshipId: relationship._id });
          await logAudit(ctx, { companyId: actor.companyId, userId: actor._id, action: "update_property", entityType: "property", entityId: location._id });
        }
      }
    }
    const contact = {
      name: args.contact?.name?.trim() || undefined,
      phone: args.contact?.phone?.trim() || undefined,
      email: args.contact?.email?.trim() || undefined,
    };
    const jobId = await createCanonicalJob(ctx, {
      companyId: args.companyId, userId: args.userId, sessionToken: args.sessionToken, propertyId: propertyId!,
      cleanerIds: args.cleanerIds, assignedTeamId: args.assignedTeamId, type: args.type,
      assignedManagerId: args.selfAssign ? actor._id : undefined,
      scheduledDate: args.scheduledDate, startTime: args.startTime, durationMinutes: args.durationMinutes,
      notes: args.notes, requireConfirmation: args.requireConfirmation,
      serviceContactSnapshot: Object.values(contact).some(Boolean) ? contact : undefined,
      customerChargeCents: undefined,
    });
    if (args.customerChargeCents !== undefined) {
      const job = await ctx.db.get(jobId);
      if (job?.clientRelationshipId && !job.commercialAccountId && args.customerChargeCents > 0) {
        const snapshot = checkedPriceSnapshot(args.customerChargeCents, []);
        const offerId = await ctx.db.insert("servicePriceOffers", { companyId: args.companyId, clientRelationshipId: job.clientRelationshipId, jobId, version: 1, source: "direct_quote", snapshot, status: "issued", createdByUserId: actor._id, createdAt: Date.now() });
        await ctx.db.patch(jobId, { customerPricingStatus: "awaiting_acceptance", customerPricingSource: "direct_quote", customerPricingRevision: 1, customerPriceOfferId: offerId });
      } else await ctx.db.patch(jobId, { customerChargeCents: args.customerChargeCents, customerPricingStatus: undefined, customerPricingSource: args.customerChargeCents > 0 ? "legacy_unknown" : undefined });
    }
    return jobId;
  },
});

export const update = mutation({
  returns: v.null(),
  args: {
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    jobId: v.id("jobs"),
    propertyId: v.optional(v.id("properties")),
    cleanerIds: v.optional(v.array(v.id("users"))),
    assignedTeamId: v.optional(v.id("teams")),
    clearAssignedTeam: v.optional(v.boolean()),
    type: v.optional(
      v.union(
        v.literal("standard"),
        v.literal("deep_clean"),
        v.literal("turnover"),
        v.literal("move_in_out"),
        v.literal("maintenance"),
        v.literal("post_construction"),
      ),
    ),
    expectedScheduleRevision: v.optional(v.number()),
    scheduledDate: v.optional(v.string()),
    startTime: v.optional(v.string()),
    durationMinutes: v.optional(v.number()),
    notes: v.optional(v.string()),
    assignedManagerId: v.optional(v.id("users")),
    clearAssignedManager: v.optional(v.boolean()),
    customerChargeCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerManagerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    if (!hasOwnerOrManagerPermission(owner, "canCreateJobs")) throw new Error("Job editing permission required");
    if (owner.role === "manager" && (args.cleanerIds !== undefined || args.assignedTeamId || args.clearAssignedTeam || args.assignedManagerId || args.clearAssignedManager) && !owner.canAssignCleaners) {
      throw new Error("Worker assignment permission required");
    }
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found");
    if (job.companyId !== owner.companyId) throw new Error("Not your company");
    await requireSharedJobAccepted(ctx, job);
    await requireSubscriptionOperation(ctx, job.companyId, "operational_configuration");
    if (args.customerChargeCents !== undefined) {
      throw new Error("Use the pricing workflow to change the customer charge");
    }

    if (args.propertyId && args.propertyId !== job.propertyId) await requireSafePropertyChange(ctx, job);
    const nextSchedule = { scheduledDate: args.scheduledDate ?? job.scheduledDate, startTime: args.startTime ?? job.startTime, durationMinutes: args.durationMinutes ?? job.durationMinutes };
    const scheduleSupplied = args.scheduledDate !== undefined || args.startTime !== undefined || args.durationMinutes !== undefined;
    if (scheduleSupplied) {
      assertSchedule(nextSchedule);
      // Equivalent retries are harmless; stale clients cannot overwrite a different newer schedule.
      if (!sameSchedule(job, nextSchedule) && args.expectedScheduleRevision !== undefined && args.expectedScheduleRevision !== (job.scheduleRevision ?? 0)) {
        throw new Error("Job schedule changed. Refresh before rescheduling.");
      }
    }
    await applyJobAssignmentChange(ctx, job, owner, {
      cleanerIds: args.cleanerIds, assignedTeamId: args.assignedTeamId,
      clearAssignedTeam: args.clearAssignedTeam, type: args.type,
    });

    const {
      jobId,
      userId: _uid,
      sessionToken: _sessionToken,
      expectedScheduleRevision: _expectedScheduleRevision,
      clearAssignedManager,
      clearAssignedTeam,
      cleanerIds: _cleanerIds,
      assignedTeamId: _assignedTeamId,
      ...updates
    } = args;
    // Remove undefined values
    const cleanUpdates: Record<string, any> = {};
    for (const [key, val] of Object.entries(updates)) {
      if (val !== undefined) cleanUpdates[key] = val;
    }
    // Explicitly clear assignedManagerId when requested
    if (clearAssignedManager) {
      cleanUpdates.assignedManagerId = undefined;
    }
    if (updates.propertyId && updates.propertyId !== job.propertyId) {
      const property = await ctx.db.get(updates.propertyId);
      if (!property || property.companyId !== owner.companyId) {
        throw new Error("Property not found");
      }
      cleanUpdates.clientRelationshipId = property.clientRelationshipId;
    }
    if (Object.keys(cleanUpdates).length === 0) return null;
    await ctx.db.patch(jobId, cleanUpdates);
    const updatedJob = await ctx.db.get(jobId);
    if (updatedJob) await notifyJobScheduleChange(ctx, job, updatedJob);
    if (updatedJob && !sameSchedule(job, updatedJob)) {
      if (job.residentialOccurrenceId) {
        const occurrence = await ctx.db.get(job.residentialOccurrenceId);
        if (!occurrence || occurrence.companyId !== job.companyId || occurrence.jobId !== job._id) throw new Error("Residential occurrence mismatch");
        await ctx.db.insert("residentialOccurrenceChanges", { companyId: job.companyId, occurrenceId: occurrence._id, jobId: job._id, before: scheduleWindow(job), after: scheduleWindow(updatedJob), changedBy: owner._id, changedAt: Date.now() });
      }
      const committedJob = await ctx.db.get(jobId);
      if (committedJob) await recordClientSchedulingEvent(ctx, committedJob, "service_rescheduled", job);
    }

    await logAudit(ctx, {
      companyId: owner.companyId,
      userId: owner._id,
      action: "update_job",
      entityType: "job",
      entityId: jobId,
    });
    return null;
  },
});

export const cancel = mutation({
  args: {
    jobId: v.id("jobs"),
    reason: cancelReasonValidator,
    notes: v.optional(v.string()),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireOwnerManagerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    if (!hasOwnerOrManagerPermission(actor, "canCreateJobs")) throw new Error("Job cancellation permission required");
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found");
    if (job.companyId !== actor.companyId) throw new Error("Access denied");
    await requireSharedJobAccepted(ctx, job);
    if (job.status === "cancelled") throw new Error("Job is already cancelled");
    if (job.status === "approved" || job.status === "submitted") {
      throw new Error("Completed jobs cannot be cancelled");
    }
    const notes = args.notes?.trim();
    if (args.reason === "other" && !notes)
      throw new Error("Notes are required when reason is Other");
    const cancelledAt = Date.now();
    let pauseHistory = job.pauseHistory;
    if (job.currentPauseStartedAt !== undefined) {
      pauseHistory = [...(job.pauseHistory ?? [])];
      const openPauseIndex = findOpenPauseIndex(pauseHistory);
      if (openPauseIndex < 0) throw new Error("Pause history is inconsistent");
      const openPause = pauseHistory[openPauseIndex];
      pauseHistory[openPauseIndex] = {
        ...openPause,
        resumedAt: cancelledAt,
        durationMs: Math.max(0, cancelledAt - openPause.pausedAt),
      };
    }

    await ctx.db.patch(args.jobId, {
      status: "cancelled",
      cancelledAt,
      cancelledBy: actor._id,
      cancelledByName: actor.name,
      cancelReason: args.reason,
      cancelNotes: notes,
      currentPauseStartedAt: undefined,
      pauseHistory,
    });

    if (job.residentialOccurrenceId) {
      const occurrence = await ctx.db.get(job.residentialOccurrenceId);
      if (!occurrence || occurrence.companyId !== job.companyId || occurrence.jobId !== job._id) throw new Error("Residential occurrence mismatch");
      await ctx.db.patch(occurrence._id, { status: "cancelled", cancelledAt });
    }
    const cancelledJob = await ctx.db.get(job._id);
    if (cancelledJob) await recordClientSchedulingEvent(ctx, cancelledJob, "service_cancelled");
    const recipientIds = new Set(await getJobRecipientUserIds(ctx, job));
    if (actor.role === "manager") {
      const companyUsers = await ctx.db
        .query("users")
        .withIndex("by_companyId", (q) => q.eq("companyId", job.companyId))
        .collect();
      for (const owner of companyUsers.filter((user) => user.role === "owner"))
        recipientIds.add(owner._id);
    }
    recipientIds.delete(actor._id);
    for (const recipientId of recipientIds) {
      const recipient = await ctx.db.get(recipientId);
      if (!recipient || recipient.companyId !== job.companyId || !await operationalWorkerAvailable(ctx, recipient)) continue;
      await createNotification(ctx, {
        companyId: job.companyId,
        userId: recipientId,
        type: "job_cancelled",
        title: "Job Cancelled",
        message: `A job scheduled for ${job.scheduledDate} has been cancelled by ${actor.name}`,
        relatedJobId: args.jobId,
      });
    }

    await logAudit(ctx, {
      companyId: actor.companyId,
      userId: actor._id,
      action: "cancel_job",
      entityType: "job",
      entityId: args.jobId,
      details: JSON.stringify({ reason: args.reason, notes, cancelledAt }),
    });
  },
});

export const acceptJob = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    await requireSubscriptionOperation(ctx, job.companyId, "new_operational_work");
    if (job.status !== "scheduled")
      throw new Error("Job cannot be accepted in current status");

    await ctx.db.patch(args.jobId, {
      status: "confirmed",
      acceptanceStatus: "accepted",
      acceptedAt: Date.now(),
      deniedAt: undefined,
      denyReason: undefined,
    });

    const owners = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", job.companyId))
      .collect();
    for (const owner of owners.filter((u) => u.role === "owner")) {
      await createNotification(ctx, {
        companyId: job.companyId,
        userId: owner._id,
        type: "job_accepted",
        title: "Job Accepted",
        message: `${user.name} accepted the job for ${job.scheduledDate}`,
        relatedJobId: args.jobId,
      });
    }

    await logAudit(ctx, {
      companyId: job.companyId,
      userId: user._id,
      action: "accept_job",
      entityType: "job",
      entityId: args.jobId,
    });
  },
});

export const denyJob = mutation({
  returns: v.union(v.null(), workerDeclineResult),
  args: {
    jobId: v.id("jobs"),
    reason: v.optional(v.string()),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    if (job.status !== "scheduled")
      throw new Error("Job cannot be denied in current status");

    const review = await requestWorkerDeclineReview(ctx, job, user, "decline", args.reason);
    if (review) return review;

    await ctx.db.patch(args.jobId, {
      status: "denied",
      acceptanceStatus: "denied",
      deniedAt: Date.now(),
      denyReason: args.reason,
      acceptedAt: undefined,
    });

    const owners = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", job.companyId))
      .collect();
    for (const owner of owners.filter((u) => u.role === "owner")) {
      await createNotification(ctx, {
        companyId: job.companyId,
        userId: owner._id,
        type: "job_denied",
        title: "Job Denied",
        message: `${user.name} denied the job for ${job.scheduledDate}${args.reason ? `: ${args.reason}` : ""}`,
        relatedJobId: args.jobId,
      });
    }

    await logAudit(ctx, {
      companyId: job.companyId,
      userId: user._id,
      action: "deny_job",
      entityType: "job",
      entityId: args.jobId,
      details: args.reason,
    });
    return null;
  },
});

/**
 * Cleaner cancels a job they previously accepted — allowed until work has started.
 * Resets the job so the owner can reassign.
 */
export const cleanerCancelJob = mutation({
  returns: v.union(v.null(), workerDeclineResult),
  args: {
    jobId: v.id("jobs"),
    reason: v.optional(v.string()),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);

    // Only allow cancellation before work has started
    if (
      job.status === "in_progress" ||
      job.status === "submitted" ||
      job.status === "approved"
    ) {
      throw new Error("Cannot cancel a job that has already started");
    }
    if (job.status === "cancelled" || job.status === "denied") {
      throw new Error("Job is already cancelled or denied");
    }

    const review = await requestWorkerDeclineReview(ctx, job, user, "cancellation", args.reason);
    if (review) return review;

    await ctx.db.patch(args.jobId, {
      status: "denied",
      acceptanceStatus: "denied",
      deniedAt: Date.now(),
      denyReason: args.reason ?? "Cleaner cancelled after accepting",
      acceptedAt: undefined,
      arrivedAt: undefined,
    });

    const owners = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", job.companyId))
      .collect();
    for (const owner of owners.filter((u) => u.role === "owner")) {
      await createNotification(ctx, {
        companyId: job.companyId,
        userId: owner._id,
        type: "job_denied",
        title: "Job Cancelled by Cleaner",
        message: `${user.name} cancelled the job for ${job.scheduledDate}${args.reason ? `: ${args.reason}` : ""}`,
        relatedJobId: args.jobId,
      });
    }

    await logAudit(ctx, {
      companyId: job.companyId,
      userId: user._id,
      action: "deny_job",
      entityType: "job",
      entityId: args.jobId,
      details: args.reason ?? "Cleaner cancelled after accepting",
    });
    return null;
  },
});

export const reassignJob = mutation({
  returns: v.null(),
  args: {
    jobId: v.id("jobs"),
    newCleanerId: v.id("users"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found");
    if (job.companyId !== owner.companyId) throw new Error("Not your company");
    await requireSharedJobAccepted(ctx, job);
    if (job.status === "cancelled")
      throw new Error("Cancelled jobs cannot be reassigned");

    // Legacy singleton replacement preserves the team and job lifecycle.
    await applyJobAssignmentChange(ctx, job, owner, { cleanerIds: [args.newCleanerId] }, "reassign_job");
    return null;
  },
});

export const arriveJob = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    await requireSubscriptionOperation(ctx, job.companyId, "new_operational_work");
    if (job.status !== "confirmed" && job.status !== "scheduled")
      throw new Error("Cannot mark arrived in current status");

    await ctx.db.patch(args.jobId, { arrivedAt: Date.now() });
  },
});

export const startJob = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    const subscriptionExecutionAdmission = await admitJobExecution(ctx, job, user._id, true);
    if (job.status !== "confirmed" && job.status !== "rework_requested")
      throw new Error("Job cannot be started in current status");

    // Form initialization is part of the same transaction as starting the job,
    // so every executor receives one canonical checklist without a partial state.
    await ensureJobExecutionForm(ctx, job, user._id);

    // Snapshot property inventory onto job as checklist
    const updates: Record<string, unknown> = {
      status: "in_progress",
      subscriptionExecutionAdmission,
      startedAt: Date.now(),
    };
    if (job.propertyId) {
      const property = await ctx.db.get(job.propertyId);
      if (property?.inventoryItems && property.inventoryItems.length > 0) {
        updates.inventoryChecklist = property.inventoryItems.map((item) => ({
          name: item.name,
          category: item.category,
          parLevel: item.parLevel,
          required: item.required,
        }));
      }
    }
    await ctx.db.patch(args.jobId, updates);

    const owners = await ctx.db
      .query("users")
      .withIndex("by_companyId", (q) => q.eq("companyId", job.companyId))
      .collect();
    for (const owner of owners.filter((u) => u.role === "owner")) {
      await createNotification(ctx, {
        companyId: job.companyId,
        userId: owner._id,
        type: "job_started",
        title: "Job Started",
        message: `${user.name} started the job for ${job.scheduledDate}`,
        relatedJobId: args.jobId,
      });
    }

    // ── Shared-job in_progress sync ──
    if (job.sharedFromJobId) {
      const sharedRecord = await ctx.db
        .query("sharedJobs")
        .withIndex("by_copiedJobId", (q) => q.eq("copiedJobId", args.jobId))
        .first();
      if (sharedRecord && sharedRecord.status === "accepted") {
        await ctx.db.patch(sharedRecord._id, { status: "in_progress" });
      }
    }
  },
});

export const pauseJob = mutation({
  args: {
    jobId: v.id("jobs"),
    reason: pauseReasonValidator,
    note: v.optional(v.string()),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    await requireExistingWork(ctx, job, user._id);
    if (job.status !== "in_progress")
      throw new Error("Only an in-progress job can be paused");
    if (job.timerStoppedAt !== undefined)
      throw new Error("This job timer was administratively closed");
    if (job.currentPauseStartedAt !== undefined)
      throw new Error("Job is already paused");
    const history = job.pauseHistory ?? [];
    if (history.length >= MAX_JOB_PAUSE_CYCLES)
      throw new Error("This job has reached the pause limit");
    const now = Date.now();
    const note = normalizePauseNote(args.reason, args.note);
    await ctx.db.patch(args.jobId, {
      currentPauseStartedAt: now,
      pauseHistory: [
        ...history,
        { pausedAt: now, reason: args.reason, note, pausedByUserId: user._id },
      ],
    });
    await logAudit(ctx, {
      companyId: job.companyId,
      userId: user._id,
      action: "pause_job",
      entityType: "job",
      entityId: args.jobId,
      details: args.reason,
    });
  },
});

export const resumeJob = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    const subscriptionExecutionAdmission = await admitJobExecution(ctx, job, user._id);
    if (job.status !== "in_progress")
      throw new Error("Only an in-progress job can be resumed");
    if (job.timerStoppedAt !== undefined)
      throw new Error("This job timer was administratively closed");
    if (job.currentPauseStartedAt === undefined)
      throw new Error("Job is not paused");
    const history = [...(job.pauseHistory ?? [])];
    const openIndex = findOpenPauseIndex(history);
    if (openIndex < 0) throw new Error("Pause history is inconsistent");
    const now = Date.now();
    history[openIndex] = {
      ...history[openIndex],
      resumedAt: now,
      durationMs: Math.max(0, now - history[openIndex].pausedAt),
      resumedByUserId: user._id,
    };
    await ctx.db.patch(args.jobId, {
      subscriptionExecutionAdmission,
      currentPauseStartedAt: undefined,
      pauseHistory: history,
    });
    await logAudit(ctx, {
      companyId: job.companyId,
      userId: user._id,
      action: "resume_job",
      entityType: "job",
      entityId: args.jobId,
    });
  },
});

export const completeJob = mutation({
  args: {
    jobId: v.id("jobs"),
    notes: v.optional(v.string()),
    performedWorkerIds: v.optional(v.array(v.id("users"))),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    return await submitJobExecution(ctx, {
      job,
      user,
      notes: args.notes,
      performedWorkerIds: args.performedWorkerIds,
    });
  },
});

/**
 * Set or update the planned cleaner pay amount on a job (owner-gated).
 * Can be set anytime once a cleaner is assigned.
 */
/**
 * Owner self-execution: start a job the owner is self-assigned to (via assignedManagerId).
 * Lighter-weight alternative to the cleaner startJob flow.
 */
export const ownerStartJob = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found");
    if (job.companyId !== owner.companyId) throw new Error("Not your company");
    await requireSharedJobAccepted(ctx, job);
    if (job.assignedManagerId !== owner._id)
      throw new Error("You are not self-assigned to this job");
    if (
      job.status !== "scheduled" &&
      job.status !== "confirmed" &&
      job.status !== "rework_requested"
    )
      throw new Error("Job cannot be started in current status");

    const subscriptionExecutionAdmission = await admitJobExecution(ctx, job, owner._id, true);
    await ctx.db.patch(args.jobId, {
      subscriptionExecutionAdmission,
      status: "in_progress",
      startedAt: Date.now(),
    });

    await logAudit(ctx, {
      companyId: owner.companyId,
      userId: owner._id,
      action: "owner_start_job",
      entityType: "job",
      entityId: args.jobId,
    });
  },
});

export const ownerPauseJob = mutation({
  args: {
    jobId: v.id("jobs"),
    reason: pauseReasonValidator,
    note: v.optional(v.string()),
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== owner.companyId)
      throw new Error("Job not found");
    await requireSharedJobAccepted(ctx, job);
    await requireExistingWork(ctx, job, owner._id);
    if (job.assignedManagerId !== owner._id)
      throw new Error("You are not self-assigned to this job");
    if (job.status !== "in_progress")
      throw new Error("Only an in-progress job can be paused");
    if (job.timerStoppedAt !== undefined)
      throw new Error("This job timer was administratively closed");
    if (job.currentPauseStartedAt !== undefined)
      throw new Error("Job is already paused");
    const history = job.pauseHistory ?? [];
    if (history.length >= MAX_JOB_PAUSE_CYCLES)
      throw new Error("This job has reached the pause limit");
    const now = Date.now();
    const note = normalizePauseNote(args.reason, args.note);
    await ctx.db.patch(args.jobId, {
      currentPauseStartedAt: now,
      pauseHistory: [
        ...history,
        { pausedAt: now, reason: args.reason, note, pausedByUserId: owner._id },
      ],
    });
    await logAudit(ctx, {
      companyId: job.companyId,
      userId: owner._id,
      action: "pause_job",
      entityType: "job",
      entityId: args.jobId,
      details: args.reason,
    });
  },
});

export const ownerResumeJob = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job || job.companyId !== owner.companyId)
      throw new Error("Job not found");
    await requireSharedJobAccepted(ctx, job);
    if (job.assignedManagerId !== owner._id)
      throw new Error("You are not self-assigned to this job");
    if (job.status !== "in_progress")
      throw new Error("Only an in-progress job can be resumed");
    if (job.timerStoppedAt !== undefined)
      throw new Error("This job timer was administratively closed");
    if (job.currentPauseStartedAt === undefined)
      throw new Error("Job is not paused");
    const history = [...(job.pauseHistory ?? [])];
    const openIndex = findOpenPauseIndex(history);
    if (openIndex < 0) throw new Error("Pause history is inconsistent");
    const now = Date.now();
    history[openIndex] = {
      ...history[openIndex],
      resumedAt: now,
      durationMs: Math.max(0, now - history[openIndex].pausedAt),
      resumedByUserId: owner._id,
    };
    const subscriptionExecutionAdmission = await admitJobExecution(ctx, job, owner._id);
    await ctx.db.patch(args.jobId, {
      subscriptionExecutionAdmission,
      currentPauseStartedAt: undefined,
      pauseHistory: history,
    });
    await logAudit(ctx, {
      companyId: job.companyId,
      userId: owner._id,
      action: "resume_job",
      entityType: "job",
      entityId: args.jobId,
    });
  },
});

/**
 * Owner self-execution: complete a job the owner is self-assigned to.
 * Skips the submit→approve cycle — directly marks as approved.
 */
export const ownerCompleteJob = mutation({
  args: {
    jobId: v.id("jobs"),
    notes: v.optional(v.string()),
    performedWorkerIds: v.optional(v.array(v.id("users"))),
    userId: v.id("users"),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found");
    if (job.companyId !== owner.companyId) throw new Error("Not your company");
    await requireSharedJobAccepted(ctx, job);
    await requireExistingWork(ctx, job, owner._id);
    if (job.assignedManagerId !== owner._id)
      throw new Error("You are not self-assigned to this job");
    if (job.status !== "in_progress") throw new Error("Job not in progress");
    if (job.timerStoppedAt !== undefined)
      throw new Error("This job timer was administratively closed");
    if (job.currentPauseStartedAt !== undefined)
      throw new Error("Resume the job before completing it");

    const evidence = await freezePerformedWorkers(ctx, job, owner, args.performedWorkerIds);
    await ctx.db.patch(args.jobId, {
      approvedExecutionSequence: evidence.sequence,
      status: "approved",
      completedAt: Date.now(),
      approvedAt: Date.now(),
      notes: args.notes
        ? `${job.notes ? job.notes + "\n" : ""}Owner completion: ${args.notes}`
        : job.notes,
    });

    if (job.recurringFinancialSource) await approveRecurringObligations(ctx, job.companyId, job._id);
    await scheduleApprovedReviewRequest(ctx, job._id);

    // Keep form status in sync if one exists
    const form = await ctx.db
      .query("forms")
      .withIndex("by_jobId", (q) => q.eq("jobId", args.jobId))
      .first();
    if (
      form &&
      (form.status === "in_progress" || form.status === "submitted")
    ) {
      await ctx.db.patch(form._id, {
        status: "approved",
        submittedAt: Date.now(),
      });
    }

    await logAudit(ctx, {
      companyId: owner.companyId,
      userId: owner._id,
      action: "owner_complete_job",
      entityType: "job",
      entityId: args.jobId,
    });
  },
});

/**
 * Owner self-execution: submit a house-check inspection on a self-assigned job.
 * Reuses the same managerInspections table but with owner-level auth.
 */
export const ownerSubmitInspection = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    jobId: v.id("jobs"),
    readinessScore: v.number(),
    severity: v.union(
      v.literal("none"),
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
      v.literal("critical"),
    ),
    notes: v.optional(v.string()),
    issues: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(
      ctx,
      args.sessionToken,
      args.userId,
    );
    const job = await ctx.db.get(args.jobId);
    if (!job) throw new Error("Job not found");
    if (job.companyId !== owner.companyId) throw new Error("Not your company");
    await requireSharedJobAccepted(ctx, job);
    await requireExistingWork(ctx, job);
    if (job.assignedManagerId !== owner._id)
      throw new Error("You are not self-assigned to this job");

    if (
      args.readinessScore < 1 ||
      args.readinessScore > 10 ||
      !Number.isInteger(args.readinessScore)
    ) {
      throw new Error("Readiness score must be an integer between 1 and 10");
    }
    if (job.activeQualityInspectionId) throw Error("Finish or withdraw the formal inspection first");

    const now = Date.now();
    const inspectionId = await ctx.db.insert("managerInspections", {
      jobId: args.jobId,
      companyId: owner.companyId,
      managerId: owner._id,
      readinessScore: args.readinessScore,
      severity: args.severity,
      notes: args.notes,
      issues: args.issues,
      createdAt: now,
    });

    if (args.severity !== "none" && job.propertyId) {
      await ctx.db.insert("redFlags", {
        companyId: owner.companyId,
        propertyId: job.propertyId,
        jobId: args.jobId,
        category: "inspection",
        severity: args.severity,
        note:
          args.notes && args.notes.trim()
            ? `Owner inspection: ${args.notes.trim()}`
            : `Owner inspection red flag (score ${args.readinessScore}/10)`,
        status: "open",
        inspectionId,
      });
    }

    await ctx.db.patch(args.jobId, { inspectionCycleOpen: false });

    await logAudit(ctx, {
      companyId: owner.companyId,
      userId: owner._id,
      action: "owner_inspection_submitted",
      entityType: "managerInspection",
      entityId: inspectionId,
      details: `Score: ${args.readinessScore}/10, Severity: ${args.severity}`,
    });

    return inspectionId;
  },
});

export const updatePlannedCleanerPay = mutation({
  args: {
    userId: v.id("users"),
    sessionToken: v.string(),
    jobId: v.id("jobs"),
    amountCents: v.number(),
  },
  handler: async (ctx, args) => {
    const owner = await requireOwnerSession(ctx, args.sessionToken, args.userId);
    const record = await ctx.db.get(args.jobId);
    if (!record || record.companyId !== owner.companyId) throw new Error("Access denied");
    return retireLegacyOutgoing();
  },
});

// ── Inventory checklist (Sprint 2, Batch 4) ─────────────────────────

/** Cleaner updates a single inventory checklist item by name. */
export const updateInventoryChecklistItem = mutation({
  args: {
    jobId: v.id("jobs"),
    userId: v.optional(v.id("users")),
    sessionToken: v.string(),
    itemName: v.string(),
    status: v.union(
      v.literal("ok"),
      v.literal("low"),
      v.literal("out"),
      v.literal("restocked"),
    ),
    reportedQty: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, job } = await requireAssignedJobExecutor(ctx, args.sessionToken, args.jobId, args.userId);
    await requireExistingWork(ctx, job, user._id);
    if (job.status !== "in_progress" && job.status !== "rework_requested")
      throw new Error("Job is not in progress");
    if (!job.inventoryChecklist)
      throw new Error("No inventory checklist on this job");

    const checklist = job.inventoryChecklist.map((item) => {
      if (item.name === args.itemName) {
        return {
          ...item,
          status: args.status,
          ...(args.reportedQty !== undefined
            ? { reportedQty: args.reportedQty }
            : {}),
          ...(args.note !== undefined ? { note: args.note } : {}),
        };
      }
      return item;
    });

    await ctx.db.patch(args.jobId, { inventoryChecklist: checklist });
  },
});

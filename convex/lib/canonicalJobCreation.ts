import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { hasOwnerOrManagerPermission } from "./auth";
import { requireActiveSubscription } from "./subscriptionGating";
import { assertTeamInCompany } from "./teams";
import { assertValidJobExecutionAssignees } from "./jobExecutionAuth";
import {
  normalizeWorkerIds,
  notifyInitialJobAssignment,
} from "./jobAssignments";
import { resolvePropertyConditionRequirement } from "./propertyConditionRequirements";
import {
  captureJobRequirements,
  type prepareJobRequirements,
} from "./executionRequirements";
import { logAudit } from "./helpers";
export type CanonicalJobCreation = {
  companyId: Id<"companies">;
  propertyId: Id<"properties">;
  cleanerIds: Id<"users">[];
  assignedTeamId?: Id<"teams">;
  assignedManagerId?: Id<"users">;
  type: Doc<"jobs">["type"];
  scheduledDate: string;
  startTime?: string;
  durationMinutes: number;
  notes?: string;
  requireConfirmation?: boolean;
  sourceProposalId?: Id<"proposals">;
  acceptedProposalAddOnSnapshots?: Doc<"jobs">["acceptedProposalAddOnSnapshots"];
  serviceContactSnapshot?: Doc<"jobs">["serviceContactSnapshot"];
  customerChargeCents?: number;
  requiredAddOnSnapshots?: Doc<"jobs">["requiredAddOnSnapshots"];
  residentialScheduleId?: Id<"residentialSchedules">;
  residentialOccurrenceId?: Id<"residentialOccurrences">;
  originalOccurrenceDate?: string;
  residentialEpochId?: Id<"residentialEpochs">;
  residentialSlot?: number;
  preparedRequirements?: Awaited<ReturnType<typeof prepareJobRequirements>>;
};

export async function createCanonicalJobForActor(
  ctx: MutationCtx,
  owner: Doc<"users">,
  args: CanonicalJobCreation,
) {
  if (!hasOwnerOrManagerPermission(owner, "canCreateJobs"))
    throw new Error("Job creation permission required");
  if (
    owner.role === "manager" &&
    (args.cleanerIds.length > 0 ||
      args.assignedTeamId ||
      args.assignedManagerId) &&
    !owner.canAssignCleaners
  )
    throw new Error("Worker assignment permission required");
  if (owner.companyId !== args.companyId) throw new Error("Not your company");
  await requireActiveSubscription(ctx, args.companyId);
  if (args.assignedTeamId) {
    await assertTeamInCompany(ctx, args.assignedTeamId, args.companyId, {
      requireActive: true,
    });
  }
  const cleanerIds = normalizeWorkerIds(args.cleanerIds);
  await assertValidJobExecutionAssignees(
    ctx,
    args.companyId,
    args.type,
    cleanerIds,
  );
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate) ||
    !Number.isInteger(args.durationMinutes) ||
    args.durationMinutes <= 0 ||
    (args.startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(args.startTime))
  )
    throw new Error("Invalid job schedule");
  if (
    args.customerChargeCents !== undefined &&
    (!Number.isSafeInteger(args.customerChargeCents) ||
      args.customerChargeCents < 0)
  )
    throw new Error("Invalid customer charge");
  const property = await ctx.db.get(args.propertyId);
  if (!property || property.companyId !== args.companyId)
    throw new Error("Property not found");
  const requiresPropertyConditionCheck =
    await resolvePropertyConditionRequirement(ctx, {
      companyId: args.companyId,
      propertyId: args.propertyId,
    });
  const jobId = await ctx.db.insert("jobs", {
    companyId: args.companyId,
    propertyId: args.propertyId,
    cleanerIds,
    assignmentRevision: 0,
    assignedTeamId: args.assignedTeamId,
    assignedManagerId: args.assignedManagerId,
    type: args.type,
    scheduledDate: args.scheduledDate,
    startTime: args.startTime,
    durationMinutes: args.durationMinutes,
    notes: args.notes,
    requiredAddOnSnapshots: args.requiredAddOnSnapshots,
    residentialScheduleId: args.residentialScheduleId,
    residentialOccurrenceId: args.residentialOccurrenceId,
    originalOccurrenceDate: args.originalOccurrenceDate,
    residentialEpochId: args.residentialEpochId, residentialSlot: args.residentialSlot,
    sourceProposalId: args.sourceProposalId,
    acceptedProposalAddOnSnapshots: args.acceptedProposalAddOnSnapshots,
    serviceContactSnapshot: args.serviceContactSnapshot,
    customerChargeCents: args.customerChargeCents,
    clientRelationshipId: property.clientRelationshipId,
    requiresPropertyConditionCheck,
    status: args.requireConfirmation === false ? "confirmed" : "scheduled",
    acceptanceStatus:
      args.requireConfirmation === false ? "accepted" : "pending",
    reworkCount: 0,
  });
  await captureJobRequirements(ctx, jobId, {
    actorId: owner._id,
    prepared: args.preparedRequirements,
  });
  await notifyInitialJobAssignment(ctx, (await ctx.db.get(jobId))!);
  await logAudit(ctx, {
    companyId: args.companyId,
    userId: owner._id,
    action: "create_job",
    entityType: "job",
    entityId: jobId,
  });
  return jobId;
}

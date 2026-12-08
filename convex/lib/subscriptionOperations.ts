import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { companySubscriptionEligibility } from "./subscriptionGating";
import { reliabilityEnforced } from "./subscriptionEligibility";
import { getJobRecipientUserIds } from "./teams";

export type SubscriptionOperation = "historical_read" | "security_maintenance" | "billing_recovery" |
  "existing_financial_settlement" | "existing_work_completion" | "new_operational_work" | "operational_configuration" | "public_operational_intake";
type Ctx = Pick<QueryCtx, "db">;
export const OPERATION_UNAVAILABLE = "This action is temporarily unavailable. Contact your service provider or account owner.";
export const WORK_REVIEW_REQUIRED = "Existing work requires verification before it can continue. Contact your account owner for review.";

/** New Phase 3 restrictions are inert in shadow mode; existing legacy guards remain independent. */
export async function restrictedOperations(ctx: Ctx, companyId: Id<"companies">) {
  if (!reliabilityEnforced()) return false;
  const company = await ctx.db.get(companyId);
  return !company || !(await companySubscriptionEligibility(ctx, company)).allowsOperations;
}
export async function requireSubscriptionOperation(ctx: Ctx, companyId: Id<"companies">, operation: SubscriptionOperation) {
  if (["historical_read", "security_maintenance", "billing_recovery"].includes(operation)) return;
  // Exceptions must go through evidence-specific helpers; this API never accepts a caller's boolean proof.
  if (await restrictedOperations(ctx, companyId)) throw new Error(OPERATION_UNAVAILABLE);
}
export async function restrictionBoundary(ctx: Ctx, companyId: Id<"companies">) {
  const company = await ctx.db.get(companyId);
  return company ? (await companySubscriptionEligibility(ctx, company)).restrictionAt : null;
}
export function matchesExecutionAdmission(job: Doc<"jobs">) {
  const proof = job.subscriptionExecutionAdmission;
  return !!proof && proof.assignmentRevision === (job.assignmentRevision ?? 0) && proof.scheduledDate === job.scheduledDate &&
    proof.jobType === job.type && proof.propertyId === job.propertyId && proof.managerId === job.assignedManagerId && proof.teamId === job.assignedTeamId;
}
export async function existingWorkDecision(ctx: Ctx, job: Doc<"jobs">) {
  if (!await restrictedOperations(ctx, job.companyId)) return { allowed: true, reason: "eligible" as const };
  const boundary = await restrictionBoundary(ctx, job.companyId);
  if (boundary === null) return { allowed: false, reason: "boundary_review" as const };
  const proof = job.subscriptionExecutionAdmission;
  const allowed = matchesExecutionAdmission(job) && !!proof && Math.floor(job._creationTime) <= proof.startedAt && proof.startedAt < boundary &&
    ["in_progress", "exception_review", "submitted", "rework_requested", "approved"].includes(job.status);
  return { allowed, reason: allowed ? "admitted_execution" as const : "execution_review" as const };
}
export async function requireExistingWork(ctx: Ctx, job: Doc<"jobs">, executorId?: Id<"users">) {
  const decision = await existingWorkDecision(ctx, job);
  if (!decision.allowed) throw new Error(WORK_REVIEW_REQUIRED);
  if (executorId && await restrictedOperations(ctx, job.companyId) && !job.subscriptionExecutionAdmission?.workerIds.includes(executorId))
    throw new Error(WORK_REVIEW_REQUIRED);
}
/** Called only after existing session, assignment and lifecycle authorization in the same write transaction. */
export async function admitJobExecution(ctx: MutationCtx, job: Doc<"jobs">, executorId: Id<"users">, starting = false) {
  if (await restrictedOperations(ctx, job.companyId)) {
    if (starting && job.status !== "rework_requested") throw new Error(OPERATION_UNAVAILABLE);
    await requireExistingWork(ctx, job, executorId);
    return job.subscriptionExecutionAdmission!;
  }
  if (matchesExecutionAdmission(job)) return job.subscriptionExecutionAdmission!;
  const workerIds = [...new Set([...(await getJobRecipientUserIds(ctx, job)), ...(job.assignedManagerId ? [job.assignedManagerId] : []), executorId])];
  return { startedAt: Date.now(), assignmentRevision: job.assignmentRevision ?? 0, scheduledDate: job.scheduledDate,
    jobType: job.type, propertyId: job.propertyId, managerId: job.assignedManagerId, teamId: job.assignedTeamId,
    workerIds, originSequence: (job.executionHistory?.length ?? 0) + 1 };
}
/** Approved execution predating restriction is durable evidence of a legitimate already-earned obligation. */
export async function requireJobFinancialSettlement(ctx: Ctx, job: Doc<"jobs">) {
  if (!await restrictedOperations(ctx, job.companyId)) return;
  if ((await existingWorkDecision(ctx, job)).allowed) return;
  const boundary = await restrictionBoundary(ctx, job.companyId);
  if (boundary !== null && job.status === "approved" && job.approvedAt !== undefined && job.approvedAt < boundary && job._creationTime < boundary) return;
  throw new Error(WORK_REVIEW_REQUIRED);
}

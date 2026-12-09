import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireOwnerManagerSession } from "./sessionAuth";
import { hasManagerPermission } from "./auth";
import { isUserAssignedToJob } from "./teams";
import { requireSharedJobAccepted } from "./sharedJobAuthorization";
import { requireExistingWork } from "./subscriptionOperations";

export async function authorizeQualityJob(
  ctx: QueryCtx | MutationCtx,
  sessionToken: string,
  jobId: Id<"jobs">,
  write = false,
) {
  const user = await requireOwnerManagerSession(ctx, sessionToken);
  const job = await ctx.db.get(jobId);
  if (!job || job.companyId !== user.companyId) throw Error("Access denied");
  await requireSharedJobAccepted(ctx, job);
  if (
    user.role === "manager" &&
    !hasManagerPermission(user, "canSeeAllJobs") &&
    job.assignedManagerId !== user._id &&
    !(await isUserAssignedToJob(ctx, job, user._id))
  )
    throw Error("Access denied");
  // Existing owner inspection writes are restricted to self-assigned managers.
  if (write && user.role === "owner" && job.assignedManagerId !== user._id)
    throw Error("Assigned inspector required");
  if (write) await requireExistingWork(ctx, job);
  return { user, job };
}
export function requireQualityEligibility(job: Doc<"jobs">) {
  if (job.status !== "submitted" && job.status !== "approved")
    throw Error("quality.errors.ineligible");
}
export async function authorizeQualityInspection(
  ctx: QueryCtx | MutationCtx,
  sessionToken: string,
  inspectionId: Id<"managerInspections">,
  write = false,
) {
  const inspection = await ctx.db.get(inspectionId);
  if (!inspection || inspection.kind !== "formal" || !inspection.formal)
    throw Error("Inspection not found");
  const access = await authorizeQualityJob(
    ctx,
    sessionToken,
    inspection.jobId,
    write,
  );
  if (inspection.companyId !== access.user.companyId)
    throw Error("Access denied");
  return { ...access, inspection, formal: inspection.formal };
}

import {
  invitationOperationReadiness,
  freshCompanyActivation,
} from "./reviewInvitationOperations";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import {
  reviewCompanyEligible,
  serviceReviewEligible,
} from "./serviceReviewEligibility";
import { DAY, COOLDOWN } from "./reviewRequestModel";
type Ctx = QueryCtx | MutationCtx;
export const normalizedEmail = (s: string) => s.trim().toLowerCase();
export async function invitationAudience(
  ctx: Ctx,
  companyId: Id<"companies">,
  relationshipId: Id<"clientRelationships">,
  jobId?: Id<"jobs">,
) {
  const company = await ctx.db.get(companyId),
    relationship = await ctx.db.get(relationshipId);
  if (
    !company ||
    !relationship ||
    relationship.companyId !== companyId ||
    relationship.status !== "active" ||
    !(await reviewCompanyEligible(ctx, company))
  )
    return null;
  // Collection availability is an explicit owner stop switch, even for portal invitations.
  const link = await ctx.db
    .query("companyReviewLinks")
    .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
    .unique();
  if (!link?.enabled) return null;
  let client: Doc<"clientUsers"> | null = null;
  if (relationship.clientUserId) {
    client = await ctx.db.get(relationship.clientUserId);
    if (!client || client.status !== "active" || !client.passwordHash)
      return null;
  }
  const email = normalizedEmail(client?.email ?? relationship.email ?? "");
  if (
    !/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email) ||
    email.length > 254
  )
    return null;
  // Ambiguous linked contact identity fails closed; no requester/property snapshots.
  if (
    client &&
    relationship.email &&
    normalizedEmail(relationship.email) !== email
  )
    return null;
  let destination = "/c/review/" + link.publicId;
  if (jobId) {
    const job = await ctx.db.get(jobId);
    if (
      !job ||
      job.companyId !== companyId ||
      job.clientRelationshipId !== relationshipId ||
      !client ||
      !(await serviceReviewEligible(ctx, job, client))
    )
      return null;
    const review = await ctx.db
      .query("clientFeedback")
      .withIndex("by_job_reviewer", (q) =>
        q.eq("jobId", jobId).eq("authenticatedClientUserId", client!._id),
      )
      .unique();
    if (review) return null;
    destination = "/client/services?reviewJob=" + encodeURIComponent(jobId);
  }
  return {
    email,
    clientUserId: client?._id,
    companyName: company.name,
    destination,
    language: client?.language === "es" ? ("es" as const) : ("en" as const),
  };
}
export async function scheduleApprovedReviewRequest(
  ctx: MutationCtx,
  jobId: Id<"jobs">,
) {
  const job = await ctx.db.get(jobId);
  if (
    !job?.clientRelationshipId ||
    job.status !== "approved" ||
    !Number.isFinite(job.approvedAt)
  )
    return;
  const settings = await ctx.db
    .query("reviewRequestSettings")
    .withIndex("by_company", (q) => q.eq("companyId", job.companyId))
    .unique();
  if (!settings?.enabled || job.approvedAt! < settings.enabledAt) return;
  const audience = await invitationAudience(
    ctx,
    job.companyId,
    job.clientRelationshipId,
    job._id,
  );
  if (!audience) return;
  if (
    await ctx.db
      .query("reviewRequests")
      .withIndex("by_company_job", (q) =>
        q.eq("companyId", job.companyId).eq("jobId", job._id),
      )
      .first()
  )
    return;
  const sameClient = await ctx.db
    .query("reviewRequests")
    .withIndex("by_company_client_source", (q) =>
      q
        .eq("companyId", job.companyId)
        .eq("clientUserId", audience.clientUserId)
        .eq("source", "automatic"),
    )
    .order("desc")
    .first();
  const sameEmail = await ctx.db
    .query("reviewRequests")
    .withIndex("by_company_email_source", (q) =>
      q
        .eq("companyId", job.companyId)
        .eq("recipientEmail", audience.email)
        .eq("source", "automatic"),
    )
    .order("desc")
    .first();
  // Reserve across relationships and occurrences, even for cancelled/blocked rows.
  if (
    [sameClient, sameEmail].some(
      (r) => r && Date.now() - r.requestedAt < COOLDOWN,
    )
  )
    return;
  if (settings.deliveryActivation) {
    const op = await invitationOperationReadiness(
      ctx,
      job.companyId,
      audience.email,
    );
    if (
      op.reason ||
      !op.operation ||
      !freshCompanyActivation(op.operation, settings) ||
      job.approvedAt! <
        Math.max(op.operation.cutoff, settings.activatedAt ?? Infinity)
    )
      return;
    const p = await ctx.db
      .query("reviewInvitationPreferences")
      .withIndex("by_company_email", (q) =>
        q.eq("companyId", job.companyId).eq("email", audience.email),
      )
      .unique();
    if (!p?.granted || p.clientUserId !== audience.clientUserId) return;
  }
  await insertRequest(ctx, {
    companyId: job.companyId,
    clientRelationshipId: job.clientRelationshipId,
    jobId: job._id,
    key: "job:" + job._id,
    source: "automatic",
    generation: settings.generation,
    deliveryActivation: settings.deliveryActivation,
    operationalEpoch: settings.deliveryActivation
      ? settings.operationalEpoch
      : undefined,
    scheduledAt: Math.max(
      Date.now(),
      job.approvedAt! + (settings.delayHours * DAY) / 24,
    ),
    ...audience,
  });
}
type NewRequest = Pick<
  Doc<"reviewRequests">,
  | "companyId"
  | "clientRelationshipId"
  | "jobId"
  | "key"
  | "source"
  | "generation"
  | "deliveryActivation"
  | "operationalEpoch"
  | "scheduledAt"
  | "destination"
  | "companyName"
  | "language"
  | "clientUserId"
> & { email: string };
export async function insertRequest(ctx: MutationCtx, input: NewRequest) {
  const { email, ...fields } = input;
  const now = Date.now();
  const preference = input.deliveryActivation
    ? await ctx.db
        .query("reviewInvitationPreferences")
        .withIndex("by_company_email", (q) =>
          q.eq("companyId", input.companyId).eq("email", email),
        )
        .unique()
    : null;
  const id = await ctx.db.insert("reviewRequests", {
    permissionRevision: preference?.granted ? preference.revision : undefined,
    ...fields,
    recipientEmail: email,
    requestedAt: now,
    updatedAt: now,
    status: "scheduled",
    providerIdempotencyKey: "pending",
  });
  await ctx.db.patch(id, {
    providerIdempotencyKey: "scrub-review-request/" + id,
  });
  await ctx.scheduler.runAt(
    input.scheduledAt,
    internal.reviewRequests.dispatch,
    { requestId: id },
  );
  return id;
}
export async function linkCompletedReview(
  ctx: MutationCtx,
  job: Doc<"jobs">,
  clientUserId: Id<"clientUsers">,
  feedbackId: Id<"clientFeedback">,
) {
  const row = await ctx.db
    .query("reviewRequests")
    .withIndex("by_company_job", (q) =>
      q.eq("companyId", job.companyId).eq("jobId", job._id),
    )
    .unique();
  if (
    row &&
    row.clientUserId === clientUserId &&
    row.clientRelationshipId === job.clientRelationshipId
  )
    await ctx.db.patch(row._id, {
      feedbackId,
      completedAt: Date.now(),
      updatedAt: Date.now(),
      cancelRequested: true,
      ...(["scheduled", "claimed", "failed", "unknown"].includes(row.status) &&
      !row.inFlightAt
        ? { status: "cancelled" as const, failureReason: "already_reviewed" }
        : {}),
    });
}

import { invitationBusinessReplyTo } from "./reviewInvitationReplyTo";
import {
  invitationOperationReadiness,
  freshCompanyActivation,
} from "./reviewInvitationOperations";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { invitationAudience } from "./reviewRequestEligibility";
export async function invitationSendEligibility(
  ctx: MutationCtx | QueryCtx,
  r: Doc<"reviewRequests">,
) {
  const s = await ctx.db
    .query("reviewRequestSettings")
    .withIndex("by_company", (q) => q.eq("companyId", r.companyId))
    .unique();
  const op = await invitationOperationReadiness(
    ctx,
    r.companyId,
    r.recipientEmail,
  );
  if (op.reason || !op.operation)
    return op.reason ?? "operational_activation_required";
  if (
    !freshCompanyActivation(op.operation, s) ||
    r.operationalEpoch !== op.operation.epoch ||
    r.requestedAt < op.operation.cutoff
  )
    return "old_operational_activation";
  if (r.source === "automatic") {
    const job = r.jobId ? await ctx.db.get(r.jobId) : null;
    if (
      !job?.approvedAt ||
      job.approvedAt <
        Math.max(
          op.operation.cutoff,
          s?.activatedAt ?? Infinity,
          s?.enabledAt ?? Infinity,
        )
    )
      return "historical_approval";
  }
  if (
    !r.deliveryActivation ||
    s?.deliveryActivation !== r.deliveryActivation ||
    r.requestedAt < (s.activatedAt ?? Infinity)
  )
    return "old_activation";
  const replyTo = await invitationBusinessReplyTo(ctx, r.companyId);
  if (!replyTo || s?.reviewReplyTo !== replyTo)
    return "business_reply_to_required";
  if (r.cancelRequested || r.completedAt) return "cancelled_or_reviewed";
  if (r.source === "automatic" && (!s.enabled || r.generation !== s.generation))
    return "automation_disabled";
  const a = await invitationAudience(
    ctx,
    r.companyId,
    r.clientRelationshipId,
    r.jobId,
  );
  if (
    !a ||
    a.email !== r.recipientEmail ||
    a.clientUserId !== r.clientUserId ||
    a.companyName !== r.companyName ||
    a.destination !== r.destination
  )
    return "recipient_or_service_changed";
  const pref = await ctx.db
    .query("reviewInvitationPreferences")
    .withIndex("by_company_email", (q) =>
      q.eq("companyId", r.companyId).eq("email", r.recipientEmail),
    )
    .unique();
  if (
    !pref?.granted ||
    !r.permissionRevision ||
    pref.revision !== r.permissionRevision ||
    pref.version !== "review-invitations-v1" ||
    !r.clientUserId ||
    pref.clientUserId !== r.clientUserId
  )
    return "permission_required";
  const suppressed = await ctx.db
    .query("reviewInvitationSuppressions")
    .withIndex("by_email", (q) => q.eq("email", r.recipientEmail))
    .first();
  if (suppressed) return "provider_suppressed";
  return null;
}

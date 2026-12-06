import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { invitationAudience } from "./reviewRequestEligibility";
export async function invitationSendEligibility(
  ctx: MutationCtx,
  r: Doc<"reviewRequests">,
) {
  const s = await ctx.db
    .query("reviewRequestSettings")
    .withIndex("by_company", (q) => q.eq("companyId", r.companyId))
    .unique();
  if (
    !r.deliveryActivation ||
    s?.deliveryActivation !== r.deliveryActivation ||
    r.requestedAt < (s.activatedAt ?? Infinity)
  )
    return "old_activation";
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

import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { invitationSenderConfig } from "./reviewInvitationSender";
export const OPERATION_KEY = "review-invitations-v1";
export async function currentInvitationOperation(ctx: Pick<QueryCtx, "db">) {
  return ctx.db
    .query("reviewInvitationOperations")
    .withIndex("by_key_cutoff", (q) => q.eq("key", OPERATION_KEY))
    .order("desc")
    .first();
}
export function operationRestriction(
  op: Doc<"reviewInvitationOperations"> | null,
  companyId: Id<"companies">,
  email?: string,
) {
  if (
    !op ||
    op.mode === "disabled" ||
    !Number.isSafeInteger(op.cutoff) ||
    op.cutoff <= 0 ||
    op.cutoff > Date.now() ||
    !/^[a-f0-9]{32}$/.test(op.epoch)
  )
    return "operational_activation_required";
  if (op.mode === "general")
    return op.generalAvailabilityConfirmed === true &&
      !op.pilotCompanyId &&
      !op.pilotEmail
      ? null
      : "operational_activation_required";
  if (
    op.mode !== "pilot" ||
    !op.pilotCompanyId ||
    !op.pilotEmail ||
    /[\x00-\x1f\x7f]/.test(op.pilotEmail) ||
    op.pilotEmail !== op.pilotEmail.trim().toLowerCase() ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(op.pilotEmail) ||
    op.pilotEmail.length > 254
  )
    return "pilot_configuration_required";
  if (op.pilotCompanyId !== companyId) return "pilot_company_not_authorized";
  if (email !== undefined && email.trim().toLowerCase() !== op.pilotEmail)
    return "pilot_recipient_not_authorized";
  return null;
}
export async function invitationOperationReadiness(
  ctx: Pick<QueryCtx, "db">,
  companyId: Id<"companies">,
  email?: string,
) {
  const operation = await currentInvitationOperation(ctx);
  let reason = operationRestriction(operation, companyId, email);
  if (!reason) {
    try {
      invitationSenderConfig();
    } catch {
      reason = "sender_setup_required";
    }
  }
  return { operation, reason };
}
export function freshCompanyActivation(
  op: Doc<"reviewInvitationOperations">,
  settings: Doc<"reviewRequestSettings"> | null,
) {
  return (
    !!settings?.deliveryActivation &&
    settings.operationalEpoch === op.epoch &&
    Number.isFinite(settings.activatedAt) &&
    (settings.activatedAt ?? 0) >= op.cutoff
  );
}

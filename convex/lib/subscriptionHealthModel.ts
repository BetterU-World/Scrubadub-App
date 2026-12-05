import { v, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
export const counts = v.record(v.string(), v.number());
export type Counts = Record<string, number>;
export const time = v.union(v.number(), v.null());
export const text = v.union(v.string(), v.null());
export const auth = { userId: v.id("users"), sessionToken: v.string() };
export const mode = v.object({
  enforced: v.boolean(),
  reconciliationEnabled: v.boolean(),
  noticesEnabled: v.boolean(),
  externalSideEffectsDisabled: v.boolean(),
});
export const companyHealth = v.object({
  id: v.id("companies"),
  name: v.string(),
  relevant: v.boolean(),
  qa: v.boolean(),
  measuredAt: v.number(),
  rawStatus: text,
  identity: text,
  state: v.union(
    v.literal("full"),
    v.literal("grace"),
    v.literal("restricted"),
    v.literal("unresolved"),
  ),
  reason: v.string(),
  source: v.string(),
  enforced: v.boolean(),
  canonicalAllowsOperations: v.boolean(),
  effectiveAllowsOperations: v.boolean(),
  workspaceAccessAllowed: v.boolean(),
  trialEndsAt: time,
  graceExpiresAt: time,
  restrictionAt: time,
  scheduledEnd: time,
  recordedReconciliationAt: time,
  retainedKinds: v.array(v.string()),
  concerns: v.array(v.string()),
});
export type CompanyHealth = Infer<typeof companyHealth>;
export const checkoutDiagnostic = v.object({
  id: v.id("subscriptionCheckoutAttempts"),
  status: v.string(),
  plan: v.string(),
  createdAt: v.number(),
  leaseUntil: v.number(),
  providerExpiresAt: time,
  requestStartedAt: time,
  consentVerifiedAt: time,
  sessionRef: text,
  issue: text,
});
export function checkoutIssue(
  row: Doc<"subscriptionCheckoutAttempts">,
  now: number,
): string | null {
  if (row.status === "unknown") return "unknown_provider_outcome";
  if (["reserved", "creating"].includes(row.status) && row.leaseUntil <= now)
    return "expired_lease_requires_verification";
  if (
    row.status === "open" &&
    (!row.sessionId ||
      !row.customerId ||
      row.providerExpiresAt === undefined ||
      row.providerExpiresAt <= now)
  )
    return "open_session_requires_verification";
  if (
    row.status === "completed" &&
    (!row.subscriptionId || row.consentVerifiedAt === undefined)
  )
    return "completion_evidence_requires_verification";
  return null;
}
export const redacted = (id?: string) => (id ? "…" + id.slice(-6) : null);
export function checkoutView(
  row: Doc<"subscriptionCheckoutAttempts">,
  now: number,
) {
  return {
    id: row._id,
    status: row.status,
    plan: row.plan,
    createdAt: row.createdAt,
    leaseUntil: row.leaseUntil,
    providerExpiresAt: row.providerExpiresAt ?? null,
    requestStartedAt:
      row.requestStartedAt ?? row.customerRequestStartedAt ?? null,
    consentVerifiedAt: row.consentVerifiedAt ?? null,
    sessionRef: redacted(row.sessionId),
    issue: checkoutIssue(row, now),
  };
}
export function add(target: Counts, key: string, amount = 1) {
  target[key] = (target[key] ?? 0) + amount;
}
export function companyCounts(row: CompanyHealth): Counts {
  const result: Counts = { companiesExamined: 1 };
  if (row.qa) add(result, "markedQa");
  if (!row.relevant) {
    add(result, "withoutSubscriptionRecords");
    return result;
  }
  add(result, "relevantCompanies");
  const bucket =
    row.source === "complimentary"
      ? "complimentary"
      : row.state === "full"
        ? row.rawStatus === "trialing"
          ? "trialing"
          : "active"
        : row.state;
  add(result, bucket);
  if (row.identity === "verified" && row.rawStatus === "canceled")
    add(result, "verifiedCanceledRaw");
  if (
    row.state === "grace" &&
    row.graceExpiresAt !== null &&
    row.graceExpiresAt - row.measuredAt <= 86400000
  )
    add(result, "approachingGrace");
  if (
    row.scheduledEnd !== null &&
    row.scheduledEnd > row.measuredAt &&
    row.identity === "verified"
  ) {
    add(result, "scheduledCancellation");
  }
  const expirationDates = [
    row.identity === "verified" ? row.scheduledEnd : null,
    row.state === "full" &&
    row.source === "stripe" &&
    row.rawStatus === "trialing"
      ? row.trialEndsAt
      : null,
  ];
  if (
    expirationDates.some(
      (at) =>
        at !== null &&
        at > row.measuredAt &&
        at - row.measuredAt <= 7 * 86400000,
    )
  )
    add(result, "expirationWithin7d");
  if (!row.canonicalAllowsOperations && row.retainedKinds.length)
    add(result, "projectedInactiveWithRetainedRecords");
  if (row.enforced && !row.canonicalAllowsOperations)
    add(result, "strictRestrictionsNow");
  if (!row.effectiveAllowsOperations) add(result, "effectiveWriteUnavailable");
  if (row.identity === "conflict") add(result, "identityConflicts");
  if (row.concerns.length) add(result, "reconciliationConcerns");
  return result;
}
export function noticeIssue(row: Doc<"subscriptionNotices">, now: number) {
  return (
    ["failed", "rejected", "unknown", "missed"].includes(row.status) ||
    (row.status === "claimed" && (row.leaseUntil ?? 0) <= now) ||
    (row.status === "pending" && row.expiresAt <= now)
  );
}

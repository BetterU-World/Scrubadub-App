import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { getStaffSessionToken } from "@/hooks/useAuth";
import { createContext, useContext } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
const WorkspaceRestriction = createContext({ restricted: false, refreshKey: 0 });
export const WorkspaceRestrictionProvider = WorkspaceRestriction.Provider;
export const useWorkspaceRestriction = () => useContext(WorkspaceRestriction);
export function RestrictedWorkspaceNotice() {
  const { restricted } = useWorkspaceRestriction(); const { user } = useAuth(); const { t } = useTranslation();
  if (!restricted) return null;
  return <aside role="status" className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
    <p className="font-semibold">{t("restrictedWorkspace.title")}</p>
    <p className="mt-1">{t("restrictedWorkspace.body")}</p>
    {user?.role === "owner" && <Link href="/billing/recovery" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-primary-700 px-4 font-medium text-white">{t("restrictedWorkspace.billing")}</Link>}
  </aside>;
}
export function RestrictedOperationPage() {
  const { t } = useTranslation(); return <section className="card" role="status"><h1 className="text-xl font-semibold">{t("restrictedWorkspace.actionTitle")}</h1><p className="my-3 text-sm">{t("restrictedWorkspace.actionBody")}</p><Link href="/jobs" className="btn-secondary min-h-11 inline-flex items-center">{t("restrictedWorkspace.history")}</Link></section>;
}
export function blocksRestrictedRoute(path: string) {
  return /^(\/jobs\/(new|quick)$|\/jobs\/[^/]+\/edit$|\/properties\/new$|\/properties\/[^/]+\/edit$|\/availability$)/.test(path);
}

export function ExistingWorkReview({ jobId, required }: { jobId: Id<"jobs">; required: boolean }) {
  const { user } = useAuth(); const { restricted, refreshKey } = useWorkspaceRestriction(); const { t } = useTranslation();
  const sessionToken = getStaffSessionToken();
  const ownerReview = user?.role === "owner" && (required || restricted);
  const review = useQuery(api.subscriptionOperationChecks.reviewExistingWork, ownerReview && sessionToken ? { jobId, userId: user._id, sessionToken, refreshKey } : "skip");
  if (!required && !ownerReview) return null;
  const key = !review ? "checking" : review.reason === "admitted_execution" ? "verified" : review.reason === "boundary_review" ? "boundary" : review.reason === "execution_review" ? "history" : "available";
  return <aside role="status" aria-live="polite" className="my-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
    {ownerReview ? <><h2 className="font-semibold">{t(`subscriptionGuidance.work.${key}.title`)}</h2><p className="mt-2">{t(`subscriptionGuidance.work.${key}.body`)}</p>{review && !review.allowed && <a href="mailto:scrubadubsolutionsllc@gmail.com" className="mt-2 inline-flex min-h-11 items-center underline">{t("billingRecovery.support")}</a>}</> : <p>{t("restrictedWorkspace.review")}</p>}
  </aside>;
}

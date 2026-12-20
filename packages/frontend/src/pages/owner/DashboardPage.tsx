import {Link} from "wouter";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import {useTranslation} from "react-i18next";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { OwnerGettingStarted } from "@/components/owner/OwnerOnboarding";
import { OwnerDashboardPresentation } from "@/features/owner-dashboard/OwnerDashboardPresentation";
import { adaptProductionOwnerDashboard } from "@/features/owner-dashboard/ownerDashboardAdapter";

export function DashboardPage() {
  const { user } = useAuth();
  const { restricted } = useWorkspaceRestriction();
  const {t}=useTranslation();
  const stats = useQuery(
    api.queries.dashboard.getStats,
    user?.companyId ? { companyId: user.companyId, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  if (!user) return <PageLoader />;

  const model = adaptProductionOwnerDashboard({
    firstName: user.name.split(" ")[0],
    companyName: user.companyName,
    stats,
  });

  return (
    <>
      {!!stats?.exceptionReviewCount&&<section className="card mb-4"><h2 className="font-semibold">{t("exceptions.reviewQueue",{count:stats.exceptionReviewCount})}</h2>{stats.exceptionReviewJobs.map(job=><Link className="block min-h-11 py-2 underline" key={job._id} href={`/jobs/${job._id}`}>{job.scheduledDate} · {t("exceptions.visitEnded")}</Link>)}</section>}
    <OwnerDashboardPresentation
      model={model}
      interactionMode="production"
      canSchedule={!restricted}
      gettingStarted={<OwnerGettingStarted surface="dashboard" />}
    /></>
  );
}

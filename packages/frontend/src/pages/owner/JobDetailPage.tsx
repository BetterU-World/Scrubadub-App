import {JobTaskExceptions} from "@/components/checklists/TaskExceptions";
import { QualityInspectionPanel } from "@/components/checklists/QualityInspectionPanel";
import {TaskContributions} from "@/components/checklists/TaskContributions";
import { ReferencePhotos } from "@/components/checklists/ReferencePhotos";
import { JobRequirementsPanel } from "@/components/checklists/JobRequirementsPanel";
import { ExistingWorkReview, useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { AssignmentSummary } from "@/components/AssignmentSummary";
import { SharedWorkNotice } from "@/components/SharedWorkNotice";
import { WorkerDeclineReviews } from "@/components/WorkerDeclineReviews";
import { JobCompensation } from "@/components/payments/JobCompensation";
import { compensationError } from "@/components/payments/compensationErrors";
import { usePerformedWorkers, PerformedWorkerPicker } from "@/components/payments/PerformedWorkerPicker";
import { LegacyOutgoingNotice } from "@/components/payments/LegacyOutgoingNotice";
import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useHistoryState } from "wouter/use-browser-location";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { toFriendlyMessage } from "@/lib/friendlyError";
import { requireUserId } from "@/lib/requireUserId";
import { OwnerGuideLink } from "@/components/owner/OwnerGuideLink";
import { OwnerFirstWinNextAction } from "@/components/owner/OwnerOnboarding";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader, LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CancelJobDialog } from "@/components/CancelJobDialog";
import { useParams, Link, useSearch } from "wouter";
import { JobTimeline } from "@/components/JobTimeline";
import { JobInvoiceBillingPanel } from "@/components/owner/JobInvoiceBillingPanel";
import { ResidentialInvoicePanel } from "@/components/owner/ResidentialInvoicePanel";
import { ServicePricingPanel } from "@/components/owner/ServicePricingPanel";
import { JobTimingPanel } from "@/components/JobTimingPanel";
import { AddOnSnapshotList } from "@/components/AddOnSnapshotList";
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Flag,
  Pencil,
  XCircle,
  CheckCircle,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Share2,
  Package,
  AlertTriangle,
  CreditCard,
  ImagePlus,
  Play,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { getPartnerResponseStatus } from "@/lib/partnerJobStatus";
import { PartnerCompensation } from "@/components/payments/PartnerCompensation";
import {
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
} from "../../../../../convex/lib/constants";

export function JobDetailPage() {
  const invoiceReturn = new URLSearchParams(useSearch()).get("invoiceReturn") === "1";
  const { refreshKey } = useWorkspaceRestriction();
  const params = useParams<{ id: string }>();
  const roster = usePerformedWorkers(params.id as Id<"jobs">);
  const { user, sessionToken } = useAuth();
  const { t } = useTranslation();
  const job = useQuery(api.queries.jobs.get,
    user ? { refreshKey, jobId: params.id as Id<"jobs">, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );
  const entry = useHistoryState<{ ownerFirstWin?: string; ownerId?: string } | null>();
  const detail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (job?._id && entry?.ownerFirstWin === "schedule" && entry.ownerId === user?._id) {
      // Mobile uses document scrolling and may still be at the bottom of the form.
      detail.current?.focus({ preventScroll: true });
      detail.current?.scrollIntoView?.({ block: "start" });
    }
  }, [job?._id, entry?.ownerFirstWin, entry?.ownerId, user?._id]);

  const formItems = useQuery(
    api.queries.forms.getItems,
    job?.form && user ? { formId: job.form._id, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const cancelJob = useMutation(api.mutations.jobs.cancel);
  const approveForm = useMutation(api.mutations.forms.approve);
  const requestFormRework = useMutation(api.mutations.forms.requestRework);
  const reassignJob = useMutation(api.mutations.jobs.reassignJob);
  const shareJobMut = useMutation(api.mutations.partners.shareJob);

  const cleaners = useQuery(
    api.queries.employees.getCleaners,
    user?.companyId && sessionToken ? { companyId: user.companyId, userId: user._id, sessionToken } : "skip"
  );
  const cleanerAvailability = useQuery(
    api.queries.availability.listCleanersWithAvailability,
    user && job?.scheduledDate
      ? { userId: user._id, sessionToken: getStaffSessionToken(), date: job.scheduledDate }
      : "skip"
  );
  const connections = useQuery(
    api.queries.partners.listConnections,
    user && sessionToken ? { userId: user._id, sessionToken } : "skip"
  );
  const sharedStatus = useQuery(
    api.queries.partners.getSharedJobStatus,
    user && sessionToken && job
      ? { jobId: params.id as Id<"jobs">, userId: user._id, sessionToken }
      : "skip"
  );
  const incomingShared = useQuery(
    api.queries.partners.getIncomingSharedStatus,
    user && sessionToken && job && (job as any).sharedFromJobId
      ? { copiedJobId: params.id as Id<"jobs">, userId: user._id, sessionToken }
      : "skip"
  );

  const acceptSharedJobMut = useMutation(api.mutations.partners.acceptSharedJob);
  const rejectSharedJobMut = useMutation(api.mutations.partners.rejectSharedJob);

  // Manager inspections
  const inspections = useQuery(
    api.queries.inspections.getByJob,
    user && job ? { jobId: params.id as Id<"jobs">, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );
  const inspectionSummary = useQuery(
    api.queries.inspections.getSummary,
    user && job ? { jobId: params.id as Id<"jobs">, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );
  const reopenInspection = useMutation(api.mutations.inspections.reopenInspection);

  // Owner self-execution mutations
  const ownerStartJobMut = useMutation(api.mutations.jobs.ownerStartJob);
  const ownerCompleteJobMut = useMutation(api.mutations.jobs.ownerCompleteJob);
  const ownerSubmitInspectionMut = useMutation(api.mutations.jobs.ownerSubmitInspection);

  const [showCancel, setShowCancel] = useState(false);
  const [showRework, setShowRework] = useState(false);
  const [reworkNotes, setReworkNotes] = useState("");
  const [approveNotes, setApproveNotes] = useState("");
  const [approving, setApproving] = useState(false);
  const [expandForm, setExpandForm] = useState(false);
  const [showReassign, setShowReassign] = useState(false);
  const [reassignCleanerId, setReassignCleanerId] = useState("");
  const [reassigning, setReassigning] = useState(false);
  const [toast, setToast] = useFeedbackState<{ message: string; type: "success" | "error" }>();
  const [showShare, setShowShare] = useState(false);
  const [shareToCompany, setShareToCompany] = useState("");
  const [sharePackage, setSharePackage] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [expandPackage, setExpandPackage] = useState(false);
  const [compensationShare, setCompensationShare] = useState<Id<"sharedJobs"> | null>(null);
  const [sharedJobAction, setSharedJobAction] = useState(false);

  // Owner self-execution state
  const [ownerInspScore, setOwnerInspScore] = useState(7);
  const [ownerInspSeverity, setOwnerInspSeverity] = useState("none");
  const [ownerInspNotes, setOwnerInspNotes] = useState("");
  const [ownerInspSubmitting, setOwnerInspSubmitting] = useState(false);
  const [ownerInspectionSubmitted, setOwnerInspectionSubmitted] = useState(false);

  if (job === undefined) return <PageLoader />;
  if (job === null) return <div className="text-center py-12 text-gray-500">{t("jobs.jobNotFound")}</div>;

  const sharedWorkAllowed = job.sharedWorkAccess?.allowed !== false;
  const canStartCleaning = job.subscriptionCanStart !== false &&
    ["scheduled", "confirmed", "rework_requested"].includes(job.status);
  const ownerAssigned = user?.role === "owner" && job.assignedManagerId === user._id;
  const staffed = !!job.assignedTeamId || job.cleanerIds.length > 0;
  const ownerTiming = sharedWorkAllowed && ownerAssigned && job.type !== "maintenance" && job.status === "in_progress";
  const timingPanel = (
    <JobTimingPanel job={job} userId={user?._id} controls={sharedWorkAllowed && job.status === "in_progress" && job.assignedManagerId === user?._id} ownerMode />
  );
  const canReview = sharedWorkAllowed && job.status === "submitted" && job.form?.status === "submitted";
  const canCancel = sharedWorkAllowed && !["cancelled", "submitted", "approved"].includes(job.status);
  const detailPartnerStatus = incomingShared?.status
    ?? getPartnerResponseStatus((sharedStatus ?? []).map((status) => status.status));

  return (
    <div ref={detail} tabIndex={-1} className="max-w-3xl mx-auto scroll-mt-20 focus:outline-none">
      {invoiceReturn && <Link className="inline-flex min-h-11 items-center underline mb-3" href={`/invoices/new?job=${job._id}`}>{t("invoiceCreation.return")}</Link>}
      <SharedWorkNotice access={job.sharedWorkAccess} />
      <ExistingWorkReview jobId={job._id} required={job.subscriptionReviewRequired === true} />
      <PageHeader
        title={job.property?.name ?? (job as any).propertySnapshot?.name ?? t("jobs.jobDetails")}
        description={t("guidance.owner.jobDetail")}
        back={{ href: "/jobs", label: t("navigation.backToJobs") }}
        action={
          <div className="flex flex-wrap gap-2 sm:max-w-sm sm:justify-end">
            {(job as any).canCurrentUserExecute && !["cancelled", "submitted", "approved"].includes(job.status) && (
              <Link href={`/jobs/${job._id}/work`} className="btn-primary flex items-center gap-2">
                <CheckCircle className="h-4 w-4" /> {t("jobs.openChecklist")}
              </Link>
            )}
            {!job.sharedFromJobId && canCancel && (
              <button onClick={() => setShowShare(true)} className="btn-secondary flex items-center gap-2">
                <Share2 className="w-4 h-4" /> {t("jobs.shareJob")}
              </button>
            )}
            {sharedWorkAllowed && job.status !== "cancelled" && ((job as any).acceptanceStatus === "denied" || (job as any).acceptanceStatus === "pending" || (job.sharedFromJobId && job.cleanerIds.length === 0)) && (
              <button onClick={() => setShowReassign(true)} className="btn-secondary flex items-center gap-2">
                <RefreshCw className="w-4 h-4" /> {job.sharedFromJobId && job.cleanerIds.length === 0 ? t("jobs.assignCleaner") : t("jobs.reassign")}
              </button>
            )}
            {canCancel && (
              <>
                <Link href={`/jobs/${job._id}/edit`} className="btn-secondary flex items-center gap-2">
                  <Pencil className="w-4 h-4" /> {t("common.edit")}
                </Link>
                <button onClick={() => setShowCancel(true)} className="btn-danger flex items-center gap-2">
                  <XCircle className="w-4 h-4" /> {t("common.cancel")}
                </button>
              </>
            )}
          </div>
        }
      />
      {sharedWorkAllowed && ownerAssigned && job.type !== "maintenance" &&
        (canStartCleaning || job.status === "in_progress" || job.status === "approved") && (
        <section className="card border-primary-200 mb-4 space-y-3">
          <p className="font-semibold">{t("quick.assignedSelf")}</p>
          <p className="text-sm text-gray-600">{job.scheduledDate} {job.startTime}</p>
          {job.status === "in_progress" && <PerformedWorkerPicker {...roster} />}
          {canStartCleaning && (
            <button
              onClick={async () => {
                const uid = requireUserId(user);
                if (!uid) return;
                try {
                  await ownerStartJobMut({ jobId: job._id, userId: uid, sessionToken: getStaffSessionToken() });
                  setToast({ message: t("jobs.cleanStarted"), type: "success" });
                } catch (err: any) {
                  setToast({ message: err.message ?? t("common.failed"), type: "error" });
                }
              }}
              className="btn-primary text-sm flex items-center gap-2"
            >
              <Play className="w-4 h-4" /> {t("jobs.startClean")}
            </button>
          )}
          {job.status === "in_progress" && (
            <button
              disabled={!roster.selected.length || job.currentPauseStartedAt !== undefined || job.timerStoppedAt !== undefined || job.subscriptionCanContinue === false}
              onClick={async () => {
                const uid = requireUserId(user);
                if (!uid) return;
                try {
                  await ownerCompleteJobMut({ performedWorkerIds: roster.selected, jobId: job._id, userId: uid, sessionToken: getStaffSessionToken() });
                  setToast({ message: t("jobs.cleanCompleted"), type: "success" });
                } catch (err: any) {
                  setToast({ message: compensationError(err, t), type: "error" });
                }
              }}
              className="btn-primary text-sm flex items-center gap-2"
            >
              <CheckCircle className="w-4 h-4" /> {t("jobs.completeClean")}
            </button>
          )}
          {job.status === "approved" && (
            <span className="text-sm text-green-600 font-medium">{t("jobs.cleanDone")}</span>
          )}
        </section>
      )}
      {ownerTiming && <div className="mb-4">{timingPanel}</div>}
      {user?.role === "owner" && sharedWorkAllowed && !job.sharedFromJobId && !job.assignedManagerId &&
        sharedStatus?.length === 0 && !job.commercialAccountId &&
        job.type !== "maintenance" && canStartCleaning && (
        <div className="card mb-4 flex flex-wrap gap-2 items-center justify-between">
          {staffed ? (
            <div className="flex flex-wrap items-center gap-3">
              <AssignmentSummary job={job} />
              {job.acceptanceStatus && <StatusBadge status={job.acceptanceStatus} />}
            </div>
          ) : <>
            <p className="text-sm">{t("quick.unassigned")}</p>
            <Link href={`/jobs/${job._id}/edit`} className="btn-secondary inline-flex items-center">{t("quick.assign")}</Link>
          </>}
        </div>
      )}
      {user?.role === "owner" && canReview && <OwnerGuideLink topic="quality-review" />}
      {user?.role === "owner" && ["scheduled", "confirmed"].includes(job.status) && job.type !== "maintenance" &&
        <OwnerFirstWinNextAction goal="schedule" ownerId={user._id} />}

      <div className="space-y-6">
        {sharedWorkAllowed && <ServicePricingPanel recurring={Boolean(job.recurringFinancialSource)} jobId={job._id} propertyId={job.sharedFromJobId ? undefined : job.propertyId} commercial={Boolean(job.commercialAccountId)} />}
        {sharedWorkAllowed && <JobInvoiceBillingPanel job={job} />}
        {sharedWorkAllowed && !job.commercialAccountId && !job.recurringFinancialSource && <ResidentialInvoicePanel jobId={job._id} noClient={!job.clientRelationshipId && (user?.role === "owner" || user?.canViewFinancials || user?.canManageSalesAndCommercial)} />}
        {sharedWorkAllowed && <WorkerDeclineReviews jobId={job._id} />}
        {sharedWorkAllowed && <JobCompensation jobId={job._id} />}
        {/* Job info card */}
        <div className="card space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge status={detailPartnerStatus ?? job.status} />
            {!detailPartnerStatus && (job as any).acceptanceStatus && (
              <StatusBadge status={(job as any).acceptanceStatus} />
            )}
            <span className="text-sm text-gray-500 capitalize">{t(`jobTypes.${job.type}`, { defaultValue: job.type.replace(/_/g, " ") })}</span>
            {/* Inspection state badge */}
            {inspectionSummary && !inspectionSummary.formalState && inspectionSummary.count > 0 && job.status !== "approved" && job.status !== "cancelled" && (
              <span className={`badge text-[10px] ${
                inspectionSummary.inspectionCycleOpen
                  ? "bg-amber-100 text-amber-700"
                  : "bg-blue-100 text-blue-700"
              }`}>
                {inspectionSummary.inspectionCycleOpen
                  ? t("jobs.reinspectionRequested")
                  : t("jobs.inspectionSubmitted")}
              </span>
            )}
            {inspectionSummary && !inspectionSummary.formalState && inspectionSummary.count === 0 && (
              <span className="badge bg-gray-100 text-gray-500 text-[10px]">
                {t("jobs.notInspected")}
              </span>
            )}
            {job.reworkCount > 0 && (
              <span className="badge bg-orange-100 text-orange-700">{t("jobs.reworkNum", { count: job.reworkCount })}</span>
            )}
            {(job as any).sharedFromCompanyName && (
              <span className="badge bg-blue-100 text-blue-700">{t("jobs.sharedFrom", { name: (job as any).sharedFromCompanyName })}</span>
            )}
          </div>

          {(job as any).acceptanceStatus === "denied" && (job as any).denyReason && (
            <div className="p-3 bg-red-50 rounded-lg border border-red-200">
              <p className="text-sm font-medium text-red-800">{t("jobs.denyReason")}</p>
              <p className="text-sm text-red-700 mt-1">{(job as any).denyReason}</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2 text-gray-600">
              <Calendar className="w-4 h-4 text-gray-400" /> {job.scheduledDate}
              {job.startTime && ` at ${job.startTime}`}
            </div>
            <div className="flex items-center gap-2 text-gray-600">
              <Clock className="w-4 h-4 text-gray-400" /> {job.durationMinutes} {t("common.minutes")}
            </div>
            <div className="flex items-center gap-2 text-gray-600">
              <MapPin className="w-4 h-4 text-gray-400" /> {job.property?.address ?? (job as any).propertySnapshot?.address}
            </div>
            <div className="flex items-center gap-2 text-gray-600">
              <Users className="w-4 h-4 text-gray-400" />
              {ownerAssigned && job.type !== "maintenance" && !staffed ? t("quick.assignedSelf") : <AssignmentSummary job={job} />}
            </div>
          </div>

          {/* Assigned Manager */}
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <span className="font-medium text-gray-500">{t("jobs.assignedManager")}:</span>
            {(job as any).assignedManagerName ?? t("jobs.noManagerAssigned")}
          </div>

          {job.acceptedServiceSnapshot && <div className="border-t pt-3"><h3 className="text-sm font-medium">{t("proposalActivation.publicScope")}</h3><p className="whitespace-pre-wrap break-words text-sm">{job.acceptedServiceSnapshot.publicScope}</p></div>}
          {job.notes && <p className="text-sm text-gray-600 border-t pt-3">{job.notes}</p>}
          {job.customerChargeCents !== undefined && <p className="text-sm text-gray-600">{t("quick.customerCharge")}: ${(job.customerChargeCents / 100).toFixed(2)}</p>}
          {job.serviceContactSnapshot && <p className="text-sm text-gray-600 break-words">{t("quick.currentContact")}: {[job.serviceContactSnapshot.name, job.serviceContactSnapshot.phone, job.serviceContactSnapshot.email].filter(Boolean).join(" · ")}</p>}
        </div>

        <AddOnSnapshotList
          items={(job as any).acceptedProposalAddOnSnapshots ?? (job as any).requiredAddOnSnapshots}
          audience="owner"
          showPricing={Boolean((job as any).acceptedProposalAddOnSnapshots)}
        />

        <JobTimeline job={job as any} />
        <JobRequirementsPanel jobId={job._id} status={job.status} hasForm={Boolean(job.form)} />
        {job.sharedWorkAccess?.allowed !== false && <QualityInspectionPanel jobId={job._id} />}
        {job.form && <JobTaskExceptions jobId={job._id}/>}
        {!ownerTiming && timingPanel}

        {/* Owner2: shared job accept/reject banner */}
        {incomingShared && incomingShared.status === "pending" && (
          <div className="card border-blue-200 bg-blue-50/50">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="font-semibold text-blue-800 flex items-center gap-2">
                  <Share2 className="w-5 h-5" /> {t("jobs.sharedJobFrom", { name: incomingShared.fromCompanyName })}
                </h3>
                <p className="text-sm text-blue-600 mt-1">
                  {t("jobs.sharedJobAcceptDesc")}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  disabled={sharedJobAction || job.sharedWorkAccess?.status === "manual_review"}
                  onClick={async () => {
                    const uid = requireUserId(user);
                    if (!uid) return;
                    setSharedJobAction(true);
                    try {
                      await acceptSharedJobMut({ userId: uid, sessionToken, sharedJobId: incomingShared._id });
                      setToast({ message: t("jobs.sharedJobAccepted"), type: "success" });
                    } catch (err: any) {
                      setToast({ message: err.message ?? t("common.failed"), type: "error" });
                    } finally {
                      setSharedJobAction(false);
                    }
                  }}
                  className="btn-primary flex items-center gap-1"
                >
                  <CheckCircle className="w-4 h-4" /> {t("jobs.accept")}
                </button>
                <button
                  disabled={sharedJobAction || job.sharedWorkAccess?.status === "manual_review"}
                  onClick={async () => {
                    const uid = requireUserId(user);
                    if (!uid) return;
                    setSharedJobAction(true);
                    try {
                      await rejectSharedJobMut({ userId: uid, sessionToken, sharedJobId: incomingShared._id });
                      setToast({ message: t("jobs.sharedJobRejected"), type: "success" });
                    } catch (err: any) {
                      setToast({ message: err.message ?? t("common.failed"), type: "error" });
                    } finally {
                      setSharedJobAction(false);
                    }
                  }}
                  className="btn-secondary flex items-center gap-1 text-red-600 border-red-200 hover:bg-red-50"
                >
                  <XCircle className="w-4 h-4" /> {t("jobs.reject")}
                </button>
              </div>
            </div>
          </div>
        )}

        {incomingShared && incomingShared.status === "rejected" && (
          <div className="card border-red-200 bg-red-50/50">
            <p className="text-sm font-medium text-red-700">
              {t("jobs.sharedJobRejectedDesc")}
            </p>
          </div>
        )}

        {incomingShared && incomingShared.status === "accepted" && (
          <div className="card border-green-200 bg-green-50/50">
            <p className="text-sm font-medium text-green-700">
              {t("jobs.sharedJobAcceptedDesc", { name: incomingShared.fromCompanyName })}
            </p>
          </div>
        )}

        {/* Red flags section - shown FIRST for review */}
        {job.redFlags.length > 0 && (
          <div className="card border-red-200">
            <h3 className="font-semibold text-red-700 flex items-center gap-2 mb-4">
              <Flag className="w-5 h-5" /> {t("jobs.redFlags")} ({job.redFlags.length})
            </h3>
            <div className="space-y-3">
              {job.redFlags.map((flag: any) => (
                <div key={flag._id} className="p-3 rounded-lg bg-red-50 border border-red-100">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="badge bg-red-200 text-red-800 capitalize">{flag.severity}</span>
                    <span className="text-sm font-medium capitalize">{flag.category}</span>
                    <StatusBadge status={flag.status} />
                  </div>
                  <p className="text-sm text-gray-700">{flag.note}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Manager Inspections */}
        {inspections && inspections.length > 0 && (
          <div className="card border-blue-200">
            <h3 className="font-semibold text-blue-700 flex items-center gap-2 mb-4">
              <CheckCircle className="w-5 h-5" /> {t("quality.readinessTitle")} ({inspections.length})
            </h3>
            {inspectionSummary && inspectionSummary.latestScore !== null && (
              <div className="flex items-center gap-3 mb-4 p-2 bg-blue-50 rounded-lg flex-wrap">
                <span className="text-sm text-blue-700">
                  {t("inspection.latestScore")}: <span className="font-bold">{inspectionSummary.latestScore}/10</span>
                </span>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                  inspectionSummary.latestSeverity === "critical" ? "bg-red-100 text-red-700" :
                  inspectionSummary.latestSeverity === "high" ? "bg-orange-100 text-orange-700" :
                  inspectionSummary.latestSeverity === "medium" ? "bg-yellow-100 text-yellow-700" :
                  inspectionSummary.latestSeverity === "low" ? "bg-blue-100 text-blue-700" :
                  "bg-gray-100 text-gray-600"
                }`}>
                  <Flag className="w-3 h-3" />
                  {t(`severity.${inspectionSummary.latestSeverity}`)}
                </span>
                <span className="text-xs text-gray-500">
                  {new Date(inspectionSummary.latestDate).toLocaleDateString()}
                </span>
              </div>
            )}
            {/* Re-Inspection CTA: visible when cycle is closed and inspections exist */}
            {sharedWorkAllowed && job.status !== "cancelled" && inspectionSummary && !inspectionSummary.inspectionCycleOpen && inspectionSummary.count > 0 && (
              <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between gap-3">
                <span className="text-sm text-amber-800">{t("inspection.cycleClosed")}</span>
                <button
                  onClick={async () => {
                    try {
                      await reopenInspection({ jobId: params.id as Id<"jobs">, userId: user!._id, sessionToken: getStaffSessionToken() });
                      setToast({ message: t("jobs.reinspectionRequested"), type: "success" });
                    } catch (err: any) {
                      setToast({ message: err.message ?? t("common.failed"), type: "error" });
                    }
                  }}
                  className="text-sm bg-blue-600 text-white px-4 py-1.5 rounded-lg hover:bg-blue-700 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> {t("inspection.requestReinspection")}
                </button>
              </div>
            )}
            <div className="space-y-3">
              {inspections.map((ins: any) => (
                <div key={ins._id} className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-900">{ins.managerName}</span>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                        ins.severity === "critical" ? "bg-red-100 text-red-700" :
                        ins.severity === "high" ? "bg-orange-100 text-orange-700" :
                        ins.severity === "medium" ? "bg-yellow-100 text-yellow-700" :
                        ins.severity === "low" ? "bg-blue-100 text-blue-700" :
                        "bg-gray-100 text-gray-600"
                      }`}>
                        <Flag className="w-3 h-3" />
                        {t(`severity.${ins.severity}`)}
                      </span>
                    </div>
                    <span className="text-sm font-bold text-blue-700">{ins.readinessScore}/10</span>
                  </div>
                  <p className="text-xs text-gray-400 mb-2">
                    {new Date(ins.createdAt).toLocaleString()}
                  </p>
                  {ins.notes && <p className="text-sm text-gray-600 mb-2">{ins.notes}</p>}
                  {ins.issues && ins.issues.length > 0 && (
                    <ul className="space-y-1 mb-2">
                      {ins.issues.map((issue: string, idx: number) => (
                        <li key={idx} className="text-sm text-gray-600 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 mt-0.5 flex-shrink-0" />
                          {issue}
                        </li>
                      ))}
                    </ul>
                  )}
                  {ins.photoUrls && ins.photoUrls.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      {ins.photoUrls.map((url: string, i: number) => (
                        <img key={i} src={url} alt={`Inspection photo ${i + 1}`} className="w-full h-20 object-cover rounded-lg border" />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Form review section */}
        {job.form && (
          <div className="card">
            <button
              onClick={() => setExpandForm(!expandForm)}
              className="flex items-center justify-between w-full"
            >
              <h3 className="font-semibold text-gray-900">{t("jobs.cleaningForm")}</h3>
              {expandForm ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
            </button>

            {job.form.cleanerScore !== undefined && (
              <p className="text-sm text-gray-500 mt-1">{t("jobs.selfScore", { score: job.form.cleanerScore })}</p>
            )}

            {expandForm && formItems && (
              <div className="mt-4 space-y-4">
                {Object.entries(
                  formItems.reduce<Record<string, typeof formItems>>((acc, item) => {
                    (acc[item.section] = acc[item.section] || []).push(item);
                    return acc;
                  }, {})
                ).map(([section, items]) => (
                  <div key={section}>
                    <h4 className="text-sm font-medium text-gray-700 mb-2">{section}</h4>
                    <div className="space-y-1">
                      {items.map((item) => (
                        <div key={item._id} className={`flex flex-wrap items-center gap-2 text-sm py-1 ${item.isRedFlag ? "text-red-600" : ""}`}>
                          <span>{item.completed ? "\u2713" : "\u25CB"}</span>
                          <span className={item.completed ? "text-gray-700" : "text-gray-400"}>
                            {item.periodic ? `${t("periodic.section", { name: item.periodic.name, slot: item.periodic.slotName })} · ` : ""}{item.addOn ? `${t("addonChecklists.section", { name: item.addOn.name })} · ` : ""}{item.itemName}
                          </span>
                          {item.isRedFlag && <Flag className="w-3 h-3 text-red-500" />}
                          {item.note && <span className="text-xs text-gray-400">— {item.note}</span>}
                          <div className="w-full"><TaskContributions item={item}/></div>
                          {item.referencePhotoIds?.length ? <div className="w-full"><ReferencePhotos assetIds={item.referencePhotoIds} taskLabel={item.itemName} context={{ kind: "form", formId: job.form!._id }} /></div> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Photos section */}
            {(job.form as any).photoUrls && (job.form as any).photoUrls.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-medium text-gray-700 flex items-center gap-2 mb-2">
                  <ImagePlus className="w-4 h-4 text-gray-400" /> {t("jobs.photos")} ({(job.form as any).photoUrls.length})
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(job.form as any).photoUrls.map((url: string, idx: number) => (
                    <a key={idx} href={url} target="_blank" rel="noopener noreferrer">
                      <img
                        src={url}
                        alt={`${t("jobs.photo")} ${idx + 1}`}
                        className="w-full h-32 object-cover rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {((job.form as any).maintenanceCost != null || (job.form as any).maintenanceVendor) && (
              <div className="mt-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-sm font-medium text-gray-700 mb-1">{t("jobs.maintenanceDetails")}</p>
                <div className="flex gap-6 text-sm text-gray-600">
                  {(job.form as any).maintenanceCost != null && (
                    <span>{t("jobs.cost")}: <span className="font-medium">${(job.form as any).maintenanceCost.toFixed(2)}</span></span>
                  )}
                  {(job.form as any).maintenanceVendor && (
                    <span>{t("jobs.vendor")}: <span className="font-medium">{(job.form as any).maintenanceVendor}</span></span>
                  )}
                </div>
              </div>
            )}

            {job.form.ownerNotes && (
              <div className="mt-4 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                <p className="text-sm font-medium text-yellow-800">{t("jobs.reviewNotes")}</p>
                <p className="text-sm text-yellow-700">{job.form.ownerNotes}</p>
              </div>
            )}
          </div>
        )}

        {/* Inventory checklist review */}
        {job.status !== "cancelled" && job.inventoryChecklist && job.inventoryChecklist.length > 0 && (
          <OwnerInventoryChecklistReview checklist={job.inventoryChecklist} />
        )}

        {/* Review actions */}
        {canReview && (
          <div className="card border-primary-200 bg-primary-50/30">
            <h3 className="font-semibold text-gray-900 mb-4">{t("jobs.reviewSubmission")}</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t("jobs.notesOptional")}</label>
                <textarea
                  className="input-field"
                  rows={2}
                  value={approveNotes}
                  onChange={(e) => setApproveNotes(e.target.value)}
                  placeholder={t("jobs.feedbackPlaceholder")}
                />
              </div>
              <div className="flex gap-3">
                <button
                  disabled={approving}
                  onClick={async () => {
                    const uid = requireUserId(user);
                    if (!uid || !job.form) return;
                    setApproving(true);
                    try {
                      await approveForm({ formId: job.form._id, notes: approveNotes || undefined, userId: uid, sessionToken: getStaffSessionToken() });
                      setToast({ message: t("jobs.jobApproved"), type: "success" });
                    } catch (err: any) {
                      setToast({ message: err.message ?? t("common.failedToApprove"), type: "error" });
                    } finally {
                      setApproving(false);
                    }
                  }}
                  className="btn-primary flex items-center gap-2"
                >
                  <CheckCircle className="w-4 h-4" /> {approving ? t("jobs.approving") : t("jobs.approve")}
                </button>
                {job.reworkCount < 2 && (
                  <button
                    onClick={() => setShowRework(true)}
                    className="btn-secondary flex items-center gap-2 text-orange-600 border-orange-300 hover:bg-orange-50"
                  >
                    <RotateCcw className="w-4 h-4" /> {t("jobs.requestRework")}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {user?.role === "owner" && <LegacyOutgoingNotice />}

        {/* Shared job status (Owner1 view: shows who the job is shared to) */}
        {sharedStatus && sharedStatus.length > 0 && (
          <div className="card border-blue-200">
            <h3 className="font-semibold text-blue-700 flex items-center gap-2 mb-3">
              <Share2 className="w-5 h-5" /> {t("jobs.sharedJobStatus")}
            </h3>
            <div className="space-y-3">
              {sharedStatus.map((s) => (
                <div key={s._id} className={`p-3 rounded-lg border ${
                  s.status === "rejected"
                    ? "bg-red-50 border-red-200"
                    : "bg-blue-50 border-blue-100"
                }`}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-900">
                      {s.status === "rejected"
                        ? <>
                            <AlertTriangle className="w-4 h-4 text-red-500 inline mr-1" />
                            {t("jobs.rejectedBy", { name: s.toCompanyName })}
                          </>
                        : <>{t("jobs.sharedTo", { name: s.toCompanyName })}</>
                      }
                    </span>
                    <span className={`badge ${
                      s.status === "completed" ? "bg-green-100 text-green-700" :
                      s.status === "in_progress" ? "bg-yellow-100 text-yellow-700" :
                      s.status === "accepted" ? "bg-blue-100 text-blue-700" :
                      s.status === "rejected" ? "bg-red-100 text-red-700" :
                      "bg-gray-100 text-gray-600"
                    }`}>
                      {s.status === "completed" ? t("status.completed") :
                       s.status === "in_progress" ? t("status.inProgress") :
                       s.status === "accepted" ? t("status.accepted") :
                       s.status === "rejected" ? t("status.declined") : t("status.pending")}
                    </span>
                  </div>

                  {/* Rejected: timestamp + action panel */}
                  {s.status === "rejected" && (
                    <>
                      {s.respondedAt && (
                        <p className="text-xs text-red-500 mt-1">
                          {t("jobs.declinedOn")} {new Date(s.respondedAt).toLocaleString()}
                        </p>
                      )}
                      {job.status === "cancelled" ? (
                        <p className="text-sm text-gray-500 mt-2">
                          {t("jobs.cancelledNoReassign")}
                        </p>
                      ) : (
                        <>
                          <p className="text-sm text-red-600 mt-2">
                            {t("jobs.partnerDeclinedDesc")}
                          </p>
                          <div className="flex gap-2 mt-3">
                            <button
                              onClick={() => setShowShare(true)}
                              className="btn-secondary flex items-center gap-1.5 text-sm"
                            >
                              <Share2 className="w-4 h-4" /> {t("jobs.shareToPartner")}
                            </button>
                            <button
                              onClick={() => setShowReassign(true)}
                              className="btn-primary flex items-center gap-1.5 text-sm"
                            >
                              <Users className="w-4 h-4" /> {t("jobs.assignToMyCleaner")}
                            </button>
                          </div>
                        </>
                      )}
                    </>
                  )}

                  {s.completedAt && (
                    <p className="text-xs text-gray-500 mt-1">
                      Completed {new Date(s.completedAt).toLocaleString()}
                    </p>
                  )}

                  {/* Completion package */}
                  {s.sharePackage && s.status === "completed" && (
                    <div className="mt-2">
                      <button
                        onClick={() => setExpandPackage(!expandPackage)}
                        className="flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800"
                      >
                        <Package className="w-4 h-4" />
                        {expandPackage ? t("jobs.hidePackage") : t("jobs.viewPackage")} {t("jobs.completionPackage")}
                        {expandPackage ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                      {expandPackage && (
                        <div className="mt-2 p-3 bg-white rounded border border-blue-100 space-y-2">
                          {s.checklistSummary && (
                            <p className="text-sm text-gray-700">
                              <span className="font-medium">{t("jobs.checklist")}:</span> {s.checklistSummary}
                            </p>
                          )}
                          {s.completionNotes && (
                            <p className="text-sm text-gray-700">
                              <span className="font-medium">{t("jobs.completionNotes")}:</span> {s.completionNotes}
                            </p>
                          )}
                          {s.photoStorageIds && s.photoStorageIds.length > 0 ? (
                            <div>
                              <p className="text-sm text-gray-500">{t("jobs.photosShared", { count: s.photoStorageIds.length })}</p>
                              <div className="mt-2 grid grid-cols-3 gap-2">
                                {s.photoUrls.map((url: string, index: number) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                                  <img src={url} alt={`${t("jobs.photo")} ${index + 1}`} className="h-20 w-full rounded-lg border object-cover" />
                                </a>)}
                              </div>
                            </div>
                          ) : (
                            <p className="text-sm text-gray-400">{t("jobs.noPhotosShared")}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {s.sharePackage && s.status !== "completed" && s.status !== "rejected" && (
                    <p className="text-xs text-gray-400 mt-1">{t("jobs.packageWhenDone")}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Canonical partner compensation terms */}
        {sharedStatus?.map(s => <button key={s._id} className="btn-secondary w-full whitespace-normal" aria-expanded={compensationShare === s._id} onClick={() => setCompensationShare(compensationShare === s._id ? null : s._id)}>{t("partnerCompensation.reviewTerms")} · {s.toCompanyName}</button>)}
        {compensationShare && <PartnerCompensation key={compensationShare} sharedJobId={compensationShare}/>}
        {incomingShared && <PartnerCompensation sharedJobId={incomingShared._id}/>}


      </div>

      {/* Owner self-execution controls — only when owner is explicitly self-assigned */}
      {sharedWorkAllowed && job.status !== "cancelled" && user?.role === "owner" && (job as any).assignedManagerId === user._id && (
        <div className="card border-primary-200 mt-6">
          <h3 className="font-semibold text-gray-900 flex items-center gap-2 mb-3">
            <CheckCircle className="w-5 h-5 text-primary-600" /> {t(job.type === "maintenance" ? "jobs.ownerExecution" : "quality.readinessTitle")}
          </h3>
          {job.type === "maintenance" && <p className="text-xs text-gray-600 mb-4">{t("jobs.ownerExecutionDesc")}</p>}

          {job.type === "maintenance" && job.status === "in_progress" && <PerformedWorkerPicker {...roster} />}
          {/* House check / inspection actions */}
          <div className="space-y-2">
            {job.type === "maintenance" && <p className="text-sm font-medium text-gray-700">{t("quality.readinessTitle")}</p>}
            {!ownerInspectionSubmitted ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label className="text-sm text-gray-600">{t("jobs.readinessScore")}:</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={ownerInspScore}
                    onChange={(e) => setOwnerInspScore(parseInt(e.target.value) || 1)}
                    className="input-field w-16 text-sm py-1"
                  />
                  <span className="text-xs text-gray-400">/10</span>
                </div>
                <div>
                  <select
                    value={ownerInspSeverity}
                    onChange={(e) => setOwnerInspSeverity(e.target.value)}
                    className="input-field text-sm py-1"
                  >
                    <option value="none">{t("jobs.noIssues")}</option>
                    <option value="low">{t("severity.low")}</option>
                    <option value="medium">{t("severity.medium")}</option>
                    <option value="high">{t("severity.high")}</option>
                    <option value="critical">{t("severity.critical")}</option>
                  </select>
                </div>
                <textarea
                  className="input-field text-sm"
                  rows={2}
                  value={ownerInspNotes}
                  onChange={(e) => setOwnerInspNotes(e.target.value)}
                  placeholder={t("jobs.inspectionNotesPlaceholder")}
                />
                <button
                  disabled={ownerInspSubmitting}
                  onClick={async () => {
                    const uid = requireUserId(user);
                    if (!uid) return;
                    setOwnerInspSubmitting(true);
                    try {
                      await ownerSubmitInspectionMut({
                        sessionToken: getStaffSessionToken(),
                        userId: uid,
                        jobId: job._id,
                        readinessScore: ownerInspScore,
                        severity: ownerInspSeverity as any,
                        notes: ownerInspNotes || undefined,
                      });
                      setOwnerInspectionSubmitted(true);
                      setToast({ message: t("jobs.inspectionSubmittedSuccess"), type: "success" });
                    } catch (err: any) {
                      setToast({ message: err.message ?? t("common.failed"), type: "error" });
                    } finally {
                      setOwnerInspSubmitting(false);
                    }
                  }}
                  className="btn-secondary text-sm flex items-center gap-2"
                >
                  <Flag className="w-4 h-4" /> {ownerInspSubmitting ? t("common.saving") : t("jobs.submitHouseCheck")}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <span className="text-sm text-green-600 font-medium">{t("jobs.houseCheckDone")}</span>
                {canReview && job.form && <button type="button" className="btn-primary text-sm block" disabled={approving} onClick={async () => {
                  const uid = requireUserId(user);
                  if (!uid) return;
                  setApproving(true);
                  try { await approveForm({ formId: job.form._id, userId: uid, sessionToken: getStaffSessionToken() }); setToast({ message: t("jobs.jobApproved"), type: "success" }); }
                  catch (err: any) { setToast({ message: err.message ?? t("common.failedToApprove"), type: "error" }); }
                  finally { setApproving(false); }
                }}>{t("inspection.approveCompletedWork")}</button>}
              </div>
            )}
          </div>
        </div>
      )}

      <CancelJobDialog
        open={sharedWorkAllowed && showCancel}
        onOpenChange={setShowCancel}
        onConfirm={async (reason, notes) => {
          const uid = requireUserId(user);
          if (!uid) return;
          await cancelJob({ jobId: job._id, reason, notes, userId: uid, sessionToken: getStaffSessionToken() });
        }}
      />


      {/* Rework dialog */}
      {sharedWorkAllowed && showRework && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">{t("jobs.requestRework")}</h3>
            <textarea
              className="input-field mb-4"
              rows={3}
              value={reworkNotes}
              onChange={(e) => setReworkNotes(e.target.value)}
              placeholder={t("jobs.reworkPlaceholder")}
            />
            <div className="flex justify-end gap-3">
              <button onClick={() => setShowRework(false)} className="btn-secondary">{t("common.cancel")}</button>
              <button
                onClick={async () => {
                  const uid = requireUserId(user);
                  if (!uid || !reworkNotes.trim() || !job.form) return;
                  try {
                    await requestFormRework({ formId: job.form._id, notes: reworkNotes, userId: uid, sessionToken: getStaffSessionToken() });
                    setShowRework(false);
                    setReworkNotes("");
                    setToast({ message: t("jobs.reworkRequested"), type: "success" });
                  } catch (err: any) {
                    setToast({ message: err.message ?? t("common.failedToRequestRework"), type: "error" });
                  }
                }}
                disabled={!reworkNotes.trim()}
                className="btn-primary"
              >
                {t("jobs.sendReworkRequest")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Job dialog */}
      {sharedWorkAllowed && showShare && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">{t("jobs.shareJob")}</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t("jobs.selectPartner")}</label>
                <select
                  className="input-field"
                  value={shareToCompany}
                  onChange={(e) => setShareToCompany(e.target.value)}
                >
                  <option value="">{t("jobs.choosePartner")}</option>
                  {connections?.map((c) => (
                    <option key={c.companyId} value={c.companyId}>{c.companyName}</option>
                  ))}
                </select>
                {connections?.length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">{t("jobs.noConnections")}</p>
                )}
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sharePackage}
                  onChange={(e) => setSharePackage(e.target.checked)}
                  className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                />
                <span className="text-sm text-gray-700">{t("jobs.shareCompletionPackage")}</span>
              </label>
            </div>
            <div className="flex justify-end gap-3 mt-4">
              <button onClick={() => { setShowShare(false); setShareToCompany(""); setSharePackage(false); }} className="btn-secondary">
                {t("common.cancel")}
              </button>
              <button
                disabled={!shareToCompany || sharing}
                onClick={async () => {
                  const uid = requireUserId(user);
                  if (!uid || !shareToCompany) return;
                  setSharing(true);
                  try {
                    await shareJobMut({
                      userId: uid,
                      sessionToken,
                      jobId: job._id,
                      toCompanyId: shareToCompany as Id<"companies">,
                      sharePackage,
                    });
                    setShowShare(false);
                    setShareToCompany("");
                    setSharePackage(false);
                    setToast({ message: t("jobs.jobShared"), type: "success" });
                  } catch (err: any) {
                    setToast({ message: err.message ?? t("common.failedToShareJob"), type: "error" });
                  } finally {
                    setSharing(false);
                  }
                }}
                className="btn-primary flex items-center gap-2"
              >
                <Share2 className="w-4 h-4" /> {sharing ? t("jobs.sharing") : t("jobs.shareJob")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reassign dialog */}
      {sharedWorkAllowed && showReassign && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-2">{t("jobs.reassignJob")}</h3>
            <p className="mb-4 text-sm text-gray-600">{t("assignment.reassignHelp")}</p>
            <select
              className="input-field mb-2"
              value={reassignCleanerId}
              onChange={(e) => setReassignCleanerId(e.target.value)}
            >
              <option value="">{t("jobs.selectCleaner")}</option>
              {cleaners
                ?.filter((c) => !job.cleanerIds.includes(c._id))
                .map((c) => {
                  const isOff = cleanerAvailability?.find((a: any) => a._id === c._id)?.isUnavailable;
                  return (
                    <option key={c._id} value={c._id} disabled={!!isOff}>
                      {c.name} ({c.email}){isOff ? " — Unavailable" : ""}
                    </option>
                  );
                })}
            </select>
            {reassignCleanerId && cleanerAvailability?.find((a: any) => a._id === reassignCleanerId)?.isUnavailable && (
              <p className="text-xs text-amber-600 mb-4">This cleaner is marked unavailable for {job.scheduledDate}.</p>
            )}
            <div className="flex justify-end gap-3 mt-4">
              <button onClick={() => { setShowReassign(false); setReassignCleanerId(""); }} className="btn-secondary">{t("common.cancel")}</button>
              <button
                disabled={!reassignCleanerId || reassigning || !!cleanerAvailability?.find((a: any) => a._id === reassignCleanerId)?.isUnavailable}
                onClick={async () => {
                  const uid = requireUserId(user);
                  if (!reassignCleanerId || !uid) return;
                  setReassigning(true);
                  try {
                    await reassignJob({
                      sessionToken: getStaffSessionToken(),
                      jobId: job._id,
                      newCleanerId: reassignCleanerId as Id<"users">,
                      userId: uid,
                    });
                    setShowReassign(false);
                    setReassignCleanerId("");
                    setToast({ message: t("jobs.jobReassigned"), type: "success" });
                  } catch (err: any) {
                    setToast({ message: err.message ?? t("common.failedToReassign"), type: "error" });
                  } finally {
                    setReassigning(false);
                  }
                }}
                className="btn-primary"
              >
                {reassigning ? t("jobs.reassigning") : t("jobs.reassign")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Inventory Checklist Review (read-only for owner) ──────────────────

const CHECKLIST_STATUS_STYLES: Record<string, string> = {
  ok: "bg-green-100 text-green-700",
  low: "bg-yellow-100 text-yellow-700",
  out: "bg-red-100 text-red-700",
  restocked: "bg-blue-100 text-blue-700",
};

function OwnerInventoryChecklistReview({ checklist }: { checklist: any[] }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const reported = checklist.filter((i: any) => i.status).length;
  const issues = checklist.filter((i: any) => i.status === "low" || i.status === "out");

  // Group by category
  const grouped: Record<string, any[]> = {};
  for (const item of checklist) {
    const cat = item.category || "general";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(item);
  }

  return (
    <div className="card">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between"
      >
        <div className="flex items-center gap-2">
          <Package className="w-5 h-5 text-primary-600" />
          <h3 className="font-semibold text-gray-900">{t("jobs.inventoryChecklist")}</h3>
          <span className="text-xs text-gray-400">
            {t("jobs.itemsReported", { reported, total: checklist.length })}
          </span>
          {issues.length > 0 && (
            <span className="badge bg-red-100 text-red-700 text-[10px]">
              {issues.length} {issues.length === 1 ? "issue" : "issues"}
            </span>
          )}
        </div>
        {expanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
      </button>

      {expanded && (
        <div className="mt-4 space-y-3">
          {INVENTORY_CATEGORIES.filter((cat) => grouped[cat]?.length).map((cat) => (
            <div key={cat}>
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">
                {t(`properties.inventory.categories.${cat}`, INVENTORY_CATEGORY_LABELS[cat])}
              </h4>
              <div className="space-y-1">
                {grouped[cat].map((item: any) => (
                  <div key={item.name} className="flex items-center justify-between py-1.5 px-2 rounded bg-gray-50 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-gray-800">{item.name}</span>
                      {item.required && (
                        <span className="text-[10px] font-semibold text-red-600">*</span>
                      )}
                      {item.note && (
                        <span className="text-xs text-gray-400 truncate">— {item.note}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {item.reportedQty !== undefined && (
                        <span className="text-xs text-gray-500">
                          {item.reportedQty}/{item.parLevel}
                        </span>
                      )}
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                        item.status ? CHECKLIST_STATUS_STYLES[item.status] : "bg-gray-100 text-gray-500"
                      }`}>
                        {item.status
                          ? t(`jobs.status${item.status.charAt(0).toUpperCase() + item.status.slice(1)}`)
                          : t("jobs.statusNotReported")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

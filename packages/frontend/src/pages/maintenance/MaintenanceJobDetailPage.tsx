import { ExistingWorkReview, useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { useWorkerDeclineState, WorkerDeclineStatus } from "@/components/WorkerDeclineReviews";
import { SharedWorkNotice } from "@/components/SharedWorkNotice";
import { compensationError } from "@/components/payments/compensationErrors";
import { usePerformedWorkers, PerformedWorkerPicker } from "@/components/payments/PerformedWorkerPicker";
import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { useParams, Link, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { JobTimeline } from "@/components/JobTimeline";
import { JobTimingPanel } from "@/components/JobTimingPanel";
import { AddOnSnapshotList } from "@/components/AddOnSnapshotList";
import { Calendar, Clock, MapPin, Key, CheckCircle, XCircle, Play, Wrench, MapPinCheck, Send } from "lucide-react";

export function MaintenanceJobDetailPage() {
  const { refreshKey } = useWorkspaceRestriction();
  const { t } = useTranslation();
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const job = useQuery(api.queries.jobs.get,
    user ? { refreshKey, jobId: params.id as Id<"jobs">, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );
  const roster = usePerformedWorkers(params.id as Id<"jobs">, Boolean(job?.canCurrentUserExecute));
  const declineState = useWorkerDeclineState(job);
  const acceptJob = useMutation(api.mutations.jobs.acceptJob);
  const denyJob = useMutation(api.mutations.jobs.denyJob);
  const arriveJob = useMutation(api.mutations.jobs.arriveJob);
  const startJob = useMutation(api.mutations.jobs.startJob);
  const completeJob = useMutation(api.mutations.jobs.completeJob);
  const createForm = useMutation(api.mutations.forms.createFromTemplate);

  const [showDeny, setShowDeny] = useState(false);
  const [denyReason, setDenyReason] = useState("");
  const [showComplete, setShowComplete] = useState(false);
  const [completionNotes, setCompletionNotes] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [completing, setCompleting] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [denying, setDenying] = useState(false);
  const [arriving, setArriving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [toast, setToast] = useFeedbackState<{ message: string; type: "success" | "error" }>();

  if (job === undefined) return <PageLoader />;
  if (job === null) return <div className="text-center py-12 text-gray-500">Job not found</div>;

  if (job?.sharedWorkAccess?.allowed === false) return <div className="max-w-2xl mx-auto"><SharedWorkNotice access={job.sharedWorkAccess} />
      <ExistingWorkReview jobId={job._id} required={job.subscriptionReviewRequired === true} /><Link href="/jobs" className="btn-secondary">{t("navigation.backToJobs")}</Link></div>;

  const acceptance = job.acceptanceStatus ?? "pending";
  const canAccept = job.canCurrentUserExecute && job.subscriptionCanStart !== false && job.status === "scheduled" && acceptance === "pending";
  const canArrive = job.canCurrentUserExecute && job.subscriptionCanStart !== false && (job.status === "confirmed" || job.status === "scheduled") && !job.arrivedAt;
  const hasArrived = !!job.arrivedAt;
  const canStart = job.canCurrentUserExecute && job.subscriptionCanStart !== false && (job.status === "confirmed" || job.status === "rework_requested");
  const isInProgress = job.canCurrentUserExecute && job.status === "in_progress";
  const hasForm = !!job.form;

  const handleStartJob = async () => {
    if (!user) return;
    setStarting(true);
    try {
      await startJob({ jobId: job._id, userId: user._id, sessionToken: getStaffSessionToken() });
      await createForm({
        jobId: job._id,
        companyId: job.companyId,
        cleanerId: user._id,
        sessionToken: getStaffSessionToken(),
      });
      setLocation(`/jobs/${job._id}/form`);
    } finally {
      setStarting(false);
    }
  };

  const handleCompleteJob = async () => {
    if (!user) return;
    setCompleting(true);
    setSubmissionError("");
    try {
      await completeJob({ performedWorkerIds: roster.selected, jobId: job._id, notes: completionNotes || undefined, userId: user._id, sessionToken: getStaffSessionToken() });
      setShowComplete(false);
    } catch (err: any) {
      setSubmissionError(compensationError(err, t));
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <ExistingWorkReview jobId={job._id} required={job.subscriptionReviewRequired === true} />
      <PageHeader
        title={job.property?.name ?? (job as any).propertySnapshot?.name ?? "Job Details"}
        back={{ href: "/jobs", label: t("navigation.backToJobs") }}
      />

      <div className="space-y-4">
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={job.status} />
            <span className="text-sm text-gray-500 capitalize">Maintenance</span>
            {hasArrived && (
              <span className="badge bg-green-100 text-green-700 flex items-center gap-1">
                <MapPinCheck className="w-3 h-3" /> Arrived
              </span>
            )}
          </div>

          <div className="space-y-2 text-sm text-gray-600">
            <div className="flex min-w-0 items-start gap-2">
              <Calendar className="w-4 h-4 flex-shrink-0 text-gray-400" /> <span className="break-words">{job.scheduledDate}
              {job.startTime && ` at ${job.startTime}`}
              </span>
            </div>
            <div className="flex min-w-0 items-start gap-2">
              <Clock className="w-4 h-4 flex-shrink-0 text-gray-400" /> <span>{job.durationMinutes} minutes</span>
            </div>
            <div className="flex min-w-0 items-start gap-2">
              <MapPin className="w-4 h-4 flex-shrink-0 text-gray-400" /> <span className="break-words">{job.property?.address ?? (job as any).propertySnapshot?.address}</span>
            </div>
          </div>

          {(job.property?.accessInstructions || (job as any).propertySnapshot?.accessInstructions) && (
            <div className="p-3 bg-yellow-50 rounded-lg border border-yellow-200">
              <p className="text-sm font-medium text-yellow-800 flex items-center gap-1">
                <Key className="w-4 h-4" /> Access Instructions
              </p>
              <p className="break-words text-sm text-yellow-700 mt-1">{job.property?.accessInstructions ?? (job as any).propertySnapshot?.accessInstructions}</p>
            </div>
          )}

          {job.notes && <p className="break-words whitespace-pre-wrap text-sm text-gray-600 border-t pt-3">{job.notes}</p>}
        </div>

        <AddOnSnapshotList items={(job as any).requiredAddOns} audience="worker" />

        <JobTimeline job={job as any} />
        <WorkerDeclineStatus state={declineState} />
        <JobTimingPanel job={job as any} userId={user?._id} controls />

        {job.form?.ownerNotes && (
          <div className="card">
            <div className="p-3 bg-orange-50 rounded-lg border border-orange-200">
              <p className="text-sm font-medium text-orange-800">Rework notes from owner:</p>
              <p className="text-sm text-orange-700 mt-1">{job.form.ownerNotes}</p>
            </div>
          </div>
        )}


        {acceptance !== "pending" && (
          <div className={`card text-center text-sm font-medium py-3 ${
            acceptance === "accepted" ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-700 border-red-200"
          }`}>
            {acceptance === "accepted" ? "You accepted this job" : "You denied this job"}
          </div>
        )}

        <div className="card space-y-3">
          {canAccept && (
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
              <AsyncButton
                pending={accepting}
                pendingLabel={t("jobs.accepting")}
                onClick={async () => {
                  if (!user) return;
                  setAccepting(true);
                  try {
                    await acceptJob({ jobId: job._id, userId: user._id, sessionToken: getStaffSessionToken() });
                    setToast({ message: "Job accepted", type: "success" });
                  } catch (err: any) {
                    setToast({ message: err.message ?? "Failed to accept", type: "error" });
                  } finally {
                    setAccepting(false);
                  }
                }}
                className="btn-primary touch-target flex-1 flex items-center justify-center gap-2"
              >
                <CheckCircle aria-hidden="true" className="w-4 h-4" /> Accept Job
              </AsyncButton>
              <button
                disabled={declineState === undefined || declineState.latest?.status === "pending"}
                onClick={() => setShowDeny(true)}
                className="btn-danger touch-target flex items-center justify-center gap-2"
              >
                <XCircle className="w-4 h-4" /> {t(declineState?.reviewOnly ? "workerReview.requestDecline" : "jobs.deny")}
              </button>
            </div>
          )}

          {canArrive && !canAccept && (
            <AsyncButton
              pending={arriving}
              pendingLabel={t("common.arriving")}
              onClick={async () => {
                setArriving(true);
                try {
                  await arriveJob({ jobId: job._id, userId: user!._id, sessionToken: getStaffSessionToken() });
                } finally {
                  setArriving(false);
                }
              }}
              className="btn-secondary w-full flex items-center justify-center gap-2 py-3"
            >
              <MapPinCheck aria-hidden="true" className="w-5 h-5" /> I've Arrived
            </AsyncButton>
          )}

          {canStart && (
            <AsyncButton
              pending={starting}
              pendingLabel={t("common.processing")}
              onClick={handleStartJob}
              className="btn-primary w-full flex items-center justify-center gap-2 py-3 text-lg"
            >
              <Play aria-hidden="true" className="w-5 h-5" /> Start Work
            </AsyncButton>
          )}

          {isInProgress && hasForm && (
            <Link href={`/jobs/${job._id}/form`} className="btn-secondary w-full flex items-center justify-center gap-2 py-3 text-lg">
              <Wrench className="w-5 h-5" /> Continue Form
            </Link>
          )}

          {isInProgress && (
            <button
              onClick={() => setShowComplete(true)}
              disabled={job.currentPauseStartedAt !== undefined}
              className={`w-full flex items-center justify-center gap-2 py-3 text-lg ${job.currentPauseStartedAt === undefined ? "btn-primary" : "btn-secondary opacity-60 cursor-not-allowed"}`}
            >
              <CheckCircle className="w-5 h-5" /> Complete Work
            </button>
          )}
          {isInProgress && job.currentPauseStartedAt !== undefined && <p className="text-center text-xs text-amber-700">{t("jobTimer.resumeBeforeComplete")}</p>}

          {job.status === "rework_requested" && (
            <div className="text-center text-sm text-red-600 font-medium py-2">
              Owner has requested rework — tap Start Work to redo.
            </div>
          )}

          {job.status === "submitted" && (
            <div className="text-center text-sm text-gray-500 py-2">
              Waiting for owner review...
            </div>
          )}

          {job.status === "approved" && (
            <div className="text-center text-sm text-green-600 font-medium py-2">
              Job approved! Great work.
            </div>
          )}
        </div>
      </div>

      {showDeny && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">{t(declineState?.reviewOnly ? "workerReview.requestDecline" : "jobs.denyJob")}</h3>
            {declineState?.reviewOnly && <p className="text-sm text-gray-600 mb-3">{t("workerReview.workerHelp")}</p>}
            <textarea
              className="input-field mb-4"
              rows={3}
              maxLength={declineState?.reviewOnly ? 2000 : undefined}
              value={denyReason}
              onChange={(e) => setDenyReason(e.target.value)}
              placeholder="Reason for denying (optional)"
            />
            <div className="flex justify-end gap-3">
              <button onClick={() => setShowDeny(false)} className="btn-secondary">Cancel</button>
              <AsyncButton
                pending={denying}
                pendingLabel={t("jobs.denying")}
                onClick={async () => {
                  if (!user) return;
                  setDenying(true);
                  try {
                    const outcome = await denyJob({ jobId: job._id, reason: denyReason || undefined, userId: user._id, sessionToken: getStaffSessionToken() });
                    setShowDeny(false);
                    setToast({ message: t(outcome?.reviewRequested ? "workerReview.sent" : "jobs.jobDenied"), type: "success" });
                  } catch (err: any) {
                    setToast({ message: err.message ?? "Failed to deny", type: "error" });
                  } finally {
                    setDenying(false);
                  }
                }}
                className="btn-danger"
              >
                {t(declineState?.reviewOnly ? "workerReview.requestDecline" : "jobs.denyJob")}
              </AsyncButton>
            </div>
          </div>
        </div>
      )}

      {showComplete && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">Complete Work</h3>
            <p className="text-sm text-gray-500 mb-3">Add any notes about the maintenance work (optional).</p>
            <textarea
              className="input-field mb-4"
              rows={3}
              value={completionNotes}
              onChange={(e) => setCompletionNotes(e.target.value)}
              placeholder="Notes about the work completed..."
            />
            <div className="flex justify-end gap-3">
              <button onClick={() => setShowComplete(false)} className="btn-secondary">Cancel</button>
              <AsyncButton
                onClick={handleCompleteJob}
                disabled={!roster.selected.length}
                pending={completing}
                pendingLabel={t("common.completing")}
                className="btn-primary flex items-center gap-2"
              >
                <Send aria-hidden="true" className="w-4 h-4" /> Submit
              </AsyncButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

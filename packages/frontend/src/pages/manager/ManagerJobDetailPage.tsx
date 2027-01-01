import {JobTaskExceptions} from "@/components/checklists/TaskExceptions";
import { QualityInspectionPanel } from "@/components/checklists/QualityInspectionPanel";
import { JobRequirementsPanel } from "@/components/checklists/JobRequirementsPanel";
import { AssignmentSummary } from "@/components/AssignmentSummary";
import { SharedWorkNotice } from "@/components/SharedWorkNotice";
import { WorkerDeclineReviews } from "@/components/WorkerDeclineReviews";
import { useAttachmentUpload } from "@/hooks/useAttachmentUpload";
import { JobCompensation } from "@/components/payments/JobCompensation";
import { useFeedbackState } from "@/components/ui/FeedbackProvider";
import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { JobTimeline } from "@/components/JobTimeline";
import { JobInvoiceBillingPanel } from "@/components/owner/JobInvoiceBillingPanel";
import { ResidentialInvoicePanel } from "@/components/owner/ResidentialInvoicePanel";
import { ServicePricingPanel } from "@/components/owner/ServicePricingPanel";
import { JobTimingPanel } from "@/components/JobTimingPanel";
import { AddOnSnapshotList } from "@/components/AddOnSnapshotList";
import { CancelJobDialog } from "@/components/CancelJobDialog";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "wouter";
import {
  Calendar,
  Clock,
  MapPin,
  Key,
  Users,
  FileText,
  Image,
  ClipboardCheck,
  Upload,
  X,
  XCircle,
  AlertTriangle,
  Star,
  Flag,
} from "lucide-react";

export function ManagerJobDetailPage() {
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  const { t } = useTranslation();

  const jobId = params.id as Id<"jobs">;

  const job = useQuery(
    api.queries.jobs.get,
    user ? { jobId, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const inspections = useQuery(
    api.queries.inspections.getByJob,
    user && job ? { jobId, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const inspectionSummary = useQuery(
    api.queries.inspections.getSummary,
    user && job ? { jobId, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const submitInspection = useMutation(api.mutations.inspections.submit);
  const uploadAttachment = useAttachmentUpload();
  const resolveRedFlag = useMutation(api.mutations.redFlags.managerResolveRedFlag);
  const updateLifecycle = useMutation(api.mutations.redFlags.managerUpdateLifecycle);
  const cancelJob = useMutation(api.mutations.jobs.cancel);
  const approveForm = useMutation(api.mutations.forms.approve);
  const requestRework = useMutation(api.mutations.forms.requestRework);
  const [showCancel, setShowCancel] = useState(false);

  // Inspection form state
  const [showForm, setShowForm] = useState(false);
  const [score, setScore] = useState(7);
  const [severity, setSeverity] = useState<"none" | "low" | "medium" | "high" | "critical">("none");
  const [notes, setNotes] = useState("");
  const [issues, setIssues] = useState("");
  const [photoUploads, setPhotoUploads] = useState<Array<{ storageId: Id<"_storage">; uploadIntentId: Id<"attachmentUploadIntents"> }>>([]);
  const photoIds = photoUploads.map(upload => upload.storageId);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resolvingFlag, setResolvingFlag] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [toast, setToast] = useFeedbackState<{ message: string; type: "success" | "error" }>();


  if (job === undefined) return <PageLoader />;
  if (job === null)
    return (
      <div className="text-center py-12 text-gray-500">{t("jobs.jobNotFound")}</div>
    );

  const sharedWorkAllowed = job.sharedWorkAccess?.allowed !== false;
  const acceptance = job.acceptanceStatus ?? "pending";
  const property = job.property ?? (job as any).propertySnapshot;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !user) return;
    setUploading(true);
    try {
      for (const file of Array.from(e.target.files) as File[]) {
        const upload = await uploadAttachment({ kind: "inspectionPhoto", jobId }, file, getStaffSessionToken());
        setPhotoUploads(prev => [...prev, upload]);
      }
    } catch {
      setToast({ message: "Failed to upload photo", type: "error" });
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async () => {
    if (!user) return;
    setSubmitting(true);
    try {
      const issueList = issues
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      await submitInspection({
        sessionToken: getStaffSessionToken(),
        userId: user._id,
        jobId,
        readinessScore: score,
        severity,
        notes: notes.trim() || undefined,
        issues: issueList.length > 0 ? issueList : undefined,
        photoStorageIds: photoIds.length > 0 ? photoIds : undefined,
        photoUploadIntentIds: photoUploads.length > 0 ? photoUploads.map(upload => upload.uploadIntentId) : undefined,
      });
      setShowForm(false);
      setScore(7);
      setSeverity("none");
      setNotes("");
      setIssues("");
      setPhotoUploads([]);
      setToast({ message: t("inspection.submitted"), type: "success" });
    } catch (err: any) {
      setToast({ message: err.message ?? t("common.failed"), type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const severityColor = (sev: string) => {
    switch (sev) {
      case "critical": return "bg-red-100 text-red-700";
      case "high": return "bg-orange-100 text-orange-700";
      case "medium": return "bg-yellow-100 text-yellow-700";
      case "low": return "bg-blue-100 text-blue-700";
      case "none": return "bg-gray-100 text-gray-600";
      default: return "bg-green-100 text-green-700";
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      {/* Toast */}

      <SharedWorkNotice access={job?.sharedWorkAccess} />
      {job.sharedWorkAccess?.allowed !== false && <WorkerDeclineReviews jobId={job._id} />}
      <PageHeader
        title={property?.name ?? t("jobs.jobDetails")}
        back={{ href: "/jobs", label: t("navigation.backToJobs") }}
        action={<div className="flex flex-wrap gap-2">
          {(job as any).canCurrentUserExecute && !["cancelled", "submitted", "approved"].includes(job.status) && (
            <Link href={`/jobs/${job._id}/work`} className="btn-primary flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4" /> {t("jobs.openChecklist")}
            </Link>
          )}
          {sharedWorkAllowed && user?.canCreateJobs && !['cancelled', 'submitted', 'approved'].includes(job.status) && (
            <button className="btn-danger flex items-center gap-2" onClick={() => setShowCancel(true)}>
              <XCircle className="w-4 h-4" /> {t("jobs.cancelJob")}
            </button>
          )}
          {sharedWorkAllowed && user?.canCreateJobs && <Link href={`/jobs/${job._id}/edit`} className="btn-secondary">Edit Job</Link>}
        </div>}
      />

      <div className="space-y-4">
        {sharedWorkAllowed && <JobCompensation jobId={job._id} />}
        {sharedWorkAllowed && <ServicePricingPanel recurring={Boolean(job.recurringFinancialSource)} jobId={job._id} commercial={Boolean(job.commercialAccountId)} />}
        {sharedWorkAllowed && <JobInvoiceBillingPanel job={job} />}
        {sharedWorkAllowed && !job.commercialAccountId && !job.recurringFinancialSource && <ResidentialInvoicePanel jobId={job._id} />}
        {/* Status & Type + Inspection Summary Badge */}
        <div className="card space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge status={job.status} />
            {acceptance !== "pending" && (
              <StatusBadge status={acceptance} />
            )}
            <span className="text-sm text-gray-500 capitalize">
              {job.type.replace(/_/g, " ")}
            </span>
            {inspectionSummary && inspectionSummary.count > 0 && (
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${severityColor(inspectionSummary.latestSeverity ?? "none")}`}>
                <ClipboardCheck className="w-3 h-3" />
                {t("quality.readinessTitle")} {inspectionSummary.latestScore}/10
                {inspectionSummary.latestSeverity !== "none" && (
                  <Flag className="w-3 h-3" />
                )}
              </span>
            )}
          </div>

          {/* Schedule Info */}
          <div className="space-y-2 text-sm text-gray-600">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-gray-400" />{" "}
              {job.scheduledDate}
              {job.startTime && ` at ${job.startTime}`}
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-gray-400" />{" "}
              {job.durationMinutes} {t("common.minutes")}
            </div>
            {property?.address && (
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-gray-400" />{" "}
                {property.address}
              </div>
            )}
          </div>

          {/* Access Instructions */}
          {property?.accessInstructions && (
            <div className="p-3 bg-yellow-50 rounded-lg border border-yellow-200">
              <p className="text-sm font-medium text-yellow-800 flex items-center gap-1">
                <Key className="w-4 h-4" /> {t("jobs.accessInstructions")}
              </p>
              <p className="text-sm text-yellow-700 mt-1">
                {property.accessInstructions}
              </p>
            </div>
          )}

          {/* Notes */}
          {job.acceptedServiceSnapshot && <div className="border-t pt-3"><h3 className="text-sm font-medium">{t("proposalActivation.publicScope")}</h3><p className="whitespace-pre-wrap break-words text-sm">{job.acceptedServiceSnapshot.publicScope}</p></div>}
          {job.notes && (
            <p className="text-sm text-gray-600 border-t pt-3">
              {job.notes}
            </p>
          )}
          {user?.canCreateJobs && job.customerChargeCents !== undefined && <p className="text-sm text-gray-600">{t("quick.customerCharge")}: ${(job.customerChargeCents / 100).toFixed(2)}</p>}
          {user?.canCreateJobs && job.serviceContactSnapshot && <p className="text-sm text-gray-600 break-words">{t("quick.currentContact")}: {[job.serviceContactSnapshot.name, job.serviceContactSnapshot.phone, job.serviceContactSnapshot.email].filter(Boolean).join(" · ")}</p>}
        </div>

        <AddOnSnapshotList items={(job as any).requiredAddOns} audience="worker" />

        <div className="card text-sm text-gray-600"><AssignmentSummary job={job} /></div>

        {/* Timeline */}
        <JobTimeline job={job as any} />
        <JobRequirementsPanel jobId={job._id} status={job.status} hasForm={Boolean(job.form)} />
        {job.sharedWorkAccess?.allowed !== false && <QualityInspectionPanel jobId={job._id} />}
        {job.form && <JobTaskExceptions jobId={job._id}/>}
        <JobTimingPanel job={job as any} />

        {/* Form Submission Info */}
        {job.form && (
          <div className="card">
            <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
              <FileText className="w-4 h-4" /> {t("inspection.formSubmission")}
            </h3>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-gray-500">{t("inspection.statusLabel")}</span>
                <StatusBadge
                  status={job.form.status}
                  className="text-[10px]"
                />
              </div>
              {job.form.cleanerScore !== undefined && (
                <div className="flex items-center gap-2">
                  <span className="text-gray-500">{t("inspection.cleanerScore")}</span>
                  <span className="font-medium">
                    {job.form.cleanerScore}%
                  </span>
                </div>
              )}
              {job.form.finalPass !== undefined && (
                <div className="flex items-center gap-2">
                  <span className="text-gray-500">{t("inspection.finalPass")}</span>
                  <span
                    className={
                      job.form.finalPass
                        ? "text-green-600 font-medium"
                        : "text-red-600 font-medium"
                    }
                  >
                    {job.form.finalPass ? "Yes" : "No"}
                  </span>
                </div>
              )}
              {/* Photos */}
              {job.form.photoUrls && job.form.photoUrls.length > 0 && (
                <div>
                  <p className="text-gray-500 flex items-center gap-1 mb-2">
                    <Image className="w-3.5 h-3.5" />{" "}
                    {job.form.photoUrls.length} {t("inspection.photoCount", { count: job.form.photoUrls.length })}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {job.form.photoUrls.map((url: string, i: number) => (
                      <img
                        key={i}
                        src={url}
                        alt={`Job photo ${i + 1}`}
                        className="w-full h-24 object-cover rounded-lg border"
                      />
                    ))}
                  </div>
                </div>
              )}
              {/* Rework notes */}
              {job.form.ownerNotes && (
                <div className="p-3 bg-orange-50 rounded-lg border border-orange-200">
                  <p className="text-sm font-medium text-orange-800">
                    {t("inspection.reworkNotes")}
                  </p>
                  <p className="text-sm text-orange-700 mt-1">
                    {job.form.ownerNotes}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Inspection Action ──────────────────────────────────── */}
        {inspectionSummary && inspectionSummary.count > 0 && !inspectionSummary.inspectionCycleOpen && job.status !== "approved" && job.status !== "cancelled" && (
          <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-center">
            <p className="text-sm text-gray-600 flex items-center justify-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-gray-400" />
              {t("inspection.cycleClosed")}
            </p>
          </div>
        )}
        {sharedWorkAllowed && job.status === "submitted" && job.form?.status === "submitted" && (user?.canApproveForms || user?.canRequestRework) && (
          <div className="card space-y-2">
            <h3 className="font-semibold">{t("inspection.completedWorkReview")}</h3>
            <div className="flex flex-wrap gap-2">
              {user?.canApproveForms && <button className="btn-primary" onClick={async () => {
                try { await approveForm({ formId: job.form._id, userId: user._id, sessionToken: getStaffSessionToken() }); setToast({ message: t("inspection.workApproved"), type: "success" }); }
                catch (err: any) { setToast({ message: err.message ?? t("common.failed"), type: "error" }); }
              }}>{t("inspection.approveCompletedWork")}</button>}
              {user?.canRequestRework && <button className="btn-secondary" onClick={async () => {
                const reworkNotes = window.prompt(t("inspection.describeRework"));
                if (!reworkNotes?.trim()) return;
                try { await requestRework({ formId: job.form._id, notes: reworkNotes.trim(), userId: user._id, sessionToken: getStaffSessionToken() }); setToast({ message: t("inspection.reworkRequested"), type: "success" }); }
                catch (err: any) { setToast({ message: err.message ?? t("common.failed"), type: "error" }); }
              }}>{t("jobs.requestRework")}</button>}
            </div>
          </div>
        )}
        {job.sharedWorkAccess?.allowed !== false && job.status !== "cancelled" && inspectionSummary?.formalState !== "draft" && (!inspectionSummary || inspectionSummary.count === 0 && !inspectionSummary.formalState || inspectionSummary.inspectionCycleOpen) && !showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            <ClipboardCheck className="w-4 h-4" /> {t("inspection.submitHouseCheck")}
          </button>
        )}

        {/* ── Inspection Form ──────────────────────────────────── */}
        {sharedWorkAllowed && job.status !== "cancelled" && showForm && (
          <div className="card border-blue-200">
            <h3 className="font-semibold text-blue-700 flex items-center gap-2 mb-4">
              <ClipboardCheck className="w-5 h-5" /> {t("quality.readinessTitle")}
            </h3>

            <div className="space-y-4">
              {/* Readiness Score */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t("inspection.readinessScore")}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={score}
                    onChange={(e) => setScore(Number(e.target.value))}
                    className="flex-1"
                  />
                  <span className="flex items-center gap-1 text-lg font-bold text-blue-700 min-w-[3rem] justify-center">
                    <Star className="w-4 h-4" /> {score}/10
                  </span>
                </div>
              </div>

              {/* Red Flags */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t("inspection.redFlags")}
                </label>
                <p className="text-xs text-gray-500 mb-2">
                  {t("inspection.redFlagsHelper")}
                </p>
                <div className="flex gap-2 flex-wrap">
                  {(["none", "low", "medium", "high", "critical"] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setSeverity(s)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                        severity === s
                          ? severityColor(s) + " border-current"
                          : "bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100"
                      }`}
                    >
                      {t(`severity.${s}`)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t("inspection.notes")}
                </label>
                <textarea
                  className="input-field"
                  rows={3}
                  placeholder={t("inspection.notesPlaceholder")}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {/* Issues */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t("inspection.issues")}
                </label>
                <textarea
                  className="input-field"
                  rows={3}
                  placeholder={t("inspection.issuesPlaceholder")}
                  value={issues}
                  onChange={(e) => setIssues(e.target.value)}
                />
              </div>

              {/* Photos */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t("inspection.photos")}
                </label>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-gray-300 cursor-pointer hover:bg-gray-50 text-sm text-gray-600">
                  <Upload className="w-4 h-4" />
                  {uploading ? t("inspection.uploading") : t("inspection.addPhotos")}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handlePhotoUpload}
                    disabled={uploading}
                  />
                </label>
                {photoIds.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">
                    {photoIds.length} {t("inspection.photosAttached")}
                  </p>
                )}
              </div>

              {/* Actions */}
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => {
                    setShowForm(false);
                    setPhotoUploads([]);
                  }}
                  className="btn-secondary flex-1"
                >
                  {t("common.cancel")}
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="btn-primary flex-1 flex items-center justify-center gap-2"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  {submitting ? t("common.saving") : t("inspection.submit")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Cleaner Red Flags ──────────────────────────────── */}
        {job.redFlags && job.redFlags.length > 0 && (
          <div className="card border-red-200">
            <h3 className="text-sm font-semibold text-red-700 mb-3 flex items-center gap-2">
              <Flag className="w-4 h-4" /> {t("inspection.cleanerRedFlags")} ({job.redFlags.length})
            </h3>
            <div className="space-y-2">
              {job.redFlags.map((flag: any) => (
                <div key={flag._id} className="p-2.5 rounded-lg bg-red-50 border border-red-100">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${severityColor(flag.severity)}`}>
                      {t(`severity.${flag.severity}`)}
                    </span>
                    <span className="text-xs font-medium capitalize text-gray-600">{flag.category}</span>
                    <StatusBadge status={flag.status} className="text-[10px]" />
                  </div>
                  <p className="text-sm text-gray-700">{flag.note}</p>
                  {/* Manager lifecycle actions */}
                  {sharedWorkAllowed && user && (user as any).canResolveRedFlags && flag.status !== "resolved" && flag.status !== "wont_fix" && (
                    <div className="mt-2">
                      {resolvingFlag === flag._id ? (
                        <div className="flex gap-2 items-center">
                          <input
                            type="text"
                            className="input-field text-sm flex-1"
                            placeholder={t("inspection.resolveNotePlaceholder")}
                            value={resolveNote}
                            onChange={(e) => setResolveNote(e.target.value)}
                            autoFocus
                          />
                          <button
                            className="btn-primary text-xs px-2 py-1"
                            onClick={async () => {
                              try {
                                await resolveRedFlag({ flagId: flag._id, userId: user._id, sessionToken: getStaffSessionToken(), note: resolveNote.trim() || undefined });
                                setResolvingFlag(null);
                                setResolveNote("");
                                setToast({ message: t("inspection.flagResolved"), type: "success" });
                              } catch (err: any) {
                                setToast({ message: err.message ?? t("common.failed"), type: "error" });
                              }
                            }}
                          >
                            {t("common.confirm")}
                          </button>
                          <button className="btn-secondary text-xs px-2 py-1" onClick={() => { setResolvingFlag(null); setResolveNote(""); }}>
                            {t("common.cancel")}
                          </button>
                        </div>
                      ) : (
                        <div className="flex gap-2 items-center flex-wrap">
                          {flag.status !== "in_progress" && (
                            <button
                              className="text-xs text-blue-600 hover:text-blue-700 font-medium"
                              onClick={async () => {
                                try {
                                  await updateLifecycle({ flagId: flag._id, userId: user._id, sessionToken: getStaffSessionToken(), status: "in_progress" });
                                  setToast({ message: t("redFlags.markedInProgress"), type: "success" });
                                } catch (err: any) {
                                  setToast({ message: err.message ?? t("common.failed"), type: "error" });
                                }
                              }}
                            >
                              {t("redFlags.markInProgress")}
                            </button>
                          )}
                          <button
                            className="text-xs text-green-600 hover:text-green-700 font-medium"
                            onClick={() => setResolvingFlag(flag._id)}
                          >
                            {t("inspection.resolveFlag")}
                          </button>
                          <button
                            className="text-xs text-gray-500 hover:text-gray-600 font-medium"
                            onClick={async () => {
                              try {
                                await updateLifecycle({ flagId: flag._id, userId: user._id, sessionToken: getStaffSessionToken(), status: "wont_fix" });
                                setToast({ message: t("redFlags.markedWontFix"), type: "success" });
                              } catch (err: any) {
                                setToast({ message: err.message ?? t("common.failed"), type: "error" });
                              }
                            }}
                          >
                            {t("redFlags.wontFix")}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Inspection History ──────────────────────────────── */}
        {inspections && inspections.length > 0 && (
          <div className="card">
            <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4" /> {t("quality.readinessTitle")} ({inspections.length})
            </h3>
            <div className="space-y-3">
              {inspections.map((ins) => (
                <div
                  key={ins._id}
                  className="p-3 bg-gray-50 rounded-lg border border-gray-200"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-900">
                        {ins.managerName}
                      </span>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${severityColor(ins.severity)}`}>
                        <Flag className="w-3 h-3" />
                        {t(`severity.${ins.severity}`)}
                      </span>
                    </div>
                    <span className="flex items-center gap-1 text-sm font-bold text-blue-700">
                      <Star className="w-3.5 h-3.5" /> {ins.readinessScore}/10
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 mb-2">
                    {new Date(ins.createdAt).toLocaleString()}
                  </p>
                  {ins.notes && (
                    <p className="text-sm text-gray-600 mb-2">{ins.notes}</p>
                  )}
                  {ins.issues && ins.issues.length > 0 && (
                    <div className="mb-2">
                      <p className="text-xs font-medium text-gray-500 mb-1">
                        {t("inspection.issuesFound")}
                      </p>
                      <ul className="space-y-1">
                        {ins.issues.map((issue: string, idx: number) => (
                          <li
                            key={idx}
                            className="text-sm text-gray-600 flex items-start gap-1.5"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 mt-0.5 flex-shrink-0" />
                            {issue}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {ins.photoUrls && ins.photoUrls.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      {ins.photoUrls.map((url: string, i: number) => (
                        <img
                          key={i}
                          src={url}
                          alt={`Inspection photo ${i + 1}`}
                          className="w-full h-20 object-cover rounded-lg border"
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <CancelJobDialog open={sharedWorkAllowed && showCancel} onOpenChange={setShowCancel} onConfirm={async (reason, notes) => {
        if (!user) return;
        await cancelJob({ jobId, reason, notes, userId: user._id, sessionToken: getStaffSessionToken() });
        setToast({ message: t("jobs.cancelledSuccess"), type: "success" });
      }} />
    </div>
  );
}

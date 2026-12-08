import {collaborationMessage} from "@/lib/collaborationError";
import { groupExecutionSections, remainingTaskRequirements } from "../../../../../convex/lib/checklistTaskPolicies";
import { TaskRequirementDetails } from "@/components/checklists/TaskRequirementDetails";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
import { SharedWorkNotice } from "@/components/SharedWorkNotice";
import { useAttachmentUpload } from "@/hooks/useAttachmentUpload";
import { useTranslation } from "react-i18next";
import { compensationError } from "@/components/payments/compensationErrors";
import { usePerformedWorkers, PerformedWorkerPicker } from "@/components/payments/PerformedWorkerPicker";
import { useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Id } from "../../../../../convex/_generated/dataModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { PageLoader, LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useParams, useLocation, Link } from "wouter";
import { Check, Send, ImagePlus, ChevronLeft, MessageSquare } from "lucide-react";

export function MaintenanceFormPage() {
  const { refreshKey } = useWorkspaceRestriction();
  const { t } = useTranslation();
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  const job = useQuery(api.queries.jobs.get,
    user ? { refreshKey, jobId: params.id as Id<"jobs">, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const form = useQuery(
    api.queries.forms.getByJob,
    job && user ? { jobId: job._id, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const formItems = useQuery(
    api.queries.forms.getItems,
    form && user ? { formId: form._id, userId: user._id, sessionToken: getStaffSessionToken() } : "skip"
  );

  const roster = usePerformedWorkers(params.id as Id<"jobs">, Boolean(job?.canCurrentUserExecute));
  const updateItem = useMutation(api.mutations.forms.updateItem);
  const addContribution=useMutation(api.collaborativeExecution.add);
  const [taskError,setTaskError]=useState("");
  const noteBusy=useRef(false),noteOperation=useRef<string|null>(null);
  const submitForm = useMutation(api.mutations.forms.submit);
  const uploadAttachment = useAttachmentUpload();
  const addPhoto = useMutation(api.mutations.forms.addPhoto);

  const [showNoteFor, setShowNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [taskUploads, setTaskUploads] = useState(0);
  const [costEstimate, setCostEstimate] = useState("");
  const [vendor, setVendor] = useState("");

  if (job?.sharedWorkAccess?.allowed === false) return <div className="max-w-2xl mx-auto"><SharedWorkNotice access={job.sharedWorkAccess} /><Link href="/jobs" className="btn-secondary">{t("navigation.backToJobs")}</Link></div>;

  if (!user || job === undefined || form === undefined || formItems === undefined) {
    return <PageLoader />;
  }

  if (!job || !form) {
    return <div className="text-center py-12 text-gray-500">Form not found</div>;
  }

  const totalItems = formItems.length;
  const completedItems = formItems.filter((i) => i.completed).length;
  const allComplete = remainingTaskRequirements(formItems) === 0;
  const photoCount = (form as any).photoStorageIds?.length ?? 0;

  const handleToggleItem = async (
    itemId: Id<"formItems">,
    completed: boolean,
  ) => {
    try {
      await updateItem({
        itemId,
        completed: !completed,
        expectedRevision:
          formItems.find((i) => i._id === itemId)?.completionRevision ?? 0,
        operationId: crypto.randomUUID(),
        userId: user!._id,
        sessionToken: getStaffSessionToken(),
      });
      setTaskError("");
    } catch (e) {
      setTaskError(collaborationMessage(e, t));
    }
  };

  const handleSaveNote = async (itemId: Id<"formItems">) => {
    if (noteBusy.current) return;
    noteBusy.current = true;
    noteOperation.current ??= crypto.randomUUID();
    try {
      await addContribution({
        itemId,
        kind: "note",
        note: noteText,
        operationId: noteOperation.current,
        sessionToken: getStaffSessionToken(),
      });
      setShowNoteFor(null);
      setNoteText("");
      noteOperation.current = null;
      setTaskError("");
    } catch (e) {
      setTaskError(collaborationMessage(e, t));
    } finally {
      noteBusy.current = false;
    }
  };

  const handlePhotoUpload = async (file: File) => {
    if (!form) return;
    setUploadingPhoto(true);
    try {
      const upload = await uploadAttachment({ kind: "formPhoto", formId: form._id }, file, getStaffSessionToken());
      await addPhoto({ formId: form._id, photoStorageId: upload.storageId, uploadIntentId: upload.uploadIntentId, userId: user!._id, sessionToken: getStaffSessionToken() });
    } catch (err) {
      console.error(err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmissionError("");
    try {
      const parsedCost = parseFloat(costEstimate);
      await submitForm({
        performedWorkerIds: roster.selected,
        formId: form._id,
        userId: user!._id,
        sessionToken: getStaffSessionToken(),
        ...(Number.isFinite(parsedCost) && parsedCost > 0 ? { maintenanceCost: parsedCost } : {}),
        ...(vendor.trim() ? { maintenanceVendor: vendor.trim() } : {}),
      });
      setLocation(`/jobs/${job._id}`);
    } catch (err) {
      setSubmissionError(compensationError(err, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto pb-8">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => setLocation(`/jobs/${job._id}`)} className="p-2 hover:bg-gray-100 rounded-lg">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold">Maintenance Checklist</h1>
      </div>

      {taskError&&<p role="alert" className="text-red-700">{taskError}</p>}
      {/* Progress */}
      <div className="mb-4">
        <div className="flex items-center justify-between text-sm mb-1">
          <span className="font-medium text-gray-700">Progress</span>
          <span className="text-gray-500">{completedItems}/{totalItems}</span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-2">
          <div
            className="bg-primary-500 h-2 rounded-full transition-all"
            style={{ width: `${totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0}%` }}
          />
        </div>
      </div>

      {/* Checklist */}
      <div className="space-y-2 mb-6">
        {groupExecutionSections(formItems).map(group => <section key={group.key} className="space-y-2"><h2 className="font-semibold">{group.items[0]?.periodic && <span>{t("periodic.section", { name: group.items[0].periodic.name, slot: group.items[0].periodic.slotName })} · </span>}{group.items[0]?.addOn && <span>{t("addonChecklists.section", { name: group.items[0].addOn.name })}{group.items[0].addOn.quantity !== undefined ? ` ×${group.items[0].addOn.quantity} ${group.items[0].addOn.unitLabel ?? ""}` : ""} · </span>}{group.label}</h2>{group.items.map((item) => (
          <div key={item._id} className="card py-3 px-4">
            <div className="flex items-center gap-3">
              <button
                aria-label={item.itemName} aria-pressed={item.completed} disabled={item.completed&&item.completionConfirmation?.confirmedById!==user._id}
                onClick={() => handleToggleItem(item._id, item.completed)}
                className={`w-11 h-11 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                  item.completed
                    ? "bg-primary-500 border-primary-500 text-white"
                    : "border-gray-300"
                }`}
              >
                {item.completed && <Check className="w-4 h-4" />}
              </button>
              <span className={`min-w-0 flex-1 break-words text-sm ${item.completed ? "text-gray-700" : "text-gray-500"}`}>
                {item.itemName}
              </span>
              <button
                disabled={item.notesAllowed === false} aria-label={t("checklists.addNote")}
                onClick={() => { setShowNoteFor(item._id); setNoteText("");noteOperation.current=null; }}
                className={`min-h-11 min-w-11 p-1.5 rounded ${item.note ? "text-blue-500" : "text-gray-300 hover:text-gray-500"}`}
              >
                <MessageSquare className="w-4 h-4" />
              </button>
            </div>
            <TaskRequirementDetails item={item} onPendingChange={pending => setTaskUploads(count => Math.max(0, count + (pending ? 1 : -1)))} />
          </div>
        ))}</section>)}
      </div>

      {/* Photos */}
      <div className="card mb-6">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2 mb-3">
          <ImagePlus className="w-5 h-5 text-gray-400" /> Attach Photos (Optional)
        </h3>
        {photoCount > 0 && (
          <p className="text-sm text-green-600 font-medium mb-2">{photoCount} photo(s) attached</p>
        )}
        <label className={`btn-secondary inline-flex items-center gap-2 cursor-pointer ${uploadingPhoto ? "opacity-50" : ""}`}>
          {uploadingPhoto ? <LoadingSpinner size="sm" /> : <ImagePlus className="w-4 h-4" />}
          {uploadingPhoto ? "Uploading..." : "Add Photo"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={uploadingPhoto}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handlePhotoUpload(file);
            }}
          />
        </label>
      </div>

      {/* Cost & Vendor */}
      <div className="card mb-6 space-y-3">
        <h3 className="font-semibold text-gray-900 text-sm">Cost & Vendor (Optional)</h3>
        <div className="flex gap-3">
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-500 mb-1">Estimated Cost ($)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={costEstimate}
              onChange={(e) => setCostEstimate(e.target.value)}
              placeholder="0.00"
              className="input text-sm w-full"
            />
          </div>
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-500 mb-1">Vendor / Who Fixed It</label>
            <input
              type="text"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="e.g. ABC Plumbing"
              className="input text-sm w-full"
            />
          </div>
        </div>
      </div>

      {submissionError && <p role="alert" className="text-red-600">{submissionError}</p>}
      <PerformedWorkerPicker {...roster} />
      {/* Submit */}
      <button
        onClick={handleSubmit}
        disabled={!roster.selected.length || submitting || !allComplete || uploadingPhoto || taskUploads > 0 || job.canCurrentUserSubmit !== true}
        className="btn-primary w-full flex items-center justify-center gap-2 py-3 text-lg"
      >
        {submitting ? <LoadingSpinner size="sm" /> : <Send className="w-5 h-5" />}
        Submit for Review
      </button>
      {!allComplete && (
        <p className="text-xs text-gray-500 text-center mt-2">{t("checklists.requirementsRemaining")}</p>
      )}

      {/* Note modal */}
      {showNoteFor && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center">
          <div className="bg-white rounded-t-xl sm:rounded-xl p-6 w-full max-w-md">
            <h3 className="font-semibold mb-3">Add Note</h3>
            <textarea
              className="input-field"
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add a note..."
              autoFocus
            />
            <div className="flex justify-end gap-3 mt-4">
              <button onClick={() => setShowNoteFor(null)} className="btn-secondary">Cancel</button>
              <button onClick={() => handleSaveNote(showNoteFor as Id<"formItems">)} className="btn-primary">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

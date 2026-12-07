import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useAuth } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ChecklistPreview } from "./ChecklistPreview";

export function JobRequirementsPanel(props: { jobId: Id<"jobs">; status: string; hasForm: boolean }) {
  const { user } = useAuth();
  if (!(user?.role === "owner" || user?.role === "manager" && user.canManageBusinessConfiguration) || !["scheduled", "confirmed"].includes(props.status)) return null;
  return <ErrorBoundary><JobRequirements {...props} /></ErrorBoundary>;
}
function JobRequirements({ jobId, hasForm }: { jobId: Id<"jobs">; hasForm: boolean }) {
  const { user, sessionToken } = useAuth(); const { t, i18n } = useTranslation();
  const args = { sessionToken, userId: user!._id, jobId };
  const saved = useQuery(api.jobRequirements.get, args);
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => { const timer = setInterval(() => setMinute(Math.floor(Date.now() / 60000)), 60000); return () => clearInterval(timer); }, []);
  const preview = useQuery(api.jobRequirements.previewRefresh, { ...args, refreshMinute: minute });
  const refresh = useMutation(api.jobRequirements.refresh);
  const [expanded, setExpanded] = useState(false); const [reviewing, setReviewing] = useState(false);
  const [confirmation, setConfirmation] = useState<{ snapshotId: Id<"jobExecutionSnapshots"> | null; version: string; requestId: string } | null>(null);
  const [pending, setPending] = useState(false); const lock = useRef(false);
  const [message, setMessage] = useState(""); const [error, setError] = useState("");
  if (saved === undefined || !preview) return <section className="card my-5"><h2 className="font-semibold">{t("jobRequirements.title")}</h2><p role="status" className="mt-2 text-sm text-gray-500">{t("checklists.loading")}</p></section>;
  const canSchedule = user?.role === "owner" || user?.canManageSchedule === true;
  return <section className="card my-5 space-y-4">
    <div><h2 className="text-lg font-semibold">{t("jobRequirements.title")}</h2><p className="mt-1 text-sm text-gray-600">{saved ? t("jobRequirements.savedHelp") : t(hasForm ? "jobRequirements.legacyPrepared" : "jobRequirements.legacy")}</p></div>
    {saved && <><p className="text-sm font-medium text-primary-700">{t(`propertyStandards.source.${saved.source}`)}</p><p className="text-xs text-gray-500">{t("jobRequirements.savedAt", { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(saved.capturedAt) })}</p>
      <button className="btn-secondary touch-target" onClick={() => setExpanded(value => !value)}>{t(expanded ? "common.close" : "jobRequirements.viewSaved")}</button>
      {expanded && <ChecklistPreview sections={saved.sections} requiresPropertyConditionCheck={saved.requiresPropertyConditionCheck} referenceContext={{ kind: "job", jobId }} />}</>}
    {preview.reason && <p className="text-sm text-gray-500">{t(`jobRequirements.unavailable.${preview.reason}`)}</p>}
    {!preview.reason && preview.applicable && canSchedule && <>
      <p className="text-sm text-gray-600">{t(preview.differs ? "jobRequirements.newAvailable" : "jobRequirements.upToDate")}</p>
      <button className="btn-secondary touch-target" disabled={pending} onClick={() => { setReviewing(value => !value); setError(""); }}>{t("jobRequirements.reviewUpdate")}</button>
      {reviewing && <div className="space-y-4 rounded-lg border border-primary-200 bg-primary-50/40 p-4">
        <div><h3 className="font-semibold">{t("jobRequirements.currentStandard")}</h3><p className="mt-1 text-sm text-primary-700">{t(`propertyStandards.source.${preview.applicable.source}`)}</p><p className="break-words font-medium">{preview.applicable.source === "system" ? t("propertyStandards.systemName") : preview.applicable.name}</p></div>
        <p className="text-sm text-gray-600">{t("jobRequirements.updateHelp")}</p>
        <details><summary className="cursor-pointer py-2 text-sm font-medium">{t("checklists.preview")}</summary><ChecklistPreview sections={preview.applicable.sections} referenceRevisions={preview.applicable.referenceRevisions} referenceContext={{ kind: "configuration", revisionId: preview.applicable.revisionId ?? undefined }} requiresPropertyConditionCheck={preview.applicable.requiresPropertyConditionCheck} /></details>
        <button className="btn-primary touch-target" disabled={pending} onClick={() => setConfirmation({ snapshotId: saved?.snapshotId ?? null, version: preview.applicable!.version, requestId: crypto.randomUUID() })}>{t("jobRequirements.update")}</button>
      </div>}
    </>}
    {message && <p role="status" className="text-sm text-green-800">{message}</p>}{error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    <ConfirmDialog open={Boolean(confirmation)} onOpenChange={open => { if (!open) setConfirmation(null); }} title={t("jobRequirements.update")}
      description={t("jobRequirements.confirmHelp")} confirmLabel={t("jobRequirements.update")} loading={pending} onConfirm={async () => {
        if (lock.current || !confirmation) return; lock.current = true; setPending(true); setError("");
        try { await refresh({ ...args, expectedSnapshotId: confirmation.snapshotId, expectedApplicableVersion: confirmation.version, requestId: confirmation.requestId }); setMessage(t("jobRequirements.updated")); setReviewing(false); }
        catch { setError(t("jobRequirements.changed")); setMinute(value => value + 1); }
        finally { setConfirmation(null); setPending(false); lock.current = false; }
      }} />
  </section>;
}

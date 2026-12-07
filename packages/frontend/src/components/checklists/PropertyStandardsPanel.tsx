import { useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { useAuth } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ChecklistEditor } from "./ChecklistEditor";
import { ChecklistPreview } from "./ChecklistPreview";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";

export function PropertyStandardsPanel(props: { propertyId: Id<"properties">; propertyName: string; active: boolean; onEditingChange?: (editing: boolean) => void }) {
  const { user } = useAuth();
  if (!(user?.role === "owner" || user?.role === "manager" && user.canManageBusinessConfiguration)) return null;
  return <ErrorBoundary><PropertyStandards {...props} /></ErrorBoundary>;
}
function PropertyStandards(props: { propertyId: Id<"properties">; propertyName: string; active: boolean; onEditingChange?: (editing: boolean) => void }) {
  const { user, sessionToken } = useAuth(); const { t } = useTranslation();
  const services = useQuery(api.propertyStandards.services, { sessionToken, userId: user!._id, propertyId: props.propertyId });
  const [service, setService] = useState<"standard" | "deep_clean" | "turnover" | "move_in_out" | "maintenance" | "post_construction">("standard");
  const [editing, setEditing] = useState(false);
  return <div className="space-y-5">
    <header><h2 className="text-xl font-bold">{t("propertyStandards.title")}</h2><p className="mt-2 text-sm text-gray-600">{t("propertyStandards.optional")}</p></header>
    {!editing && <label className="block text-sm font-medium">{t("checklists.services")}<select className="input-field mt-1 w-full" value={service} disabled={!services} onChange={event => setService(event.target.value as typeof service)}>{(services ?? ["standard"]).map(value => <option key={value} value={value}>{t(`checklists.job.${value}`)}</option>)}</select></label>}
    <PropertyService key={`${props.propertyId}:${service}`} {...props} service={service} onEditingChange={value => { setEditing(value); props.onEditingChange?.(value); }} />
  </div>;
}
function PropertyService({ propertyId, propertyName, active, service, onEditingChange }: {
  propertyId: Id<"properties">; propertyName: string; active: boolean; service: "standard" | "deep_clean" | "turnover" | "move_in_out" | "maintenance" | "post_construction"; onEditingChange: (editing: boolean) => void;
}) {
  const { user, sessionToken } = useAuth(); const { t } = useTranslation();
  const args = { sessionToken, userId: user!._id, propertyId, jobType: service };
  const effective = useQuery(api.propertyStandards.effective, args);
  const save = useMutation(api.propertyStandards.save); const reset = useMutation(api.propertyStandards.reset);
  const { restricted } = useWorkspaceRestriction();
  const [session, setSession] = useState<{ initial: ChecklistEdit; revisionId: Id<"checklistRevisions"> | null; version: string; creating: boolean } | null>(null);
  const [preview, setPreview] = useState(false); const [resetVersion, setResetVersion] = useState<typeof effective | null>(null);
  const [pending, setPending] = useState(false); const lock = useRef(false);
  const [message, setMessage] = useState(""); const [error, setError] = useState("");
  if (!effective) return <PageLoader />;
  const propertyActive = effective.propertyActive ?? active;
  const closeEditor = () => { setSession(null); onEditingChange(false); };
  const edit = () => { setSession({ initial: effective.content, revisionId: effective.revisionId, version: effective.version, creating: effective.source !== "property" }); onEditingChange(true); setError(""); setMessage(""); };
  return <div className="space-y-4">
    {restricted && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("restrictedWorkspace.actionBody")}</p>}
    {session ? <>
      <div className="rounded-lg border border-primary-200 bg-primary-50 p-4"><p className="font-semibold break-words">{propertyName} · {t(`checklists.job.${service}`)}</p><p className="mt-1 text-sm">{t("propertyStandards.activation")}</p></div>
      <ChecklistEditor key={session.version} initial={session.initial} referenceRevisionId={session.revisionId} lockApplicability allowUnchangedSave={session.creating} saveDisabled={restricted} onCancel={closeEditor}
        recovery={{ referenceRevisionId: effective.revisionId, latest: effective.content, hasNewerVersion: effective.version !== session.version, canReloadLatest: propertyActive,
          onReloadLatest: () => setSession({ initial: effective.content, revisionId: effective.revisionId, version: effective.version, creating: effective.source !== "property" }) }}
        onSave={async content => { await save({ ...args, expectedVersion: session.version, content }); closeEditor(); setMessage(t("propertyStandards.saved")); }} />
    </> : <>
      <section className="card space-y-4">
        <div><p className="text-sm font-medium text-primary-700">{t(`propertyStandards.source.${effective.source}`)}</p><h3 className="mt-1 text-lg font-semibold break-words">{effective.source === "system" ? t("propertyStandards.systemName") : effective.content.name}</h3></div>
        {effective.invalidOverride && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("propertyStandards.fallback")}</p>}
        {!propertyActive && <p className="text-sm text-gray-600">{t("propertyStandards.inactive")}</p>}
        <div className="flex flex-wrap gap-2"><button className="btn-secondary touch-target" onClick={() => setPreview(value => !value)}>{t(preview ? "common.close" : "checklists.preview")}</button>
          <button className="btn-primary touch-target" disabled={!propertyActive || restricted || pending} onClick={edit}>{t(effective.source === "property" ? "checklists.edit" : "checklists.customize")}</button>
          {effective.overrideDefinitionId && <button className="btn-secondary touch-target" disabled={restricted || pending} onClick={() => { setResetVersion(effective); setError(""); }}>{t("propertyStandards.reset")}</button>}</div>
        {preview && <ChecklistPreview sections={effective.content.sections} referenceContext={{ kind: "configuration", revisionId: effective.revisionId ?? undefined }} requiresPropertyConditionCheck={effective.requiresPropertyConditionCheck} />}
      </section>
      <p className="text-sm text-gray-600">{t("propertyStandards.futureHelp")}</p><Link href="/jobs" className="inline-block py-2 text-sm font-medium text-primary-700">{t("propertyStandards.viewJobs")}</Link>
    </>}
    {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <ConfirmDialog open={Boolean(resetVersion)} onOpenChange={open => { if (!open) setResetVersion(null); }} title={t("propertyStandards.reset")}
      description={<div className="space-y-3"><p>{t("propertyStandards.resetHelp", { standard: resetVersion?.inheritedSource === "system" ? t("propertyStandards.systemName") : resetVersion?.inheritedName })}</p><p>{t("propertyStandards.futureHelp")}</p><p>{t("propertyStandards.resetHistory")}</p></div>}
      confirmLabel={t("propertyStandards.reset")} loading={pending} onConfirm={async () => {
        if (lock.current || !resetVersion?.overrideDefinitionId) return; lock.current = true; setPending(true);
        try { await reset({ ...args, expectedDefinitionId: resetVersion.overrideDefinitionId, expectedVersion: resetVersion.version }); setMessage(t("propertyStandards.resetDone")); }
        catch { setError(t("propertyStandards.changed")); } finally { setResetVersion(null); setPending(false); lock.current = false; }
      }} />
  </div>;
}

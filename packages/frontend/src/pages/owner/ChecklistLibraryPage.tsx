import { ChecklistPreview } from "@/components/checklists/ChecklistPreview";
import { QualityStandardsPanel } from "@/components/checklists/QualityStandardsPanel";
import { useEffect, useRef, useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "../../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ChecklistEditor } from "@/components/checklists/ChecklistEditor";
import { ChecklistDefaultPicker } from "@/components/checklists/ChecklistDefaultPicker";
import { JOB_TYPES, PROPERTY_TYPES } from "@/components/checklists/checklistEditorModel";

type Auth = { sessionToken: string };
function DefinitionPreview({ definitionId, auth, done }: { definitionId: Id<"checklistDefinitions">; auth: Auth; done: () => void }) {
  const { t } = useTranslation();
  const record = useQuery(api.queries.checklistDefinitions.get, { ...auth, definitionId });
  if (!record) return <PageLoader />;
  return <div className="mx-auto max-w-3xl space-y-5"><button className="btn-secondary" onClick={done}>{t("checklists.back")}</button><h1 className="text-2xl font-bold">{record.revision.name}</h1>
    <ChecklistPreview sections={record.revision.sections} referenceContext={{ kind: "configuration", revisionId: record.revision._id }} />
  </div>;
}
function DefinitionEditor({ definitionId, auth, done }: { definitionId: Id<"checklistDefinitions">; auth: Auth; done: () => void }) {
  const { t } = useTranslation();
  const record = useQuery(api.queries.checklistDefinitions.get, { ...auth, definitionId });
  const publish = useMutation(api.mutations.checklistDefinitions.publishRevision);
  const opened = useRef(false);
  if (!record) return <PageLoader />;
  if (!opened.current && (record.definition.state !== "active" || record.definition.purpose !== "execution")) return <div className="card space-y-3"><p>{t("checklists.restoreHelp")}</p><button className="btn-secondary" onClick={done}>{t("checklists.back")}</button></div>;
  opened.current = true;
  return <ExistingEditor key={definitionId} initial={record.revision} revisionId={record.revision._id}
    canReloadLatest={record.definition.state === "active" && record.definition.purpose === "execution"}
    save={async (content, expectedRevisionId) => { await publish({ ...auth, definitionId, content, expectedRevisionId }); done(); }} done={done} />;
}
export function ExistingEditor({ initial, revisionId, save, done, canReloadLatest = true }: {
  initial: ChecklistEdit; revisionId: Id<"checklistRevisions">;
  save: (content: ChecklistEdit, expected: Id<"checklistRevisions">) => Promise<void>; done: () => void;
  canReloadLatest?: boolean;
}) {
  // A reactive query must not replace unsaved edits or advance their expected parent.
  const [session, setSession] = useState(() => ({ initial, revisionId }));
  return <ChecklistEditor key={session.revisionId} initial={session.initial} referenceRevisionId={session.revisionId}
    onSave={content => save(content, session.revisionId)} onCancel={done}
    recovery={{ referenceRevisionId: revisionId, latest: initial, hasNewerVersion: revisionId !== session.revisionId, canReloadLatest,
      onReloadLatest: () => setSession({ initial, revisionId }) }} />;
}
export function ChecklistLibraryPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const allowed = user?.role === "owner" || (user?.role === "manager" && user.canManageBusinessConfiguration === true);
  return allowed ? <ErrorBoundary><ChecklistLibrary /></ErrorBoundary> : <div className="card">{t("checklists.accessDenied")}</div>;
}
function ChecklistLibrary() {
  const { t } = useTranslation();
  const auth = { sessionToken: getStaffSessionToken() };
  const [tab, setTab] = useState<"company" | "starters" | "archived" | "defaults" | "quality">("company");
  const [qualityEditing, setQualityEditing] = useState(false);
  const [editing, setEditing] = useState<Id<"checklistDefinitions"> | "new" | null>(null);
  const [preview, setPreview] = useState<ChecklistEdit | null>(null);
  const [previewDefinitionId, setPreviewDefinitionId] = useState<Id<"checklistDefinitions"> | null>(null);
  const previewRef = useRef<HTMLElement>(null);
  useEffect(() => { if (preview) previewRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }, [preview]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<Doc<"checklistDefinitions"> | null>(null);
  const state = tab === "archived" ? "archived" : "active";
  const { results, status, loadMore } = usePaginatedQuery(api.queries.checklistDefinitions.list,
    tab === "company" || tab === "archived" ? { ...auth, state, purpose: "execution" } : "skip", { initialNumItems: 20 });
  const starters = useQuery(api.queries.checklistDefinitions.listStarters, auth);
  const copies = useQuery(api.queries.checklistDefinitions.starterCopies, auth);
  const defaults = useQuery(api.queries.checklistDefinitions.listDefaults, auth);
  const activate = useMutation(api.mutations.checklistDefinitions.activateStarter);
  const create = useMutation(api.mutations.checklistDefinitions.create);
  const duplicate = useMutation(api.mutations.checklistDefinitions.duplicate);
  const archive = useMutation(api.mutations.checklistDefinitions.archive);
  const restore = useMutation(api.mutations.checklistDefinitions.restore);
  const bind = useMutation(api.mutations.checklistDefinitions.setDefault);
  const [jobType, setJobType] = useState<(typeof JOB_TYPES)[number]>("standard");
  const [propertyType, setPropertyType] = useState<(typeof PROPERTY_TYPES)[number]>("residential");
  const [selection, setSelection] = useState<{ id: string; name: string } | undefined>();
  async function act(operation: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setSuccess("");
    try { await operation(); setSuccess(t("checklists.saved")); }
    catch { setError(t("checklists.actionFailed")); }
    finally { lock.current = false; setBusy(false); }
  }
  const done = () => { setEditing(null); setTab("company"); setSuccess(t("checklists.saved")); };
  if (previewDefinitionId) return <DefinitionPreview definitionId={previewDefinitionId} auth={auth} done={() => setPreviewDefinitionId(null)} />;
  if (editing === "new") return <ChecklistEditor onCancel={() => setEditing(null)} onSave={async content => { await create({ ...auth, content }); done(); }} />;
  if (editing) return <DefinitionEditor definitionId={editing} auth={auth} done={done} />;
  if (!starters || !copies || !defaults) return <PageLoader />;
  const definitions = results.filter(record => record.purpose === "execution");
  const binding = defaults.find(item => item.jobType === jobType && item.propertyType === propertyType);
  const selected = selection?.id ?? binding?.definitionId ?? "";
  return <div className="mx-auto max-w-4xl space-y-6 pb-8">
    <Link href="/owner/settings" className="text-sm text-primary-700">{t("checklists.settingsBack")}</Link>
    <header className="flex flex-wrap items-start justify-between gap-4"><div className="max-w-xl"><h1 className="text-2xl font-bold">{t("checklists.title")}</h1><p className="mt-2 text-gray-600">{t("checklists.intro")}</p></div>{tab !== "quality" && <button className="btn-primary touch-target" onClick={() => setEditing("new")}>{t("checklists.create")}</button>}</header>
    <nav aria-label={t("checklists.libraryViews")} className="flex flex-wrap gap-2">{(["company", "starters", "defaults", "archived", "quality"] as const).map(view => <button key={view} disabled={qualityEditing} aria-pressed={view === tab} className={view === tab ? "btn-primary touch-target" : "btn-secondary touch-target"} onClick={() => { setTab(view); setPreview(null); }}>{t(view === "quality" ? "quality.standards" : `checklists.tabs.${view}`)}</button>)}</nav>
    {tab === "quality" && <QualityStandardsPanel onEditingChange={setQualityEditing} />}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    {success && <p role="status" className="text-sm text-green-700">{success}</p>}
    {tab === "starters" && <><p className="text-sm text-gray-600">{t("checklists.starterHelp")}</p><div className="grid gap-4 sm:grid-cols-2">{starters.map(starter => {
      const copy = copies.find(item => item.starterKey === starter.key)?.definition;
      return <section key={starter.key} className="card flex flex-col gap-3"><span className="text-xs font-medium text-primary-700">SCRUB</span><h2 className="font-semibold">{t(`checklists.starter.${starter.key}`)}</h2><p className="text-sm text-gray-500">{t("checklists.taskCount", { count: starter.content.sections.reduce((count, section) => count + section.tasks.length, 0) })}</p>
        {copy && <p className="text-sm text-gray-600">{t(copy.state === "archived" ? "checklists.copyArchived" : "checklists.copyExists", { name: copy.name })}</p>}
        <div className="mt-auto flex flex-wrap gap-2"><button disabled={busy} className="btn-secondary touch-target" onClick={() => setPreview(starter.content)}>{t("checklists.preview")}</button><button disabled={busy} className="btn-primary touch-target" onClick={() => act(async () => {
          if (copy?.state === "archived") { setTab("archived"); return; }
          const result = copy ? { definitionId: copy._id } : await activate({ ...auth, starterKey: starter.key });
          setEditing(result.definitionId);
        })}>{t(copy?.state === "archived" ? "checklists.viewArchived" : copy ? "checklists.editCopy" : "checklists.customize")}</button></div>
      </section>;
    })}</div></>}
    {(tab === "company" || tab === "archived") && <>
      {status === "LoadingFirstPage" ? <PageLoader /> : definitions.length === 0 ? <section className="card space-y-3"><h2 className="font-semibold">{t(tab === "archived" ? "checklists.noArchived" : "checklists.empty")}</h2><p className="text-sm text-gray-600">{t("checklists.emptyHelp")}</p>{tab === "company" && <button className="btn-primary" onClick={() => setTab("starters")}>{t("checklists.browse")}</button>}</section> : <div className="space-y-3">{definitions.map(definition => <section key={definition._id} className="card flex flex-wrap items-center justify-between gap-4"><div className="min-w-0 flex-1"><h2 className="break-words font-semibold">{definition.name}</h2><p className="text-sm text-gray-500">{t("checklists.companyOwned")}</p>{defaults.some(item => item.definitionId === definition._id && item.status === "valid") && <span className="mt-2 inline-block rounded bg-primary-50 px-2 py-1 text-xs font-medium text-primary-700">{t("checklists.defaultBadge")}</span>}</div>
        <div className="flex flex-wrap gap-2"><button disabled={busy} className="btn-secondary touch-target" onClick={() => setPreviewDefinitionId(definition._id)}>{t("checklists.preview")}</button>{definition.state === "active" ? <><button disabled={busy} className="btn-primary touch-target" onClick={() => setEditing(definition._id)}>{t("checklists.edit")}</button><button disabled={busy} className="btn-secondary touch-target" onClick={() => act(async () => { const result = await duplicate({ ...auth, sourceDefinitionId: definition._id, sourceRevisionId: definition.currentRevisionId!, name: `${definition.name.slice(0, 180)} ${t("checklists.copySuffix")}` }); setEditing(result.definitionId); })}>{t("checklists.duplicate")}</button><button disabled={busy} className="btn-secondary touch-target" onClick={() => setArchiveTarget(definition)}>{t("checklists.archive")}</button></> : <button disabled={busy} className="btn-primary touch-target" onClick={() => act(() => restore({ ...auth, definitionId: definition._id }))}>{t("checklists.restore")}</button>}</div>
      </section>)}</div>}
    </>}
    {tab === "defaults" && <section className="card space-y-4"><h2 className="font-semibold">{t("checklists.defaultQuestion")}</h2><p className="text-sm text-gray-600">{t("checklists.defaultHelp")}</p>
      <div className="grid gap-4 sm:grid-cols-2"><label>{t("checklists.services")}<select className="input-field mt-1 w-full" value={jobType} onChange={event => { setJobType(event.target.value as typeof jobType); setSelection(undefined); }}>{JOB_TYPES.map(value => <option key={value} value={value}>{t(`checklists.job.${value}`)}</option>)}</select></label><label>{t("checklists.properties")}<select className="input-field mt-1 w-full" value={propertyType} onChange={event => { setPropertyType(event.target.value as typeof propertyType); setSelection(undefined); }}>{PROPERTY_TYPES.map(value => <option key={value} value={value}>{t(`checklists.property.${value}`)}</option>)}</select></label></div>
      {binding && binding.status !== "valid" && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("checklists.invalidDefault", { name: binding.name ?? t("checklists.unavailable") })}</p>}
      <ChecklistDefaultPicker key={`${jobType}:${propertyType}`} auth={auth} jobType={jobType} propertyType={propertyType} value={selected} selectedName={selection?.name ?? binding?.name} disabled={busy} onChange={(id, name) => setSelection({ id, name })} />
      <button disabled={busy} className="btn-primary touch-target" onClick={() => act(() => bind({ ...auth, jobType, propertyType, definitionId: selected ? selected as Id<"checklistDefinitions"> : null }))}>{t(busy ? "checklists.saving" : "checklists.saveDefault")}</button>
      <p className="text-xs text-gray-500">{t("checklists.transitionalHelp")}</p>
    </section>}
    {(tab === "company" || tab === "archived") && (status === "CanLoadMore" || status === "LoadingMore") && <button className="btn-secondary touch-target" disabled={status === "LoadingMore"} onClick={() => loadMore(20)}>{t(status === "LoadingMore" ? "checklists.loading" : "checklists.loadMore")}</button>}
    {preview && <section ref={previewRef} className="card space-y-4" aria-label={t("checklists.preview")}><div className="flex justify-between gap-2"><h2 className="font-semibold">{t("checklists.preview")}</h2><button className="btn-secondary" onClick={() => setPreview(null)}>{t("common.close")}</button></div>{preview.sections.map((section, index) => <div key={section.key ?? `preview-${index}`}><h3 className="mb-2 font-medium">{section.label}</h3><ul className="list-inside list-disc space-y-1 text-sm text-gray-600">{section.tasks.map((task, taskIndex) => <li key={task.key ?? `preview-${taskIndex}`}>{task.label}</li>)}</ul></div>)}</section>}
    <ConfirmDialog open={archiveTarget !== null} onOpenChange={open => { if (!open) setArchiveTarget(null); }} title={t("checklists.archiveTitle")} description={t("checklists.archiveHelp")} confirmLabel={t("checklists.archive")} loading={busy} onConfirm={async () => { if (archiveTarget) await act(() => archive({ ...auth, definitionId: archiveTarget._id })); setArchiveTarget(null); }} />
  </div>;
}

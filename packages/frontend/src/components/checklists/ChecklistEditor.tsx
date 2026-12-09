import type { Id } from "../../../../../convex/_generated/dataModel";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { CHECKLIST_LIMITS } from "../../../../../convex/lib/checklistDefinitionValidation";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ReferencePhotoControls } from "./ReferencePhotoControls";
import { ReferencePhotos } from "./ReferencePhotos";
import { JOB_TYPES, PROPERTY_TYPES, checklistPayload, duplicateSection, makeChecklistDraft, moveTask, newSection, newTask, reorder } from "./checklistEditorModel";

export function ChecklistEditor({ initial, onSave, onCancel, recovery, lockApplicability = false, allowUnchangedSave = false, saveDisabled = false, referenceRevisionId }: {
  referenceRevisionId?: Id<"checklistRevisions"> | null; initial?: ChecklistEdit; onSave: (content: ChecklistEdit) => Promise<void>; onCancel: () => void;
  recovery?: { referenceRevisionId?: Id<"checklistRevisions"> | null; latest: ChecklistEdit; hasNewerVersion: boolean; canReloadLatest: boolean; onReloadLatest: () => void };
  lockApplicability?: boolean;
  allowUnchangedSave?: boolean;
  saveDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(() => makeChecklistDraft(initial));
  const original = useRef<string | null>(null);
  if (original.current === null) original.current = JSON.stringify(checklistPayload(draft));
  const dirty = JSON.stringify(checklistPayload(draft)) !== original.current;
  const [pending, setPending] = useState(false);
  const [pendingUploads, setPendingUploads] = useState(0);
  const referenceCount = draft.sections.reduce((count, section) => count + section.tasks.reduce((total, task) => total + (task.referencePhotoIds?.length ?? 0), 0), 0);
  const lock = useRef(false);
  const allowLeave = useRef(false);
  const [error, setError] = useState("");
  const [conflicted, setConflicted] = useState(false);
  const [inspectLatest, setInspectLatest] = useState(false);
  const [reloadLatest, setReloadLatest] = useState(false);
  const [discard, setDiscard] = useState<null | (() => void)>(null);
  const [remove, setRemove] = useState<null | (() => void)>(null);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { if (!allowLeave.current) { event.preventDefault(); event.returnValue = ""; } };
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault(); event.stopPropagation();
      setDiscard(() => () => { allowLeave.current = true; window.location.assign(anchor.href); });
    };
    window.addEventListener("beforeunload", unload); document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); };
  }, [dirty]);
  async function save() {
    if (lock.current || saveDisabled || pendingUploads > 0) return;
    lock.current = true; setPending(true); setError("");
    try { await onSave(checklistPayload(draft)); }
    catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      if (message.includes("revision changed")) setConflicted(true);
      setError(t(message.includes("revision changed") ? "checklists.conflict" : message.toLowerCase().includes("reference") ? "referencePhotos.publishFailed" : message.includes("labels") || message.includes("section") || message.includes("tasks") || message.includes("KiB") || message.includes("applicability") || message.includes("instructions") ? "checklists.validation" : "checklists.saveFailed"));
    } finally { lock.current = false; setPending(false); }
  }
  function orderControls(index: number, length: number, label: string, change: (direction: number) => void) {
    return <><button type="button" className="btn-secondary touch-target px-3" aria-label={t("checklists.moveUp", { label })} disabled={index === 0} onClick={() => change(-1)}><ArrowUp className="h-4 w-4" /></button>
      <button type="button" className="btn-secondary touch-target px-3" aria-label={t("checklists.moveDown", { label })} disabled={index === length - 1} onClick={() => change(1)}><ArrowDown className="h-4 w-4" /></button></>;
  }
  return <div className="mx-auto max-w-4xl space-y-5 pb-24">
    <div><h1 className="text-2xl font-bold">{t(draft.purpose === "inspection" ? "quality.standards" : initial ? "checklists.edit" : "checklists.create")}</h1><p className="mt-2 text-sm text-gray-600">{t(draft.purpose === "inspection" ? "quality.standardHelp" : lockApplicability ? "propertyStandards.futureHelp" : "checklists.saveHelp")}</p></div>
    {recovery && (conflicted || recovery.hasNewerVersion) && <aside className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3" aria-label={t("checklists.newerVersion")}>
      <p role="status" className="text-sm text-amber-950">{t("checklists.conflict")}</p>
      <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary touch-target" disabled={!recovery.hasNewerVersion || pending} onClick={() => setInspectLatest(value => !value)}>{t(inspectLatest ? "checklists.hideLatest" : "checklists.inspectLatest")}</button>
        <button type="button" className="btn-secondary touch-target" disabled={!recovery.hasNewerVersion || !recovery.canReloadLatest || pending} onClick={() => setReloadLatest(true)}>{t("checklists.reloadLatest")}</button></div>
      {!recovery.canReloadLatest && <p className="text-sm text-gray-600">{t("checklists.restoreHelp")}</p>}
      {!recovery.hasNewerVersion && <p className="text-sm text-gray-600">{t("checklists.waitLatest")}</p>}
      {inspectLatest && <section className="max-h-96 overflow-y-auto rounded-lg border border-gray-200 bg-white p-4 space-y-4" aria-label={t("checklists.latestReadOnly")}>
        <h2 className="font-semibold break-words">{recovery.latest.name}</h2><p className="text-xs text-gray-500">{t("checklists.latestReadOnly")}</p>
        <p className="text-sm text-gray-600">{recovery.latest.applicability.jobTypes.map(type => t(`checklists.job.${type}`)).join(", ")} · {recovery.latest.applicability.propertyTypes.map(type => t(`checklists.property.${type}`)).join(", ")}</p>
        {recovery.latest.sections.map((section, index) => <div key={section.key ?? index}><h3 className="font-medium break-words">{section.label}</h3><ul className="mt-2 space-y-2 text-sm">{section.tasks.map((task, taskIndex) => <li key={task.key ?? taskIndex} className="break-words"><p>{task.label}</p>{task.instructions && <p className="whitespace-pre-wrap text-gray-600">{task.instructions}</p>}<ReferencePhotos assetIds={task.referencePhotoIds} taskLabel={task.label} context={{ kind: "configuration", revisionId: recovery.referenceRevisionId ?? undefined }} /><p className="text-xs text-gray-500">{t(task.completionRequired ? "checklists.completionRequired" : "checklists.optionalTask")}{task.photoRequired ? ` · ${t("checklists.photoNeeded")}` : ""} · {t(task.notesAllowed ? "checklists.notesAllowed" : "checklists.notesNotAllowed")}</p></li>)}</ul></div>)}
      </section>}
    </aside>}
    <fieldset disabled={pending} className="min-w-0 space-y-5">
      <section className="card space-y-4">
        <label className="block font-medium">{t("checklists.name")}<input className="input-field mt-1 w-full" maxLength={200} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        {!lockApplicability && <details><summary className="cursor-pointer py-2 font-medium">{t("checklists.applicability")}</summary>
          <p className="my-2 text-sm text-gray-600">{t("checklists.applicabilityHelp")}</p>
          <div className="grid gap-5 sm:grid-cols-2">{([JOB_TYPES, PROPERTY_TYPES] as const).map((choices, group) => <fieldset key={group} className="min-w-0"><legend className="font-medium">{t(group ? "checklists.properties" : "checklists.services")}</legend>
            {choices.map(value => {
              const field = group ? "propertyTypes" : "jobTypes";
              const selected = draft.applicability[field] as string[];
              return <label key={value} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={selected.includes(value)} onChange={event => setDraft({ ...draft, applicability: { ...draft.applicability, [field]: event.target.checked ? [...selected, value] : selected.filter(item => item !== value) } })} />{t(`checklists.${group ? "property" : "job"}.${value}`)}</label>;
            })}</fieldset>)}</div>
        </details>}
      </section>
      {draft.sections.map((section, sectionIndex) => <section key={section.clientId} className="card min-w-0 space-y-4" aria-label={section.label || t("checklists.section")}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 basis-full font-medium sm:basis-52">{t("checklists.section")}<input className="input-field mt-1 w-full" maxLength={200} value={section.label} onChange={event => setDraft({ ...draft, sections: draft.sections.map(item => item.clientId === section.clientId ? { ...item, label: event.target.value } : item) })} /></label>
          {orderControls(sectionIndex, draft.sections.length, section.label || t("checklists.section"), direction => setDraft({ ...draft, sections: reorder(draft.sections, sectionIndex, direction) }))}
          <button type="button" className="btn-secondary touch-target px-3" aria-label={t("checklists.duplicateSection")} onClick={() => setDraft({ ...draft, sections: [...draft.sections.slice(0, sectionIndex + 1), duplicateSection(section), ...draft.sections.slice(sectionIndex + 1)] })}><Copy className="h-4 w-4" /></button>
          <button type="button" className="btn-secondary touch-target px-3 text-red-700" aria-label={t("checklists.removeSection")} onClick={() => setRemove(() => () => setDraft(current => ({ ...current, sections: current.sections.filter(item => item.clientId !== section.clientId) })))}><Trash2 className="h-4 w-4" /></button>
        </div>
        {section.propertyConditionCheck && <p className="text-xs text-gray-500">{t("checklists.conditionHelp")}</p>}
        <div className="space-y-3">{section.tasks.map((task, taskIndex) => {
          const update = (patch: Partial<typeof task>) => setDraft(current => ({ ...current, sections: current.sections.map(item => item.clientId === section.clientId ? { ...item, tasks: item.tasks.map(row => row.clientId === task.clientId ? { ...row, ...patch } : row) } : item) }));
          return <div key={task.clientId} className="min-w-0 rounded-lg border border-gray-200 bg-gray-50/60 p-3" style={{ contentVisibility: "auto", containIntrinsicSize: "auto 120px" }}>
            <div className="flex flex-wrap items-center gap-2"><label className="min-w-0 flex-1 basis-full sm:basis-56"><span className="sr-only">{t("checklists.task")}</span><textarea className="input-field w-full resize-y" rows={2} maxLength={200} placeholder={t("checklists.taskPlaceholder")} value={task.label} onChange={event => update({ label: event.target.value })} /></label>
              {orderControls(taskIndex, section.tasks.length, task.label || t("checklists.task"), direction => setDraft({ ...draft, sections: draft.sections.map(item => item.clientId === section.clientId ? { ...item, tasks: reorder(item.tasks, taskIndex, direction) } : item) }))}
            </div>
            <details className="mt-2"><summary className="cursor-pointer py-2 text-sm text-primary-700">{t("checklists.taskSettings")}</summary>
              <div className="space-y-3 pt-2">
                <label className="block text-sm">{t("checklists.instructions")}<textarea className="input-field mt-1 w-full" rows={2} maxLength={CHECKLIST_LIMITS.instructionCharacters} value={task.instructions ?? ""} onChange={event => update({ instructions: event.target.value })} /></label>
                {(["completionRequired", "photoRequired", "notesAllowed"] as const).filter(policy => draft.purpose !== "inspection" || policy !== "notesAllowed").map(policy => <label key={policy} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={task[policy]} onChange={event => update({ [policy]: event.target.checked })} />{t(draft.purpose === "inspection" ? `quality.${policy === "completionRequired" ? "required" : "photoRequired"}` : `checklists.${policy}`)}</label>)}
                {draft.purpose === "inspection" && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={task.allowNotApplicable ?? false} onChange={event => update({ allowNotApplicable: event.target.checked })} />{t("quality.allowNotApplicable")}</label>}
                {task.photoRequired && !task.completionRequired && <p className="text-sm text-amber-800">{t("checklists.optionalPhotoHelp")}</p>}
                <label className="block text-sm">{t("checklists.moveTo")}<select className="input-field mt-1 w-full" value={section.clientId} onChange={event => setDraft(current => moveTask(current, section.clientId, task.clientId, event.target.value))}>{draft.sections.map(destination => <option key={destination.clientId} value={destination.clientId}>{destination.label || t("checklists.section")} ({draft.sections.indexOf(destination) + 1})</option>)}</select></label>
                <ReferencePhotoControls referenceRevisionId={referenceRevisionId} ids={task.referencePhotoIds} label={task.label} total={referenceCount} onChange={referencePhotoIds => update({ referencePhotoIds })} onPendingChange={active => setPendingUploads(count => Math.max(0, count + (active ? 1 : -1)))} />
                <div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary touch-target" onClick={() => setDraft({ ...draft, sections: draft.sections.map(item => item.clientId === section.clientId ? { ...item, tasks: [...item.tasks.slice(0, taskIndex + 1), { ...task, key: null, clientId: crypto.randomUUID() }, ...item.tasks.slice(taskIndex + 1)] } : item) })}>{t("checklists.duplicateTask")}</button>
                  <button type="button" className="btn-secondary touch-target text-red-700" onClick={() => setRemove(() => () => setDraft(current => ({ ...current, sections: current.sections.map(item => item.clientId === section.clientId ? { ...item, tasks: item.tasks.filter(row => row.clientId !== task.clientId) } : item) })))}>{t("checklists.removeTask")}</button></div>
              </div>
            </details>
          </div>;
        })}</div>
        <button type="button" className="btn-secondary touch-target inline-flex items-center gap-2" onClick={() => setDraft({ ...draft, sections: draft.sections.map(item => item.clientId === section.clientId ? { ...item, tasks: [...item.tasks, newTask()] } : item) })}><Plus className="h-4 w-4" />{t("checklists.addTask")}</button>
      </section>)}
      <button type="button" className="btn-secondary touch-target" onClick={() => setDraft({ ...draft, sections: [...draft.sections, newSection()] })}>{t("checklists.addSection")}</button>
    </fieldset>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>}
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <span className="mr-auto text-sm text-gray-500">{dirty ? t("checklists.unsaved") : t("checklists.noChanges")}</span>
      <button type="button" disabled={pending} className="btn-secondary touch-target" onClick={() => dirty ? setDiscard(() => onCancel) : onCancel()}>{t("common.cancel")}</button>
      {pendingUploads > 0 && <p role="status" className="text-sm text-gray-600">{t("referencePhotos.waitUploads")}</p>}
      <button type="button" disabled={pending || pendingUploads > 0 || saveDisabled || (!dirty && !allowUnchangedSave)} className="btn-primary touch-target" onClick={save}>{t(pending ? "checklists.saving" : "checklists.save")}</button>
    </div>
    <ConfirmDialog open={discard !== null} onOpenChange={open => { if (!open) setDiscard(null); }} title={t("checklists.discardTitle")} description={t("checklists.discardHelp")} confirmLabel={t("checklists.discard")} onConfirm={() => { discard?.(); setDiscard(null); }} />
    <ConfirmDialog open={remove !== null} onOpenChange={open => { if (!open) setRemove(null); }} title={t("checklists.removeTitle")} description={t("checklists.removeHelp")} confirmLabel={t("checklists.remove")} onConfirm={() => { remove?.(); setRemove(null); }} />
    <ConfirmDialog open={reloadLatest} onOpenChange={setReloadLatest} title={t("checklists.reloadLatestTitle")} description={t("checklists.reloadLatestHelp")} confirmLabel={t("checklists.reloadLatest")} onConfirm={() => { if (recovery?.hasNewerVersion && recovery.canReloadLatest) recovery.onReloadLatest(); setReloadLatest(false); }} />
  </div>;
}

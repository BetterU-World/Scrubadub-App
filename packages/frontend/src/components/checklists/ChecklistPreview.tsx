import type { Id } from "../../../../../convex/_generated/dataModel";
import { useTranslation } from "react-i18next";
import type { ChecklistContent } from "../../../../../convex/lib/checklistDefinitionModel";
import type { ReferenceReadContext } from "../../../../../convex/referencePhotos";
import { ReferencePhotos } from "./ReferencePhotos";

export function ChecklistPreview({ sections, requiresPropertyConditionCheck = true, referenceContext, referenceRevisions, inspection = false }: {
  inspection?: boolean;
  sections: ChecklistContent["sections"]; requiresPropertyConditionCheck?: boolean; referenceContext?: ReferenceReadContext; referenceRevisions?: {sectionKey:string;revisionId:Id<"checklistRevisions">}[];
}) {
  const { t } = useTranslation();
  return <div className="space-y-5">{sections.filter(section => requiresPropertyConditionCheck || !section.propertyConditionCheck).map(section => <section key={section.key} className="min-w-0">
    <h3 className="font-semibold break-words">{section.periodic && <>{t("periodic.section", { name: section.periodic.name, slot: section.periodic.slotName })} · </>}{section.addOn && <>{t("addonChecklists.section", { name: section.addOn.name })}{section.addOn.quantity !== undefined ? ` ×${section.addOn.quantity} ${section.addOn.unitLabel ?? ""}` : ""} · </>}{section.label}</h3><ol className="mt-2 space-y-3">{section.tasks.map(task => <li key={task.key} className="rounded-lg border border-gray-200 p-3 text-sm break-words">
      <p>{task.label}</p>{task.instructions && <p className="mt-1 whitespace-pre-wrap text-gray-600">{task.instructions}</p>}
      <ReferencePhotos assetIds={task.referencePhotoIds} taskLabel={task.label} context={referenceRevisions ? { kind: "configuration", revisionId: referenceRevisions.find(item=>item.sectionKey===section.key)?.revisionId } : referenceContext} />
      <p className="mt-2 text-xs text-gray-500">{t(task.completionRequired ? inspection ? "quality.required" : "checklists.completionRequired" : "checklists.optionalTask")} · {t(task.photoRequired ? inspection ? "quality.photoRequired" : "checklists.photoNeeded" : "propertyStandards.photoOptional")} · {inspection ? task.allowNotApplicable ? t("quality.allowNotApplicable") : "" : t(task.notesAllowed ? "checklists.notesAllowed" : "checklists.notesNotAllowed")}</p>
    </li>)}</ol>
  </section>)}</div>;
}

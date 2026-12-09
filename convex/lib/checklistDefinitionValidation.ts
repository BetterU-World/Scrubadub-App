import type { ChecklistContent, ChecklistEdit } from "./checklistDefinitionModel";
import { REFERENCE_LIMITS } from "./referencePhotoModel";

export const CHECKLIST_LIMITS = {
  sections: 200, tasks: 2000, labelCharacters: 200, instructionCharacters: 4000,
  contentBytes: 512 * 1024,
} as const;
const JOB_TYPES = new Set(["standard", "deep_clean", "turnover", "move_in_out", "maintenance", "post_construction"]);
const PROPERTY_TYPES = new Set(["residential", "commercial", "vacation_rental", "office"]);

function label(value: string) {
  const result = value.trim();
  if (!result || result.length > CHECKLIST_LIMITS.labelCharacters) throw new Error("Checklist labels must contain 1–200 characters");
  return result;
}
function uniqueSupported(values: string[], supported: Set<string>) {
  if (!values.length || values.length > supported.size || new Set(values).size !== values.length || values.some(value => !supported.has(value))) {
    throw new Error("Invalid checklist service applicability");
  }
}

/** Existing keys must come from the expected parent. New elements use null and get server keys.
 * Removed keys cannot be recycled by a later edit. Duplicate text is deliberately allowed.
 */
export function validateChecklistEdit(input: ChecklistEdit, parent?: ChecklistContent): ChecklistContent {
  if (new TextEncoder().encode(JSON.stringify(input)).byteLength > CHECKLIST_LIMITS.contentBytes) throw new Error("Checklist content exceeds 512 KiB");
  if (!["execution", "inspection", "add_on"].includes(input.purpose)) throw new Error("Unsupported checklist purpose");
  uniqueSupported(input.applicability.jobTypes, JOB_TYPES);
  uniqueSupported(input.applicability.propertyTypes, PROPERTY_TYPES);
  if (input.applicability.variantKey !== undefined && !/^[a-z][a-z0-9_-]{0,79}$/.test(input.applicability.variantKey)) throw new Error("Invalid checklist variant key");
  if (!input.sections.length || input.sections.length > CHECKLIST_LIMITS.sections) throw new Error("Checklist must contain 1–200 sections");
  const taskCount = input.sections.reduce((total, section) => total + section.tasks.length, 0);
  if (input.purpose === "inspection" && taskCount > 200) throw new Error("Inspection standards support at most 200 criteria");
  if (parent && parent.purpose !== input.purpose && [parent.purpose, input.purpose].includes("inspection")) throw new Error("Inspection purpose cannot be changed");
  if (input.sections.reduce((total, section) => total + section.tasks.reduce((count, task) => count + (task.referencePhotoIds?.length ?? 0), 0), 0) > REFERENCE_LIMITS.perChecklist) throw new Error("Checklist exceeds reference photo association limit");
  if (taskCount > CHECKLIST_LIMITS.tasks) throw new Error("Checklist exceeds 2000 tasks");
  const oldSections = new Set(parent?.sections.map(section => section.key));
  const oldTasks = new Set(parent?.sections.flatMap(section => section.tasks.map(task => task.key)));
  const previousReferences = new Map(parent?.sections.flatMap(section => section.tasks.map(task => [task.key, task.referencePhotoIds] as const)));
  const keys = new Set<string>();
  function identity(key: string | null, previous: Set<string>) {
    if (key !== null && !previous.has(key)) throw new Error("Unknown checklist element key; new elements must use null");
    const result = key ?? crypto.randomUUID();
    if (keys.has(result)) throw new Error("Duplicate checklist element key");
    keys.add(result);
    return result;
  }
  const content: ChecklistContent = {
    name: label(input.name), purpose: input.purpose, applicability: input.applicability,
    sections: input.sections.map(section => ({
      key: identity(section.key, oldSections), label: label(section.label),
      ...((section.propertyConditionCheck ?? parent?.sections.find(previous => previous.key === section.key)?.propertyConditionCheck) !== undefined
        ? { propertyConditionCheck: section.propertyConditionCheck ?? parent?.sections.find(previous => previous.key === section.key)?.propertyConditionCheck } : {}),
      tasks: (() => {
        if (!section.tasks.length) throw new Error("Checklist sections must contain at least one task");
        return section.tasks.map(task => {
          if (input.purpose !== "inspection" && task.allowNotApplicable !== undefined) throw new Error("Not applicable is an inspection-only policy");
          const references = task.referencePhotoIds ?? (task.key ? previousReferences.get(task.key) : undefined);
          if (references && (!Array.isArray(references) || references.length > REFERENCE_LIMITS.perTask || new Set(references).size !== references.length)) throw new Error("Invalid reference photo associations");
          if ([task.completionRequired, task.photoRequired, task.notesAllowed].some(value => typeof value !== "boolean")) throw new Error("Invalid task requirement policy");
          const instructions = task.instructions?.trim();
          if (instructions && instructions.length > CHECKLIST_LIMITS.instructionCharacters) throw new Error("Task instructions exceed 4000 characters");
          return {
            key: identity(task.key, oldTasks), label: label(task.label),
            ...(references?.length ? { referencePhotoIds: [...references] } : {}),
            ...(instructions ? { instructions } : {}),
            completionRequired: task.completionRequired, photoRequired: task.photoRequired, notesAllowed: task.notesAllowed,
            ...(task.allowNotApplicable !== undefined ? { allowNotApplicable: task.allowNotApplicable } : {}),
          };
        });
      })(),
    })),
  };
  if (content.sections.reduce((total, section) => total + section.tasks.reduce((count, task) => count + (task.referencePhotoIds?.length ?? 0), 0), 0) > REFERENCE_LIMITS.perChecklist) throw new Error("Checklist exceeds reference photo association limit");
  if (new TextEncoder().encode(JSON.stringify(content)).byteLength > CHECKLIST_LIMITS.contentBytes) throw new Error("Checklist content exceeds 512 KiB");
  return content;
}

/** Independent copies receive independent keys, with provenance stored on their definition. */
export function copyChecklistContent(content: ChecklistContent, name = content.name): ChecklistContent {
  return validateChecklistEdit({ ...content, name, sections: content.sections.map(section => ({
    ...section, key: null, tasks: section.tasks.map(task => ({ ...task, key: null })),
  })) });
}

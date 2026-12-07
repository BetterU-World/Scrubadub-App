import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";

export const JOB_TYPES = ["standard", "deep_clean", "turnover", "move_in_out", "maintenance", "post_construction"] as const;
export const PROPERTY_TYPES = ["residential", "vacation_rental", "commercial", "office"] as const;
export type DraftTask = ChecklistEdit["sections"][number]["tasks"][number] & { clientId: string };
export type DraftSection = Omit<ChecklistEdit["sections"][number], "tasks"> & { clientId: string; tasks: DraftTask[] };
export type ChecklistDraft = Omit<ChecklistEdit, "sections"> & { sections: DraftSection[] };
export function newTask(): DraftTask {
  return { clientId: crypto.randomUUID(), key: null, label: "", completionRequired: true, photoRequired: false, notesAllowed: true };
}
export function newSection(): DraftSection { return { clientId: crypto.randomUUID(), key: null, label: "", tasks: [newTask()] }; }
export function makeChecklistDraft(content?: ChecklistEdit): ChecklistDraft {
  return content ? { ...structuredClone(content), sections: content.sections.map(section => ({ ...section, clientId: crypto.randomUUID(),
    tasks: section.tasks.map(task => ({ ...task, clientId: crypto.randomUUID() })) })) }
    : { name: "", purpose: "execution", applicability: { jobTypes: ["standard"], propertyTypes: ["residential", "vacation_rental"] }, sections: [newSection()] };
}
export function checklistPayload(draft: ChecklistDraft): ChecklistEdit {
  return { name: draft.name, purpose: draft.purpose, applicability: draft.applicability,
    sections: draft.sections.map(({ clientId: _id, tasks, ...section }) => ({ ...section,
      tasks: tasks.map(({ clientId: _taskId, ...task }) => task) })) };
}
export function reorder<T>(values: T[], index: number, direction: number): T[] {
  const target = index + direction;
  if (target < 0 || target >= values.length) return values;
  const next = [...values]; [next[index], next[target]] = [next[target], next[index]]; return next;
}
export function duplicateSection(section: DraftSection): DraftSection {
  return { ...section, key: null, clientId: crypto.randomUUID(), tasks: section.tasks.map(task => ({ ...task, key: null, clientId: crypto.randomUUID() })) };
}
export function moveTask(draft: ChecklistDraft, from: string, taskId: string, to: string): ChecklistDraft {
  if (from === to) return draft;
  const task = draft.sections.find(section => section.clientId === from)?.tasks.find(item => item.clientId === taskId);
  if (!task || !draft.sections.some(section => section.clientId === to)) return draft;
  return { ...draft, sections: draft.sections.map(section => section.clientId === from ? { ...section, tasks: section.tasks.filter(item => item.clientId !== taskId) }
    : section.clientId === to ? { ...section, tasks: [...section.tasks, task] } : section) };
}

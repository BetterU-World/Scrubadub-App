import { useSyncExternalStore } from "react";
let version = 0;
const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const changed = () => {
  version++;
  listeners.forEach((fn) => fn());
};
export const useVersion = () => useSyncExternalStore(subscribe, () => version);
export let actor = "A";
export const names: any = { A: "Avery", B: "Riley", owner: "Morgan reviewer" };
export const state: any = {
  job: {
    _id: "job",
    companyId: "company",
    startedAt: Date.now() - 60000,
    status: "in_progress",
    type: "standard",
    propertyId: "property",
    inventoryChecklist: [],
    scheduledDate: "2030-01-07",
    durationMinutes: 60,
    cleanerIds: ["A", "B"],
  },
  items: [
    {
      _id: "kitchen",
      formId: "form",
      section: "Kitchen",
      sectionKey: "kitchen-section",
      taskKey: "kitchen-task",
      itemName:
        "Clean the kitchen — shared long task wording with careful instructions",
      instructions: "Use the approved safe method.",
      completed: false,
      isRedFlag: false,
      order: 0,
      completionRequired: true,
      photoRequired: false,
      notesAllowed: true,
    },
    {
      _id: "bathroom",
      formId: "form",
      section: "Kitchen",
      sectionKey: "kitchen-section",
      taskKey: "bathroom-task",
      itemName: "Clean the bathroom",
      completed: false,
      isRedFlag: false,
      order: 1,
      completionRequired: true,
      photoRequired: false,
      notesAllowed: true,
    },
  ],
  reports: [],
  exceptionEvents: [],
  reviewRevision: 0,
  entries: [],
  events: [],
  requests: {},
  revokedA: false,
};
export const currentActor = () => actor;
(window as any).qaState = () => state;
(window as any).qaActor = (name: string) => {
  actor = name;
  changed();
};
(window as any).qaExternalReview = () => {
  const e = state.entries.find(
    (e: any) => e.authorId === "A" && e.kind === "note",
  );
  e.note = "Newer reviewer note";
  e.revision++;
  changed();
};
(window as any).qaRevoke = () => {
  state.revokedA = true;
  changed();
};

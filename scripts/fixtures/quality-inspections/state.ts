import { useSyncExternalStore } from "react";
let version = 0;
const listeners = new Set<() => void>();
export function changed() {
  version++;
  listeners.forEach((fn) => fn());
}
export function useVersion() {
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => version,
  );
}
export const state: any = {
  actor: "manager",
  status: "submitted",
  cycleOpen: true,
  assessments: [],
  events: [],
  definitions: [],
  revisions: [],
  binding: "definition",
  propertyBinding: null,
  mode: "job",
  execution: {
    completed: true,
    photo: "Original cleaner evidence",
    worker: "Avery",
    timerMinutes: 48,
  },
  photos: [],
};
export const standard: any = {
  _id: "revision",
  _creationTime: 1,
  definitionId: "definition",
  companyId: "company",
  number: 1,
  name: "Bathroom presentation — synthetic",
  purpose: "inspection",
  applicability: { jobTypes: ["standard"], propertyTypes: ["residential"] },
  sections: [
    {
      key: "bathroom",
      label: "Bathroom presentation",
      tasks: [
        {
          key: "residue",
          label: "Fixtures are free of residue",
          instructions:
            "Inspect accessible fixtures without changing cleaner evidence.",
          completionRequired: true,
          photoRequired: false,
          notesAllowed: true,
          referencePhotoIds: ["reference"],
        },
        {
          key: "supplies",
          label: "Required supplies are present",
          completionRequired: true,
          photoRequired: true,
          notesAllowed: true,
          allowNotApplicable: true,
        },
      ],
    },
  ],
  createdByUserId: "owner",
  createdAt: 1,
};
state.revisions = [standard];
state.definitions = [
  {
    _id: "definition",
    _creationTime: 1,
    companyId: "company",
    name: standard.name,
    purpose: "inspection",
    applicability: standard.applicability,
    state: "active",
    currentRevisionId: "revision",
    createdByUserId: "owner",
    createdAt: 1,
    updatedByUserId: "owner",
    updatedAt: 1,
  },
];
export function actor() {
  return state.actor;
}
(window as any).qaState = () => structuredClone(state);
(window as any).qaActor = (value: string) => {
  state.actor = value;
  changed();
};
(window as any).qaMode = (value: string) => {
  state.mode = value;
  changed();
};
(window as any).qaArchiveProperty = () => {
  state.propertyArchived = true;
  changed();
};
(window as any).qaStatus = (value: string) => {
  state.status = value;
  changed();
};
(window as any).qaConcurrent = () => {
  const row = state.assessments[0];
  row.formal.version++;
  row.formal.results = [
    {
      criterionKey: "residue",
      outcome: "fail",
      note: "Another inspector observed residue",
      photos: [],
      actorId: "second",
      actorName: "Riley",
      at: Date.now(),
    },
  ];
  changed();
};

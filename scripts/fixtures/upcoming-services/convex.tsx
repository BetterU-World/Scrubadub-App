// Synthetic data only: browser interactions never call a live Convex deployment.
import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
let version = 0,
  mode = "mixed",
  edited = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => {
  version++;
  listeners.forEach((fn) => fn());
};
const propertyName =
  "Casa Rivera — Riverstone family residence with a deliberately long property name";
const task = (label: string) => ({
  label,
  instructions:
    "Use the approved safe method. Follow the property instructions.",
  completionRequired: true,
  photoRequired: true,
  notesAllowed: true,
  hasReference: true,
});
const base = {
  key: "",
  state: "projected",
  originalDate: "2030-01-14",
  currentDate: "2030-01-14",
  startTime: "09:00",
  type: "standard",
  propertyName,
  cancelled: false,
  requirements: "projected",
  baseSource: "property",
  baseTasks: 1,
  addOns: [{ name: "Oven cleaning", quantity: 2, unitLabel: "ovens" }],
  periodic: [],
  sections: [
    {
      label: "Kitchen",
      kind: "base",
      tasks: [task("Wipe the kitchen counters")],
    },
  ],
  hasMonthly: false,
};
const periodic = (name: string) => ({
  label: "Periodic work",
  kind: "periodic",
  tasks: [task(name)],
});
const saved = () => ({
  ...base,
  key: "saved:job",
  state: "saved",
  originalDate: "2030-01-07",
  currentDate: "2030-01-07",
  requirements: "captured",
  jobId: "job",
  jobStatus: "scheduled",
  periodic: [{ name: "Fans", slot: "Fans" }],
  sections: [...base.sections, periodic("Clean the saved ceiling fans")],
});
const projected = () => ({
  ...base,
  key: "projected:2030-01-14",
  periodic: [
    { name: "Rotation", slot: edited ? "Interior cabinets" : "Vents" },
  ],
  sections: [
    ...base.sections,
    periodic(
      edited ? "Clean projected interior cabinets" : "Clean projected vents",
    ),
  ],
});
(window as any).qaPreview = {
  queries: [] as any[],
  mutations: [] as string[],
  setMode: (next: string) => {
    mode = next;
    notify();
  },
  editRule: () => {
    edited = true;
    notify();
  },
};
export function useQuery(ref: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  if (args === "skip") return undefined;
  const name = getFunctionName(ref);
  if (name !== "upcomingServices:preview") return [];
  (window as any).qaPreview.queries.push(args);
  const start = args.offsetDays ? "2030-01-21" : "2030-01-07",
    end = args.offsetDays ? "2030-02-03" : "2030-01-20";
  let cards: any[] = [saved(), projected()],
    monthlyConsumed: any[] = [],
    issues: any[] = [],
    status = "active",
    overflow = false;
  if (mode === "ordinary")
    cards = [{ ...base, key: "ordinary", periodic: [], addOns: [] }];
  if (mode === "monthly")
    cards = [
      {
        ...projected(),
        periodic: [{ name: "Monthly baseboards", slot: "Baseboards" }],
        sections: [
          ...base.sections,
          periodic("Clean projected monthly baseboards"),
        ],
        hasMonthly: true,
      },
    ];
  if (mode === "claimed") {
    cards = [
      { ...saved(), hasMonthly: true, cancelled: true, jobStatus: "cancelled" },
      { ...base, key: "projected-quiet" },
    ];
    monthlyConsumed = [{ name: "Monthly baseboards", month: "2030-01" }];
  }
  if (mode === "moved") cards = [{ ...saved(), currentDate: "2030-01-10" }];
  if (mode === "cancelled")
    cards = [
      { ...saved(), cancelled: true, jobStatus: "cancelled", hasMonthly: true },
    ];
  if (mode === "paused" || mode === "ended") {
    status = mode;
    cards = [saved()];
  }
  if (mode === "attention") {
    issues = ["relationship", "assignments"];
    cards = [
      saved(),
      {
        ...base,
        key: "review",
        state: "review",
        requirements: "unavailable",
        sections: [],
        baseTasks: 0,
        addOns: [],
      },
    ];
  }
  if (mode === "overflow") {
    overflow = true;
    cards = [];
  }
  if (mode === "empty") cards = [];
  if (args.offsetDays)
    cards = [
      { ...projected(), key: "later", originalDate: start, currentDate: start },
    ];
  return {
    startDate: start,
    endDate: end,
    today: "2030-01-07",
    timezone: "America/New_York",
    propertyName,
    scheduleStatus: status,
    issues,
    validationLimited: true,
    overflow,
    hasEarlier: args.offsetDays > 0,
    hasLater: args.offsetDays + args.days < 90,
    cards,
    monthlyConsumed,
  };
}
export function usePaginatedQuery(ref: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  const name = getFunctionName(ref);
  return {
    results:
      args !== "skip" && name === "residentialSchedules:list"
        ? [
            {
              _id: "schedule",
              propertyId: "property",
              propertyName,
              status: "active",
              timezone: "America/New_York",
              type: "standard",
              frequency: "weekly",
              intervalWeeks: 1,
              daysOfWeek: [1],
              startDate: "2030-01-07",
              startTime: "09:00",
              durationMinutes: 120,
              cleanerIds: [],
              addOns: [],
              revision: 1,
            },
          ]
        : [],
    status: "Exhausted",
    loadMore: () => {},
  };
}
export function useMutation(ref: any) {
  return async () => {
    (window as any).qaPreview.mutations.push(getFunctionName(ref));
    throw Error("Unexpected mutation in read-only preview journey");
  };
}

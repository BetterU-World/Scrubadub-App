import { useState, useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
const notify = () => {
  version++;
  listeners.forEach((f) => f());
};
const property = {
  _id: "property",
  name: "Casa de la familia Rivera — Riverside residential property with a very long name",
  address: "123 Riverside Avenue",
  active: true,
  type: "residential",
};
const rows: any[] = [];
const occurrences: any[] = [];
const mutations = new Map();
(window as any).qaState = () => ({ rows, occurrences });
export function useQuery(ref: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  if (args === "skip") return undefined;
  const name = getFunctionName(ref);
  if (name === "queries/employees:getJobAssignees")
    return [{ _id: "worker", name: "Alex" }];
  if (
    name === "queries/employees:getMaintenanceWorkers" ||
    name === "queries/employees:getManagers" ||
    name === "queries/teams:listActiveForAssignment"
  )
    return [];
  if (name === "queries/properties:list") return [property];
  if (name === "jobRequirements:get")
    return {
      snapshotId: "snapshot",
      source: "system",
      capturedAt: Date.parse("2030-01-07T12:00Z"),
      requiresPropertyConditionCheck: false,
      sections: [
        {
          key: "system-section-0",
          label: "Kitchen",
          tasks: [
            {
              key: "system-task-0-0",
              label: "Clean the counters",
              completionRequired: true,
              photoRequired: false,
              notesAllowed: true,
            },
          ],
        },
        {
          key: "addon:oven:section",
          label: "Oven",
          addOn: { name: "Oven", lineKey: "oven", quantity: 1 },
          tasks: [
            {
              key: "oven-task",
              label: "Clean oven racks",
              completionRequired: true,
              photoRequired: true,
              notesAllowed: true,
            },
          ],
        },
      ],
    };
  if (name === "jobRequirements:previewRefresh")
    return { reason: "upToDate", differs: false, applicable: null };
  return null;
}
export function usePaginatedQuery(ref: any, args: any, options: any) {
  useSyncExternalStore(subscribe, () => version);
  const [limit, setLimit] = useState(options.initialNumItems);
  const name = getFunctionName(ref);
  const all =
    args === "skip"
      ? []
      : name === "residentialSchedules:list"
        ? rows
        : name === "residentialSchedules:properties"
          ? [property]
          : name === "residentialSchedules:addOns"
            ? [{ _id: "oven", name: "Oven", unitLabel: "oven" }]
            : name === "residentialSchedules:occurrences"
              ? occurrences.filter((o) => o.scheduleId === args.scheduleId)
              : [];
  return {
    results: all.slice(0, limit),
    status: all.length > limit ? "CanLoadMore" : "Exhausted",
    loadMore: (n: number) => setLimit(limit + n),
  };
}
export function useMutation(ref: any) {
  const name = getFunctionName(ref);
  if (!mutations.has(name))
    mutations.set(name, async (args: any) => {
      if (name === "residentialSchedules:save") {
        (window as any).qaSaved = structuredClone(args);
        if ((window as any).qaStale) throw { data: "residential.errors.stale" };
        let row = rows.find((r) => r._id === args.scheduleId);
        if (row) {
          Object.assign(row, args.settings, { revision: row.revision + 1 });
        } else {
          const id = "schedule-" + (rows.length + 1);
          row = {
            ...args.settings,
            _id: id,
            propertyName: property.name,
            status: "active",
            revision: 1,
            timezone: "America/New_York",
            lastGeneratedThrough: "2030-01-20",
          };
          rows.push(row);
          occurrences.push({
            _id: "occurrence-" + id,
            scheduleId: id,
            jobId: "job",
            originalDate: args.settings.startDate,
            scheduledDate: args.settings.startDate,
            status: "generated",
            jobStatus: "scheduled",
          });
        }
        notify();
        return row._id;
      }
      if (name === "residentialSchedules:setStatus") {
        (window as any).qaStatus = args;
        const row = rows.find((r) => r._id === args.scheduleId);
        Object.assign(row, { status: args.status, revision: row.revision + 1 });
        notify();
        return null;
      }
      if (name === "mutations/jobs:createQuick") {
        (window as any).qaOneTime = args;
        return "job";
      }
      return null;
    });
  return mutations.get(name);
}

import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import * as recurring from "../residential-recurrence/convex";
import * as execution from "../checklist-library/convex";
export { usePaginatedQuery } from "../residential-recurrence/convex";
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
const rows: any[] = [];
(window as any).qaPeriodic = () => rows;
const methods = new Map();
function operational(value: any) {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (
        Array.isArray(item.tasks) &&
        (item.addOn?.name === "Oven cleaning" || item.periodic)
      ) {
        delete item.addOn;
        item.periodic = { name: "Fans", slotName: "Fans" };
        item.label = "Periodic work";
        item.tasks[0].label = "Clean ceiling fans"; item.tasks[0].instructions = "Use the approved safe method.";
      } else if (
        item.addOn?.name === "Oven cleaning" ||
        item.sectionKey === "periodic:fixture:work"
      ) {
        delete item.addOn;
        item.periodic = { name: "Fans", slotName: "Fans" };
        item.sectionKey = "periodic:fixture:work";
        item.section = "Periodic work";
        item.itemName = "Clean ceiling fans"; item.instructions = "Use the approved safe method.";
      } else if (item.addOn?.name?.includes("Oven")) {
        delete item.addOn;
        item.periodic = { name: "Fans", slotName: "Fans" };
        item.label = "Periodic work";
        item.tasks[0].label = "Clean ceiling fans";
      }
    }
  }
  return value;
}
export function useQuery(ref: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  const name = getFunctionName(ref);
  if (name === "periodicRules:list") return args === "skip" ? undefined : rows;
  if (
    name.startsWith("jobRequirements:") ||
    name.startsWith("queries/forms:") ||
    name === "queries/jobs:get" ||
    name.startsWith("referencePhotos:") ||
    name.startsWith("fastMode:") ||
    name.includes("workerProfiles") ||
    name.startsWith("queries/companies:")
  ) {
    const value = execution.useQuery(ref, args);
    if (name === "jobRequirements:get" && value?.sections)
      operational(value.sections);
    if (name === "queries/forms:getItems") operational(value);
    return value;
  }
  if (
    name.startsWith("queries/employees:") ||
    name.startsWith("queries/teams:") ||
    name === "queries/properties:list"
  )
    return recurring.useQuery(ref, args);
  return execution.useQuery(ref, args);
}
export function useMutation(ref: any) {
  const name = getFunctionName(ref);
  if (name === "periodicRules:save") {
    if (!methods.has(name))
      methods.set(name, async (args: any) => {
        if ((window as any).qaPeriodicStale)
          throw { data: "periodic.errors.stale" };
        let row = rows.find((r) => r.id === args.ruleId);
        const slots = args.slots.map((s: any, i: number) => ({
          ...s,
          key: s.key ?? "slot-" + i,
          checklistRevisionId: "periodic-content-" + version + "-" + i,
        }));
        if (row)
          Object.assign(row, args, {
            slots,
            revisionId: "periodic-revision-" + version,
          });
        else {
          row = {
            ...args,
            slots,
            id: "rule-" + rows.length,
            effectiveDate: "2030-01-21",
            revisionId: "periodic-revision-" + version,
          };
          rows.push(row);
        }
        (window as any).qaPeriodicSaved = args;
        notify();
        return row.id;
      });
    return methods.get(name);
  }
  return name.startsWith("residentialSchedules:")
    ? recurring.useMutation(ref)
    : execution.useMutation(ref);
}

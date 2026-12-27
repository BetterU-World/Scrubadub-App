import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import type { WorkView } from "../../../convex/lib/estimatingWorkspaceModel";
const empty: unknown[] = [];
const blank = { archived: false, facts: {} };
const rows = new Map<string, WorkView>();
const receipts = new Map<string, any>();
const listeners = new Set<() => void>();
let version = 0,
  nextId = 0,
  discarded = false;
const lostResponse =
  new URLSearchParams(location.search).get("scenario") === "lost-response";
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const emit = () => {
  version++;
  listeners.forEach((fn) => fn());
};
const read = (args: any) =>
  rows.get(args.estimateId ?? args.walkthroughId) ?? blank;
const result = (row: WorkView, status: string) => ({
  estimateId: row.estimateId,
  walkthroughId: row.walkthroughId,
  requestId: row.requestId,
  estimateRevision: row.estimateRevision,
  walkthroughRevision: row.walkthroughRevision,
  status,
});
export function useQuery(reference: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  if (args === "skip") return undefined;
  const name = getFunctionName(reference);
  if (name.endsWith(":quickAccess")) return true;
  if (name.endsWith(":getWork")) return read(args);
  if (name.endsWith(":unreadCount")) return 0;
  if (name.endsWith(":listForSelect"))
    return [
      {
        _id: "fixture-client",
        displayName: "Avery Household",
        email: "sam@example.test",
      },
    ];
  if (name === "queries/properties:list")
    return [
      {
        _id: "fixture-property",
        clientRelationshipId: "fixture-client",
        name: "Juniper home",
        address: "1 Juniper Lane",
        type: "residential",
      },
    ];
  if (name.endsWith(":workspace"))
    return {
      draft: null,
      approval: null,
      proposal: null,
      facts: {},
      walkthroughArchived: false,
    };
  return empty;
}
export function usePaginatedQuery(reference: any, args: any) {
  useSyncExternalStore(subscribe, () => version);
  const results =
    args === "skip"
      ? []
      : getFunctionName(reference).endsWith(":listWork")
        ? [...new Set(rows.values())]
            .filter((row) =>
              args.kind === "estimates"
                ? !!row.estimateId
                : !!row.walkthroughId && !row.estimateId,
            )
            .filter((row) => row.archived === args.archived)
            .map((row) => ({
              ...result(row, "saved"),
              title:
                row.estimate?.context.title ??
                row.observations?.title ??
                row.estimate?.prospect?.name ??
                "",
              context: row.estimate?.context,
              input: row.estimate?.input,
              updatedAt: Date.now(),
              archived: row.archived,
            }))
        : [];
  return { results, status: "Exhausted", loadMore() {} };
}
export function useMutation(reference: any) {
  return async (args: any) => {
    const name = getFunctionName(reference);
    if (!name.startsWith("mutations/smartEstimates:")) return null;
    const receipt = receipts.get(args.operationKey);
    if (receipt) return { ...receipt, status: "recovered" };
    const row = structuredClone(read(args)) as WorkView;
    if (name.endsWith(":saveWork")) {
      if (args.estimate) {
        row.estimate = args.estimate;
        row.estimateId ??= `fixture-estimate-${++nextId}` as any;
        row.estimateRevision = (row.estimateRevision ?? 0) + 1;
      }
      if (args.observations) {
        row.observations = args.observations;
        row.walkthroughId ??= `fixture-walkthrough-${++nextId}` as any;
        row.walkthroughRevision = (row.walkthroughRevision ?? 0) + 1;
      }
    } else if (name.endsWith(":archiveWork")) {
      row.archived = args.archived;
      if (row.estimateId) row.estimateRevision!++;
      if (row.walkthroughId) row.walkthroughRevision!++;
    }
    if (row.estimateId) rows.set(row.estimateId, row);
    if (row.walkthroughId) rows.set(row.walkthroughId, row);
    const saved = result(row, "saved");
    receipts.set(args.operationKey, saved);
    emit();
    if (lostResponse && !discarded) {
      discarded = true;
      throw Error("Simulated successful response discarded — fixture only");
    }
    return saved;
  };
}

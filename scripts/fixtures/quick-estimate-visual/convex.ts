import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
const empty: unknown[] = [];
const customers = [{ _id: "fixture-client", displayName: "Rowan Ellis", email: "rowan@example.test", status: "active" }];
let snapshot = { draft: null as any, approval: null, propertyType: "residential", proposal: null, facts: {}, walkthroughId: undefined,
  walkthroughArchived: false, replacement: null, propertyChanged: false };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function useQuery(reference: Parameters<typeof getFunctionName>[0], args: any) {
  const workspace = useSyncExternalStore(subscribe, () => snapshot);
  if (args === "skip") return undefined;
  const name = getFunctionName(reference);
  if (name.endsWith(":quickAccess")) return true;
  if (name.endsWith(":profiles")) return empty;
  if (name.endsWith(":listForSelect")) return customers;
  if (name.endsWith(":workspace")) return workspace;
  return empty;
}
export function useMutation(reference: Parameters<typeof getFunctionName>[0]) {
  return async (args: any) => {
    const name = getFunctionName(reference);
    if (name.endsWith(":saveQuick")) {
      snapshot = { ...snapshot, draft: { id: "fixture-estimate", input: args.input, override: args.override, draftRevision: 1 } };
      listeners.forEach(fn => fn());
      return { requestId: "fixture-request", estimateId: "fixture-estimate" };
    }
    throw new Error("This isolated fixture supports only simulated Quick Estimate save");
  };
}

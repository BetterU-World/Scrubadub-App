import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
const empty: unknown[] = [];
const customers = [{ _id: "fixture-client", displayName: "Rowan Ellis", email: "rowan@example.test", status: "active" },
  { _id: "fixture-no-email", displayName: "Customer without email", status: "active" }];
let snapshot = { draft: null as any, approval: null, propertyType: "residential", proposal: null, facts: {}, walkthroughId: undefined,
  walkthroughArchived: false, replacement: null, propertyChanged: false };
const listeners = new Set<() => void>();
let savedOperation: string | undefined;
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
      if (savedOperation === args.idempotencyKey) return { requestId: "fixture-request", estimateId: "fixture-estimate", recovered: true };
      snapshot = { ...snapshot, draft: { id: "fixture-estimate", input: args.input, override: args.override, draftRevision: 1 } };
      savedOperation = args.idempotencyKey;
      listeners.forEach(fn => fn());
      // Explicit test-only scenario; no actual server or persistence is involved.
      if (new URLSearchParams(location.search).get("scenario") === "lost-response") throw new Error("Simulated response lost after commit");
      return { requestId: "fixture-request", estimateId: "fixture-estimate", recovered: false };
    }
    throw new Error("This isolated fixture supports only simulated Quick Estimate save");
  };
}

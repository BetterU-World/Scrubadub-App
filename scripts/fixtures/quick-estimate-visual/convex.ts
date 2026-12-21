import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
const empty: unknown[] = [];
const customers = [{ _id: "fixture-client", displayName: "Rowan Ellis", email: "rowan@example.test", status: "active" },
  { _id: "fixture-no-email", displayName: "Customer without email", status: "active" }];
let snapshot = { draft: null as any, approval: null, propertyType: "residential", proposal: null, facts: {}, walkthroughId: undefined,
  walkthroughArchived: false, replacement: null, propertyChanged: false };
const listeners = new Set<() => void>();
let savedOperation: string | undefined;
let privateDraft = { id: "fixture-private", draftRevision: 1, updatedAt: 1, archived: false,
  input: { strategy: "flat", cadence: "one_time", baseCents: 20000 }, prospect: { name: "Sam Avery", email: "sam@example.test" } } as any;
let privateOperation: string | undefined;
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function useQuery(reference: Parameters<typeof getFunctionName>[0], args: any) {
  const workspace = useSyncExternalStore(subscribe, () => snapshot);
  if (args === "skip") return undefined;
  const name = getFunctionName(reference);
  if (name.endsWith(":quickAccess")) return true;
  if (name.endsWith(":profiles")) return empty;
  if (name.endsWith(":listForSelect")) return customers;
  if (name.endsWith(":workspace")) return workspace;
  if (name.endsWith(":savedDraft")) return privateDraft;
  return empty;
}
export function usePaginatedQuery(reference: Parameters<typeof getFunctionName>[0], args: any) {
  useSyncExternalStore(subscribe, () => snapshot);
  return { results: args === "skip" ? [] : getFunctionName(reference).endsWith(":associationRequests")
    ? [{ id: "fixture-request", name: "Sam Avery", archived: false }] : [privateDraft], status: "Exhausted", loadMore: () => {} };
}
export function useMutation(reference: Parameters<typeof getFunctionName>[0]) {
  return async (args: any) => {
    const name = getFunctionName(reference);
    if (name.endsWith(":createPrivate") || name.endsWith(":savePrivate")) {
      if (privateOperation === args.operationKey) return { id: privateDraft.id, draftRevision: privateDraft.draftRevision, status: "recovered" };
      privateDraft = { ...privateDraft, input: args.input, override: args.override, profileRevisionId: args.profileRevisionId,
        prospect: args.prospect, draftRevision: privateDraft.draftRevision + 1 };
      privateOperation = args.operationKey; snapshot = { ...snapshot }; listeners.forEach(fn => fn());
      if (new URLSearchParams(location.search).get("scenario") === "lost-response") throw new Error("Simulated committed response discarded");
      return { id: privateDraft.id, draftRevision: privateDraft.draftRevision, status: "saved" };
    }
    if (name.endsWith(":archivePrivate") || name.endsWith(":restorePrivate")) {
      privateDraft = { ...privateDraft, archived: name.endsWith(":archivePrivate"), draftRevision: privateDraft.draftRevision + 1 };
      snapshot = { ...snapshot }; listeners.forEach(fn => fn());
      return { id: privateDraft.id, draftRevision: privateDraft.draftRevision, status: "saved" };
    }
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

import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { services as offerings, workRow } from "./guided";
const params = new URLSearchParams(location.search),
  mode = params.get("mode") ?? "configured";
const listeners = new Set<() => void>();
let state = {
  revision: 1,
  services: offerings.map((s, index) => ({
    ...s,
    ...(mode === "long" && index === 0
      ? {
          name: "Residential care with thoughtful attention to every detail",
          description:
            "Thoughtful cleaning with clear expectations and careful attention to your home. ".repeat(
              7,
            ),
        }
      : {}),
    archived: false,
    requestEnabled: true,
    displayOrder: index,
  })),
};
let company: any =
  mode === "loading"
    ? undefined
    : mode === "unavailable"
      ? null
      : {
          companyName: "Bright Harbor Cleaning",
          ...(mode === "dark"
            ? { appearance: { theme: "dark", accent: "#7c3aed" } }
            : {}),
          timezone: "America/New_York",
          ...(mode === "legacy"
            ? {}
            : { configuredServices: mode === "empty" ? [] : state.services }),
        };
const addOns = [
  {
    addOnId: "local-addon",
    name: "Interior windows",
    description: "Additional care for interior glass.",
    pricingMethod: "per_unit",
    priceCents: 1800,
    unitLabel: "window",
    selectionVersion: "one",
  },
];
let firstPayload: unknown,
  calls = 0;
export function useQuery(ref: Parameters<typeof getFunctionName>[0]) {
  const current = useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    () => state,
  );
  const name = getFunctionName(ref);
  if (name.endsWith(":getMyServices")) return current;
  if (name.endsWith(":getCompanyByRequestToken")) return company;
  if (name.endsWith(":getWork")) return workRow;
  if (name.endsWith(":listPublic")) return addOns;
  return [];
}
export function usePaginatedQuery() {
  return { results: [], status: "Exhausted", loadMore: () => {} };
}
export function useAction() {
  return async () => null;
}
export function useMutation(ref: Parameters<typeof getFunctionName>[0]) {
  return async (args: any) => {
    const name = getFunctionName(ref);
    if (name.endsWith(":saveServices")) {
      state = { revision: state.revision + 1, services: args.services };
      listeners.forEach((fn) => fn());
      return null;
    }
    if (name.endsWith(":saveWork")) {
      (window as any).ownerReceipt = args;
      return {
        requestId: "local-request",
        estimateId: "local-estimate",
        walkthroughId: "local-walkthrough",
        estimateRevision: 2,
        walkthroughRevision: 2,
        status: "saved",
      };
    }
    calls++;
    if (calls === 1) firstPayload = structuredClone(args);
    if (mode === "retry" && calls === 1) {
      company = { ...company, configuredServices: [] };
      state = { ...state, revision: state.revision + 1 };
      listeners.forEach((fn) => fn());
      throw Error("Connection interrupted");
    }
    if (mode === "rejected" && calls === 1)
      throw new ConvexError({
        code: "PUBLIC_REQUEST_REJECTED",
        reason: "invalid_submission",
      });
    if (
      mode === "retry" &&
      JSON.stringify(args) !== JSON.stringify(firstPayload)
    )
      throw Error("Retry payload changed");
    (window as any).submissionReceipt = {
      calls,
      samePayload: JSON.stringify(args) === JSON.stringify(firstPayload),
      payload: args,
    };
    return "local-receipt";
  };
}

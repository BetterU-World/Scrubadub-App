import { useSyncExternalStore } from "react";
import { getFunctionName } from "convex/server";
const params = new URLSearchParams(location.search);
const mode = params.get("mode") ?? "configured";
const services = [{ id: "service-a", name: "Residential care", category: "residential", icon: "home", description: "Thoughtful cleaning for your home.", requestEnabled: true, archived: false, displayOrder: 0 },
  { id: "service-b", name: "Office cleaning", category: "commercial", icon: "building", description: "A fresh, welcoming workplace.", requestEnabled: true, archived: false, displayOrder: 1 }];
const listeners = new Set<() => void>();
let state = { revision: 1, services };
const company = { companyName: "Bright Harbor Cleaning", timezone: "America/New_York",
  ...(mode === "legacy" ? {} : { configuredServices: mode === "empty" ? [] : services }) };
let firstPayload: unknown;
let calls = 0;
export function useQuery(ref: Parameters<typeof getFunctionName>[0]) {
  const current = useSyncExternalStore(callback => { listeners.add(callback); return () => { listeners.delete(callback); }; }, () => state);
  const name = getFunctionName(ref);
  if (name.endsWith(":getMyServices")) return current;
  if (name.endsWith(":getCompanyByRequestToken")) return company;
  return [];
}
export function useMutation(ref: Parameters<typeof getFunctionName>[0]) {
  return async (args: any) => {
    if (getFunctionName(ref).endsWith(":saveServices")) { state = { revision: state.revision + 1, services: args.services }; listeners.forEach(fn => fn()); return null; }
    calls++;
    if (calls === 1) firstPayload = structuredClone(args);
    if (mode === "retry" && calls === 1) throw Error("Connection interrupted");
    if (mode === "retry" && JSON.stringify(args) !== JSON.stringify(firstPayload)) throw Error("Retry payload changed");
    (window as any).submissionReceipt = { calls, samePayload: JSON.stringify(args) === JSON.stringify(firstPayload) };
    return "local-receipt";
  };
}

import type { Infer } from "convex/values";
import { canonicalSubscription } from "./subscriptionReliabilityModel";

type Snapshot = Infer<typeof canonicalSubscription>;
export function selectCanonicalSubscription(currentId: string | undefined, customerId: string, companyId: string, subscriptions: Snapshot[]) {
  if (subscriptions.some(s => s.customerId !== customerId || (s.companyMetadata && s.companyMetadata !== companyId))) return { state: "conflict" as const };
  const candidates = subscriptions.filter(s => !["canceled", "incomplete_expired"].includes(s.status));
  if (candidates.length > 1) return { state: "conflict" as const };
  const current = subscriptions.find(s => s.id === currentId);
  if (currentId && !current) return { state: "unresolved" as const };
  const selected = candidates[0] ?? current;
  return selected ? { state: "verified" as const, selected } : { state: "unresolved" as const };
}

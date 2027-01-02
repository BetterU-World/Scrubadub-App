import { v, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";

export const serviceCategory = v.union(...(["residential", "deep_clean", "str", "move_in_out", "commercial", "carpet", "organizing", "restocking", "custom"] as const).map(value => v.literal(value)));
export const serviceIcon = v.union(...(["sparkles", "home", "building", "key", "laundry", "box"] as const).map(value => v.literal(value)));
export const companyServiceInput = v.object({
  id: v.optional(v.string()), name: v.string(), description: v.optional(v.string()),
  included: v.optional(v.string()), excluded: v.optional(v.string()),
  category: serviceCategory, icon: serviceIcon, requestEnabled: v.boolean(),
  archived: v.boolean(),
});
export const companyService = v.object({ ...companyServiceInput.fields, id: v.string(), displayOrder: v.number() });
export type CompanyService = Infer<typeof companyService>;
export const serviceSnapshot = v.object({ id: v.string(), name: v.string(), category: serviceCategory,
  description: v.optional(v.string()), included: v.optional(v.string()), excluded: v.optional(v.string()) });

/** Temporary server-only cohort. Empty/unset admits nobody; never controlled by public arguments. */
export function configuredServicesEnabled(companyId: string) {
  return (process.env.SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS ?? "").split(",").map(id => id.trim()).filter(Boolean).includes(companyId);
}

export function legacyServices(site: Doc<"companySites"> | null): CompanyService[] {
  return (site?.services ?? []).map((name, index) => {
    const detail = site?.presentation?.serviceDetails?.find(item => item.index === index && item.name === name);
    return { id: `legacy_${index}`, name, description: detail?.description, included: detail?.included,
      excluded: detail?.excluded, category: "custom", icon: "sparkles", requestEnabled: false, archived: false, displayOrder: index };
  });
}

export function reconcileServices(previous: CompanyService[] | undefined, inputs: Infer<typeof companyServiceInput>[]) {
  if (inputs.length > 64 || inputs.filter(item => !item.archived).length > 8) throw Error("Too many services");
  const seen = new Set<string>();
  const result: CompanyService[] = inputs.map((input, displayOrder) => {
    const id = input.id;
    if (id && (!previous?.some(item => item.id === id) || seen.has(id))) throw Error("Invalid service identity");
    if (id) seen.add(id);
    const name = input.name.trim();
    if (!name || name.length > 60) throw Error("Service name must contain 1–60 characters");
    for (const text of [input.description, input.included, input.excluded]) if ((text?.length ?? 0) > 600) throw Error("Service description is too long");
    return { ...input, id: id ?? crypto.randomUUID(), name, description: input.description?.trim() || undefined,
      included: input.included?.trim() || undefined, excluded: input.excluded?.trim() || undefined, displayOrder };
  });
  // Omission archives identities instead of destroying them. No later ID reuse.
  for (const old of previous ?? []) if (!seen.has(old.id)) result.push({ ...old, archived: true, requestEnabled: false, displayOrder: result.length });
  if (result.length > 64) throw Error("Too many historical services");
  return result;
}

export function serviceProjection(definitions: CompanyService[]) {
  const active = definitions.filter(item => !item.archived);
  return { services: active.map(item => item.name), serviceDetails: active.map((item, index) => ({
    index, name: item.name, description: item.description, included: item.included, excluded: item.excluded,
  })) };
}

export function publicRequestServices(site: Doc<"companySites"> | null) {
  // Only explicit request publication is sufficient; never fall back to draft marketing copy.
  return (site?.serviceDefinitions ?? []).filter(item => item.requestEnabled && !item.archived).map(item => ({
    id: item.id, name: item.name, description: item.description, category: item.category, icon: item.icon,
  }));
}

export function resolveRequestedService(site: Doc<"companySites"> | null, id?: string, hint?: string) {
  const eligible = (site?.serviceDefinitions ?? []).filter(item => item.requestEnabled && !item.archived);
  if (id) {
    const selected = eligible.find(item => item.id === id);
    if (!selected) throw Error("Selected service is unavailable");
    return selected;
  }
  // A legacy name is only trusted if exactly one eligible definition matches.
  const matches = eligible.filter(item => item.name.toLocaleLowerCase() === hint?.toLocaleLowerCase());
  return matches.length === 1 ? matches[0] : undefined;
}

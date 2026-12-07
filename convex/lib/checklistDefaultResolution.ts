import type { Doc } from "../_generated/dataModel";
import type { QueryCtx, MutationCtx } from "../_generated/server";

export function defaultCompatibility(definition: Doc<"checklistDefinitions">, jobType: string, propertyType: string) {
  if (definition.state !== "active") return "archived" as const;
  if (definition.purpose !== "execution" || !definition.applicability.jobTypes.some(type => type === jobType) ||
    !definition.applicability.propertyTypes.some(type => type === propertyType)) return "incompatible" as const;
  return "valid" as const;
}

export async function resolveChecklistDefault(ctx: QueryCtx | MutationCtx, binding: Doc<"checklistDefaults">) {
  const definition = await ctx.db.get(binding.definitionId);
  if (!definition || definition.companyId !== binding.companyId) return { status: "unavailable" as const, definition: null, revision: null };
  if (definition.scopePropertyId) return { status: "incompatible" as const, definition, revision: null };
  const status = defaultCompatibility(definition, binding.jobType, binding.propertyType);
  if (status !== "valid") return { status, definition, revision: null };
  const revision = definition.currentRevisionId ? await ctx.db.get(definition.currentRevisionId) : null;
  if (!revision || revision.companyId !== binding.companyId || revision.definitionId !== definition._id ||
    revision.purpose !== "execution" || !revision.applicability.jobTypes.includes(binding.jobType) ||
    !revision.applicability.propertyTypes.includes(binding.propertyType)) return { status: "unavailable" as const, definition, revision: null };
  return { status: "valid" as const, definition, revision };
}

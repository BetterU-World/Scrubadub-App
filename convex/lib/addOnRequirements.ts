import type { Doc } from "../_generated/dataModel";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { ChecklistContent } from "./checklistDefinitionModel";
import { REFERENCE_LIMITS } from "./referencePhotoModel";
type Sections = ChecklistContent["sections"];
export function validateComposedRequirements(sections: Sections) {
  if (
    sections.length > 200 ||
    sections.reduce((n, s) => n + s.tasks.length, 0) > 2000 ||
    sections.reduce(
      (n, s) =>
        n + s.tasks.reduce((m, t) => m + (t.referencePhotoIds?.length ?? 0), 0),
      0,
    ) > REFERENCE_LIMITS.perChecklist ||
    new TextEncoder().encode(JSON.stringify(sections)).byteLength > 512 * 1024
  )
    throw Error(
      "Combined cleaning requirements exceed safe limits. Shorten the configured checklists before scheduling or refreshing this job.",
    );
}
export async function composeAddOnRequirements(
  ctx: QueryCtx | MutationCtx,
  job: Pick<Doc<"jobs">, "companyId" | "type"> &
    Partial<
      Pick<
        Doc<"jobs">,
        "acceptedProposalAddOnSnapshots" | "requiredAddOnSnapshots"
      >
    >,
  base: Sections,
  propertyType?: string,
) {
  const lines =
    job.acceptedProposalAddOnSnapshots ?? job.requiredAddOnSnapshots ?? [];
  if (lines.length > 50) throw Error("Too many operational add-on lines");
  const sections: Sections = [...base];
  const revisions: {
    sectionKey: string;
    revisionId: Doc<"checklistRevisions">["_id"];
  }[] = [];
  const revisionCache = new Map<string, Doc<"checklistRevisions"> | null>();
  const seen = new Set<string>(),
    cache = new Map<string, Doc<"checklistRevisions"> | null>();
  for (const line of lines) {
    // Deliberately never consult customerPricingSnapshot, offers, names or prices.
    if (!line.sourceCompanyAddOnId) continue;
    const lineKey =
      "sourceProposalLineItemId" in line
        ? line.sourceProposalLineItemId
        : line.snapshotId;
    if (!lineKey || lineKey.length > 200 || seen.has(lineKey))
      throw Error("Invalid operational add-on identity");
    seen.add(lineKey);
    let revision = cache.get(line.sourceCompanyAddOnId);
    if (revision === undefined) {
      const catalog = await ctx.db.get(line.sourceCompanyAddOnId);
      if (!catalog || catalog.companyId !== job.companyId)
        throw Error("Operational add-on not found or access denied");
      const definition = catalog.checklistDefinitionId
        ? await ctx.db.get(catalog.checklistDefinitionId)
        : null;
      revision =
        definition?.companyId === job.companyId &&
        definition.purpose === "add_on" &&
        !definition.scopePropertyId &&
        definition.state === "active" &&
        catalog.isActive &&
        catalog.archivedAt === undefined &&
        definition.currentRevisionId
          ? revisionCache.has(definition.currentRevisionId)
            ? revisionCache.get(definition.currentRevisionId)!
            : await ctx.db.get(definition.currentRevisionId)
          : null;
      if (revision && definition?.currentRevisionId)
        revisionCache.set(definition.currentRevisionId, revision);
      if (
        revision &&
        (revision.companyId !== job.companyId ||
          revision.definitionId !== definition!._id ||
          revision.purpose !== "add_on")
      )
        throw Error("Invalid add-on checklist revision");
      cache.set(line.sourceCompanyAddOnId, revision);
    }
    if (
      !revision ||
      !revision.applicability.jobTypes.includes(job.type) ||
      !propertyType ||
      !revision.applicability.propertyTypes.some(
        (type) => type === propertyType,
      )
    )
      continue;
    for (const section of revision.sections) {
      const key = "addon:" + encodeURIComponent(lineKey) + ":" + section.key;
      sections.push({
        key,
        label: section.label,
        addOn: {
          lineKey,
          name: line.name,
          ...(line.quantity !== undefined ? { quantity: line.quantity } : {}),
          ...(line.unitLabel ? { unitLabel: line.unitLabel } : {}),
        },
        tasks: section.tasks.map((task) => ({
          ...task,
          key: "addon:" + encodeURIComponent(lineKey) + ":" + task.key,
        })),
      });
      revisions.push({ sectionKey: key, revisionId: revision._id });
    }
    validateComposedRequirements(sections);
  }
  validateComposedRequirements(sections);
  return { sections, revisions };
}

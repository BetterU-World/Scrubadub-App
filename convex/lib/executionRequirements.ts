import { ConvexError } from "convex/values";
import { composePeriodicRequirements, claimPeriodicMonths, type PeriodicCache } from "./periodicRequirements";
import { composeAddOnRequirements, validateComposedRequirements } from "./addOnRequirements";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { ChecklistContent } from "./checklistDefinitionModel";
import { defaultCompatibility, resolveChecklistDefault } from "./checklistDefaultResolution";
import { transferReferencePhotos } from "./referencePhotos";
import { getFormTemplate } from "./constants";
import { isPropertyConditionSection, jobRequiresPropertyConditionCheck } from "./propertyConditionRequirements";

type Ctx = QueryCtx | MutationCtx;
type Sections = ChecklistContent["sections"];
export type RequirementContext = Pick<Doc<"jobs">, "companyId" | "type" | "propertyId" | "commercialAccountId" | "requiresPropertyConditionCheck" | "sharedFromJobId" | "propertySnapshot"> & Partial<Pick<Doc<"jobs">, "acceptedProposalAddOnSnapshots" | "requiredAddOnSnapshots" | "residentialScheduleId" | "residentialEpochId" | "residentialSlot" | "originalOccurrenceDate">>;

export async function sectionsDigest(sections: Sections) {
  const encoded = new TextEncoder().encode(JSON.stringify(sections));
  if (encoded.byteLength > 512 * 1024) throw new Error("Execution requirements exceed 512 KiB");
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export function systemRequirementSections(type: string, propertyType?: string): Sections {
  return getFormTemplate(type, propertyType).map((section, sectionIndex) => ({
    key: `system-section-${sectionIndex}`, label: section.section,
    ...(isPropertyConditionSection(section.section) ? { propertyConditionCheck: true } : {}),
    tasks: section.items.map((label, taskIndex) => ({ key: `system-task-${sectionIndex}-${taskIndex}`, label,
      completionRequired: true, photoRequired: false, notesAllowed: true })),
  }));
}

export async function ownedProperty(ctx: Ctx, companyId: Id<"companies">, propertyId: Id<"properties">) {
  const property = await ctx.db.get(propertyId);
  if (!property || property.companyId !== companyId) throw new Error("Property not found or access denied");
  return property;
}

async function resolveBaseExecutionRequirements(ctx: Ctx, context: RequirementContext, options: { ignoreProperty?: boolean; periodicCache?: PeriodicCache } = {}) {
  if (context.sharedFromJobId) {
    // Only used by the already-authorized onward-share path for legacy sources.
    // Their server-created location snapshot is operational context, never a
    // license to resolve either tenant's current private configuration.
    const type = context.propertySnapshot?.type;
    const propertyType: Doc<"properties">["type"] | undefined = type === "residential" || type === "commercial" || type === "vacation_rental" || type === "office" ? type : undefined;
    return { source: "system" as const, propertyType, revision: null, sections: systemRequirementSections(context.type, propertyType) };
  }
  const property = context.propertyId ? await ownedProperty(ctx, context.companyId, context.propertyId) : null;
  let propertyType = property?.type;
  if (context.commercialAccountId) {
    const account = await ctx.db.get(context.commercialAccountId);
    if (!account || account.companyId !== context.companyId) throw new Error("Commercial account not found or access denied");
    // The account is explicitly commercial; it does not imply the narrower office subtype.
    if (!property) propertyType = "commercial";
  }
  if (property?.active && !options.ignoreProperty) {
    const binding = await ctx.db.query("propertyChecklistBindings").withIndex("by_companyId_propertyId_jobType", q =>
      q.eq("companyId", context.companyId).eq("propertyId", property._id).eq("jobType", context.type)).unique();
    const definition = binding ? await ctx.db.get(binding.definitionId) : null;
    if (definition && definition.companyId === context.companyId && definition.scopePropertyId === property._id &&
      defaultCompatibility(definition, context.type, property.type) === "valid") {
      const revision = definition.currentRevisionId ? await ctx.db.get(definition.currentRevisionId) : null;
      if (revision && revision.companyId === context.companyId && revision.definitionId === definition._id &&
        revision.purpose === "execution" && revision.applicability.jobTypes.includes(context.type) &&
        revision.applicability.propertyTypes.includes(property.type)) {
        return { source: "property" as const, propertyType, revision, sections: revision.sections };
      }
    }
  }
  if (propertyType) {
    const binding = await ctx.db.query("checklistDefaults").withIndex("by_companyId_jobType_propertyType", q =>
      q.eq("companyId", context.companyId).eq("jobType", context.type).eq("propertyType", propertyType!)).unique();
    const resolved = binding ? await resolveChecklistDefault(ctx, binding) : null;
    if (resolved?.status === "valid" && resolved.revision) {
      return { source: "company" as const, propertyType, revision: resolved.revision, sections: resolved.revision.sections };
    }
  }
  return { source: "system" as const, propertyType, revision: null, sections: systemRequirementSections(context.type, propertyType) };
}

export async function resolveExecutionRequirements(ctx: Ctx, context: RequirementContext, options: { ignoreProperty?: boolean; periodicCache?: PeriodicCache } = {}) {
  const base = await resolveBaseExecutionRequirements(ctx, context, options);
  const composed = context.sharedFromJobId ? { sections: base.sections, revisions: [] } : await composeAddOnRequirements(ctx, context, base.sections, base.propertyType);
  const periodic = await composePeriodicRequirements(ctx, context, composed.sections, options.periodicCache);
  return { ...base, periodicRevisions: periodic.periodicRevisions, sections: periodic.sections, addOnRevisions: composed.revisions, referenceRevisions: [...(base.revision ? base.sections.map(s => ({ sectionKey: s.key, revisionId: base.revision!._id })) : []), ...composed.revisions, ...periodic.periodicRevisions.map(row => ({ sectionKey: row.sectionKey, revisionId: row.checklistRevisionId }))] };
}

export async function storeRequirementBody(ctx: MutationCtx, companyId: Id<"companies">, sections: Sections) {
  validateComposedRequirements(sections);
  const digest = await sectionsDigest(sections);
  const existing = await ctx.db.query("executionRequirementBodies").withIndex("by_companyId_digest", q =>
    q.eq("companyId", companyId).eq("digest", digest)).unique();
  return existing?._id ?? await ctx.db.insert("executionRequirementBodies", { companyId, digest, sections, createdAt: Date.now() });
}

const contextKey = (context: RequirementContext) => JSON.stringify([context.companyId, context.propertyId ?? null, context.commercialAccountId ?? null, context.type, context.residentialEpochId ?? null, context.residentialSlot ?? null, context.residentialEpochId ? context.originalOccurrenceDate ?? null : null, (context.acceptedProposalAddOnSnapshots ?? context.requiredAddOnSnapshots ?? []).map(line => [line.sourceCompanyAddOnId ?? null, "sourceProposalLineItemId" in line ? line.sourceProposalLineItemId : line.snapshotId, line.name, line.quantity ?? null, line.unitLabel ?? null])]);
export async function prepareJobRequirements(ctx: MutationCtx, context: RequirementContext, cache?: PeriodicCache) {
  const resolved = await resolveExecutionRequirements(ctx, context, { periodicCache: cache });
  if (cache && context.residentialEpochId) {
    const digest = await sectionsDigest(resolved.sections);
    cache.preparedBodies ??= new Set();
    if (!cache.preparedBodies.has(digest)) {
      const bytes = new TextEncoder().encode(JSON.stringify(resolved.sections)).byteLength;
      if ((cache.preparedBytes ?? 0) + bytes > 4 * 1024 * 1024) throw new ConvexError("periodic.errors.batch");
      cache.preparedBytes = (cache.preparedBytes ?? 0) + bytes; cache.preparedBodies.add(digest);
    }
  }
  return { contextKey: contextKey(context), fields: { source: resolved.source, propertyType: resolved.propertyType,
    ...(resolved.addOnRevisions.length || resolved.periodicRevisions.length || context.residentialEpochId ? { bodyId: await storeRequirementBody(ctx, context.companyId, resolved.sections), baseRevisionId: resolved.revision?._id, addOnRevisions: resolved.addOnRevisions, periodicRevisions: resolved.periodicRevisions, ...(context.residentialEpochId && context.residentialSlot && context.originalOccurrenceDate ? { periodicIdentity: { epochId: context.residentialEpochId, ordinal: context.residentialSlot, originalDate: context.originalOccurrenceDate } } : {}) } : resolved.revision ? { definitionId: resolved.revision.definitionId, revisionId: resolved.revision._id }
      : { bodyId: await storeRequirementBody(ctx, context.companyId, resolved.sections) }) } };
}

export async function readCapturedRequirements(ctx: Ctx, job: Doc<"jobs">) {
  if (!job.executionSnapshotId) return null;
  const snapshot = await ctx.db.get(job.executionSnapshotId);
  if (!snapshot || snapshot.companyId !== job.companyId || snapshot.jobId !== job._id) throw new Error("Invalid execution snapshot");
  if (snapshot.revisionId && snapshot.definitionId && !snapshot.bodyId) {
    const revision = await ctx.db.get(snapshot.revisionId);
    if (!revision || revision.companyId !== job.companyId || revision.definitionId !== snapshot.definitionId || revision.purpose !== "execution") throw new Error("Execution revision unavailable");
    return { snapshot, sections: revision.sections };
  }
  const body = snapshot.bodyId ? await ctx.db.get(snapshot.bodyId) : null;
  if (!body || body.companyId !== job.companyId || snapshot.revisionId || snapshot.definitionId) throw new Error("Execution body unavailable");
  return { snapshot, sections: body.sections };
}

export async function legacyMaterializedSections(ctx: Ctx, job: Doc<"jobs">): Promise<Sections | null> {
  const form = await ctx.db.query("forms").withIndex("by_jobId", q => q.eq("jobId", job._id)).first();
  if (!form) return null;
  if (form.companyId !== job.companyId) throw new Error("Invalid source execution form");
  const items = await ctx.db.query("formItems").withIndex("by_formId", q => q.eq("formId", form._id)).take(2001);
  if (items.length > 2000 || !items.length) throw new Error("Source execution form requires manual review before sharing");
  const sections: Sections = [];
  const groups = new Map<string, Sections[number]>();
  for (const item of items.sort((a, b) => a.order - b.order)) {
    const identity = item.sectionKey ?? `legacy:${item.section}`;
    let section = groups.get(identity);
    if (!section) {
      section = { ...(item.periodic ? { periodic: item.periodic } : {}), ...(item.addOn ? { addOn: item.addOn } : {}), key: item.sectionKey ?? `shared-section-${groups.size}`, label: item.section, tasks: [] };
      groups.set(identity, section);
      sections.push(section);
    }
    section.tasks.push({ key: item.taskKey ?? `shared-task-${item._id}`, label: item.itemName,
      ...(item.instructions ? { instructions: item.instructions } : {}),
      ...(item.referencePhotoIds?.length ? { referencePhotoIds: item.referencePhotoIds } : {}),
      completionRequired: item.completionRequired ?? true, photoRequired: item.photoRequired ?? false, notesAllowed: item.notesAllowed ?? true });
  }
  return sections;
}

/** Call in the job insertion transaction. No historical backfill or form writes. */
export async function captureJobRequirements(ctx: MutationCtx, jobId: Id<"jobs">,
  options: { actorId?: Id<"users">; refreshRequestId?: string; sharedSource?: Doc<"jobs">; prepared?: Awaited<ReturnType<typeof prepareJobRequirements>> } = {}) {
  const job = await ctx.db.get(jobId);
  if (!job) throw new Error("Job not found");
  if (job.executionSnapshotId && !options.refreshRequestId) return job.executionSnapshotId;
  let fields;
  if (options.sharedSource) {
    if (job.sharedFromJobId !== options.sharedSource._id || job.companyId === options.sharedSource.companyId) throw new Error("Invalid operational transfer");
    const captured = await readCapturedRequirements(ctx, options.sharedSource);
    const materialized = captured ? null : await legacyMaterializedSections(ctx, options.sharedSource);
    // Legacy source jobs are not backfilled. Resolve only for this new shared copy.
    const resolved = captured || materialized ? null : await resolveExecutionRequirements(ctx, options.sharedSource);
    const transferred = await transferReferencePhotos(ctx, options.sharedSource, job, captured?.sections ?? materialized ?? resolved!.sections, options.actorId);
    fields = { source: "shared" as const, bodyId: await storeRequirementBody(ctx, job.companyId, transferred),
      sharedSourceSnapshotId: captured?.snapshot._id,
      propertyType: captured?.snapshot.propertyType ?? resolved?.propertyType,
      requiresPropertyConditionCheck: captured?.snapshot.requiresPropertyConditionCheck ?? jobRequiresPropertyConditionCheck(options.sharedSource) };
  } else {
    if (job.sharedFromJobId) throw new Error("Shared requirements must be transferred by the sharing transaction");
    const prepared = options.prepared ?? await prepareJobRequirements(ctx, job);
    if (prepared.contextKey !== contextKey(job)) throw new Error("Prepared requirements context mismatch");
    fields = { ...prepared.fields, requiresPropertyConditionCheck: jobRequiresPropertyConditionCheck(job) };
  }
  if ("periodicRevisions" in fields && fields.periodicRevisions) await claimPeriodicMonths(ctx, job, fields.periodicRevisions);
  const snapshotId = await ctx.db.insert("jobExecutionSnapshots", { companyId: job.companyId, jobId, jobType: job.type,
    ...fields, capturedAt: Date.now(), capturedByUserId: options.actorId,
    previousSnapshotId: job.executionSnapshotId, refreshRequestId: options.refreshRequestId });
  await ctx.db.patch(job._id, { executionSnapshotId: snapshotId });
  return snapshotId;
}

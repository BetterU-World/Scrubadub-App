import { v, type Infer } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import {
  mutation,
  query,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  checklistJobType,
  checklistPropertyType,
  checklistRevisionDocument,
  checklistDefinitionDocument,
  checklistWriteResult,
} from "./lib/checklistDefinitionModel";
import {
  formalInspection,
  criterionOutcome,
  qualityResult,
} from "./lib/qualityInspectionModel";
import {
  authorizeQualityInspection,
  authorizeQualityJob,
  requireQualityEligibility,
} from "./lib/qualityInspectionAuth";
import {
  currentChecklistRevision,
  ownedChecklist,
  requireChecklistManager,
  insertChecklist,
} from "./lib/checklistDefinitions";
import { copyChecklistContent } from "./lib/checklistDefinitionValidation";
import { requireSubscriptionOperation } from "./lib/subscriptionOperations";
import { consumeAttachmentUpload } from "./lib/attachmentUploads";
import { logAudit } from "./lib/helpers";

const auth = { sessionToken: v.string() };
const scope = {
  propertyId: v.optional(v.id("properties")),
  jobType: checklistJobType,
  propertyType: checklistPropertyType,
};
type Scope = {
  propertyId?: Id<"properties">;
  jobType: Infer<typeof checklistJobType>;
  propertyType: Infer<typeof checklistPropertyType>;
};
async function propertyScope(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  value: Scope,
  write = false,
) {
  if (!value.propertyId) return;
  const property = await ctx.db.get(value.propertyId);
  if (
    !property ||
    property.companyId !== companyId ||
    (write && !property.active) ||
    property.type !== value.propertyType
  )
    throw Error("Invalid property scope");
}
function compatible(definition: Doc<"checklistDefinitions">, value: Scope) {
  return (
    definition.state === "active" &&
    definition.purpose === "inspection" &&
    (!definition.scopePropertyId ||
      definition.scopePropertyId === value.propertyId) &&
    definition.applicability.jobTypes.includes(value.jobType) &&
    definition.applicability.propertyTypes.includes(value.propertyType)
  );
}
async function binding(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  value: Scope,
) {
  return ctx.db
    .query("qualityInspectionBindings")
    .withIndex("by_companyId_propertyId_jobType_propertyType", (q) =>
      q
        .eq("companyId", companyId)
        .eq("propertyId", value.propertyId)
        .eq("jobType", value.jobType)
        .eq("propertyType", value.propertyType),
    )
    .unique();
}
async function resolve(ctx: QueryCtx | MutationCtx, job: Doc<"jobs">) {
  const property = job.propertyId ? await ctx.db.get(job.propertyId) : null;
  const snapshot = job.executionSnapshotId
    ? await ctx.db.get(job.executionSnapshotId)
    : null;
  const snapshotPropertyType = (
    ["residential", "commercial", "vacation_rental", "office"] as const
  ).find((type) => type === job.propertySnapshot?.type);
  const propertyType =
    property?.companyId === job.companyId
      ? property.type
      : (snapshot?.propertyType ?? snapshotPropertyType);
  if (!propertyType) return null;
  const value: Scope = {
    propertyId:
      property?.companyId === job.companyId ? property._id : undefined,
    jobType: job.type,
    propertyType,
  };
  const local = value.propertyId
    ? await binding(ctx, job.companyId, value)
    : null;
  const company = await binding(ctx, job.companyId, {
    ...value,
    propertyId: undefined,
  });
  for (const candidate of [local, company]) {
    const definition = candidate
      ? await ctx.db.get(candidate.definitionId)
      : null;
    if (
      definition &&
      definition.companyId === job.companyId &&
      compatible(definition, value)
    ) {
      return {
        definition,
        revision: await currentChecklistRevision(ctx, definition),
        ...value,
      };
    }
  }
  return null;
}

export const catalog = query({
  args: {
    ...auth,
    propertyId: v.optional(v.id("properties")),
    state: v.union(v.literal("active"), v.literal("archived")),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(checklistDefinitionDocument),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 50)
      throw Error("Invalid page size");
    if (args.propertyId) {
      const property = await ctx.db.get(args.propertyId);
      if (!property || property.companyId !== user.companyId)
        throw Error("Access denied");
    }
    const page = await ctx.db
      .query("checklistDefinitions")
      .withIndex("by_companyId_scopePropertyId_purpose_state", (q) =>
        q
          .eq("companyId", user.companyId)
          .eq("scopePropertyId", args.propertyId)
          .eq("purpose", "inspection")
          .eq("state", args.state),
      )
      .paginate(args.paginationOpts);
    return {
      page: page.page,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});
export const getBinding = query({
  args: { ...auth, ...scope },
  returns: v.union(v.id("checklistDefinitions"), v.null()),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    await propertyScope(ctx, user.companyId, args);
    return (await binding(ctx, user.companyId, args))?.definitionId ?? null;
  },
});
export const propertyContext = query({
  args: { ...auth, propertyId: v.id("properties") },
  returns: v.object({ type: checklistPropertyType, active: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    const property = await ctx.db.get(args.propertyId);
    if (!property || property.companyId !== user.companyId)
      throw Error("Access denied");
    return { type: property.type, active: property.active };
  },
});
export const setBinding = mutation({
  args: {
    ...auth,
    ...scope,
    definitionId: v.union(v.id("checklistDefinitions"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    await requireSubscriptionOperation(
      ctx,
      user.companyId,
      "operational_configuration",
    );
    await propertyScope(ctx, user.companyId, args, true);
    if (args.definitionId) {
      const definition = await ownedChecklist(
        ctx,
        user.companyId,
        args.definitionId,
      );
      if (!compatible(definition, args))
        throw Error("Choose an active applicable inspection standard");
      await currentChecklistRevision(ctx, definition);
    }
    const previous = await binding(ctx, user.companyId, args);
    if (args.definitionId) {
      const fields = {
        companyId: user.companyId,
        propertyId: args.propertyId,
        jobType: args.jobType,
        propertyType: args.propertyType,
        definitionId: args.definitionId,
        updatedAt: Date.now(),
        updatedById: user._id,
      };
      if (previous) await ctx.db.patch(previous._id, fields);
      else await ctx.db.insert("qualityInspectionBindings", fields);
    } else if (previous) await ctx.db.delete(previous._id);
    await logAudit(ctx, {
      companyId: user.companyId,
      userId: user._id,
      action: "select_quality_standard",
      entityType: "quality_standard",
      entityId: args.propertyId ?? "company",
      details: JSON.stringify({
        jobType: args.jobType,
        propertyType: args.propertyType,
        definitionId: args.definitionId,
      }),
    });
    return null;
  },
});
export const copyToProperty = mutation({
  args: {
    ...auth,
    propertyId: v.id("properties"),
    sourceDefinitionId: v.id("checklistDefinitions"),
  },
  returns: checklistWriteResult,
  handler: async (ctx, args) => {
    const user = await requireChecklistManager(ctx, args.sessionToken);
    await requireSubscriptionOperation(
      ctx,
      user.companyId,
      "operational_configuration",
    );
    const property = await ctx.db.get(args.propertyId);
    const definition = await ownedChecklist(
      ctx,
      user.companyId,
      args.sourceDefinitionId,
    );
    if (
      !property ||
      property.companyId !== user.companyId ||
      !property.active ||
      definition.scopePropertyId ||
      definition.purpose !== "inspection" ||
      definition.state !== "active" ||
      !definition.applicability.propertyTypes.includes(property.type)
    )
      throw Error("Invalid property standard source");
    const revision = await currentChecklistRevision(ctx, definition);
    return insertChecklist(ctx, user, copyChecklistContent(revision), {
      scopePropertyId: property._id,
      source: { definitionId: definition._id, revisionId: revision._id },
    });
  },
});

const inspectionView = v.object({
  id: v.id("managerInspections"),
  managerId: v.id("users"),
  createdAt: v.number(),
  formal: formalInspection,
});
export const jobView = query({
  args: {
    ...auth,
    jobId: v.id("jobs"),
    inspectionId: v.optional(v.id("managerInspections")),
  },
  returns: v.object({
    canInspect: v.boolean(),
    eligible: v.boolean(),
    cycleOpen: v.boolean(),
    standard: v.union(checklistRevisionDocument, v.null()),
    assessment: v.union(inspectionView, v.null()),
  }),
  handler: async (ctx, args) => {
    const { user, job } = await authorizeQualityJob(
      ctx,
      args.sessionToken,
      args.jobId,
    );
    const id =
      args.inspectionId ??
      job.activeQualityInspectionId ??
      job.qualityInspectionSummary?.inspectionId;
    const assessment = id ? await ctx.db.get(id) : null;
    if (
      assessment &&
      (assessment.companyId !== user.companyId ||
        assessment.jobId !== job._id ||
        !assessment.formal)
    )
      throw Error("Access denied");
    const resolved = !assessment ? await resolve(ctx, job) : null;
    const standard = assessment?.formal
      ? await ctx.db.get(assessment.formal.revisionId)
      : (resolved?.revision ?? null);
    return {
      canInspect: user.role === "manager" || job.assignedManagerId === user._id,
      eligible: ["submitted", "approved"].includes(job.status),
      cycleOpen: job.inspectionCycleOpen !== false,
      standard,
      assessment: assessment?.formal
        ? {
            id: assessment._id,
            managerId: assessment.managerId,
            createdAt: assessment.createdAt,
            formal: assessment.formal,
          }
        : null,
    };
  },
});
export const history = query({
  args: {
    ...auth,
    jobId: v.id("jobs"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(
      v.object({
        id: v.id("managerInspections"),
        createdAt: v.number(),
        formal: v.object({
          standardName: v.string(),
          state: v.union(
            v.literal("draft"),
            v.literal("finalized"),
            v.literal("withdrawn"),
          ),
          inspectorName: v.string(),
          outcome: v.optional(
            v.union(
              v.literal("passed"),
              v.literal("failed"),
              v.literal("not_applicable"),
            ),
          ),
        }),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    await authorizeQualityJob(ctx, args.sessionToken, args.jobId);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      throw Error("Invalid page size");
    const page = await ctx.db
      .query("managerInspections")
      .withIndex("by_jobId_kind", (q) =>
        q.eq("jobId", args.jobId).eq("kind", "formal"),
      )
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      isDone: page.isDone,
      continueCursor: page.continueCursor,
      page: page.page.map((row) => {
        if (!row.formal) throw Error("Invalid inspection");
        const { standardName, state, inspectorName, outcome } = row.formal;
        return {
          id: row._id,
          createdAt: row.createdAt,
          formal: { standardName, state, inspectorName, outcome },
        };
      }),
    };
  },
});
export const begin = mutation({
  args: { ...auth, jobId: v.id("jobs") },
  returns: v.id("managerInspections"),
  handler: async (ctx, args) => {
    const { user, job } = await authorizeQualityJob(
      ctx,
      args.sessionToken,
      args.jobId,
      true,
    );
    requireQualityEligibility(job);
    if (job.activeQualityInspectionId) return job.activeQualityInspectionId;
    if (job.inspectionCycleOpen === false) throw Error("quality.errors.closed");
    const standard = await resolve(ctx, job);
    if (!standard) throw Error("quality.errors.noStandard");
    if (standard.revision.sections.flatMap((s) => s.tasks).length > 200)
      throw Error("Inspection standard exceeds 200 criteria");
    const now = Date.now();
    const id = await ctx.db.insert("managerInspections", {
      jobId: job._id,
      companyId: user.companyId,
      managerId: user._id,
      kind: "formal",
      severity: "none",
      createdAt: now,
      formal: {
        definitionId: standard.definition._id,
        revisionId: standard.revision._id,
        standardName: standard.revision.name,
        propertyId: job.propertyId,
        propertyType: standard.propertyType,
        jobType: job.type,
        executionSnapshotId: job.executionSnapshotId,
        executionSequence:
          job.submittedExecutionSequence ?? job.approvedExecutionSequence,
        state: "draft",
        version: 0,
        inspectorName: user.name.slice(0, 200),
        results: [],
      },
    });
    await ctx.db.patch(job._id, {
      activeQualityInspectionId: id,
      qualityInspectionSummary: {
        inspectionId: id,
        state: "draft",
        updatedAt: now,
      },
    });
    await ctx.db.insert("qualityInspectionEvents", {
      companyId: user.companyId,
      inspectionId: id,
      operationId: "begin",
      version: 0,
      actorId: user._id,
      actorName: user.name.slice(0, 200),
      at: now,
      kind: "begin",
    });
    return id;
  },
});
const editArgs = {
  ...auth,
  inspectionId: v.id("managerInspections"),
  expectedVersion: v.number(),
  operationId: v.string(),
};
function checkOperation(operationId: string) {
  if (!/^[\w-]{8,120}$/.test(operationId))
    throw Error("Invalid operation identity");
}
async function duplicate(
  ctx: MutationCtx,
  id: Id<"managerInspections">,
  operationId: string,
  actorId: Id<"users">,
) {
  checkOperation(operationId);
  return ctx.db
    .query("qualityInspectionEvents")
    .withIndex("by_inspectionId_operationId", (q) =>
      q.eq("inspectionId", id).eq("operationId", `${actorId}:${operationId}`),
    )
    .unique();
}
function checkVersion(
  formal: Infer<typeof formalInspection>,
  expected: number,
) {
  if (formal.version !== expected) throw Error("quality.errors.conflict");
  if (formal.state === "withdrawn") throw Error("quality.errors.closed");
}
async function criteria(
  ctx: QueryCtx | MutationCtx,
  formal: Infer<typeof formalInspection>,
) {
  const revision = await ctx.db.get(formal.revisionId);
  if (!revision) throw Error("Inspection standard unavailable");
  return revision.sections.flatMap((section) => section.tasks);
}
function validateResults(
  tasks: Awaited<ReturnType<typeof criteria>>,
  results: Infer<typeof qualityResult>[],
) {
  for (const task of tasks) {
    const result = results.find((r) => r.criterionKey === task.key);
    if (!result) {
      if (task.completionRequired) throw Error("quality.errors.incomplete");
      continue;
    }
    if (result.outcome === "not_applicable" && !task.allowNotApplicable)
      throw Error("quality.errors.notApplicable");
    if (result.outcome !== "pass" && result.note.trim().length < 5)
      throw Error("quality.errors.details");
    if (task.photoRequired && !result.photos.length)
      throw Error("quality.errors.photo");
  }
  if (!results.length) throw Error("quality.errors.incomplete");
  return results.some((r) => r.outcome === "fail")
    ? ("failed" as const)
    : results.some((r) => r.outcome === "pass")
      ? ("passed" as const)
      : ("not_applicable" as const);
}
function unchangedContext(
  job: Doc<"jobs">,
  formal: Infer<typeof formalInspection>,
) {
  if (
    job.type !== formal.jobType ||
    job.propertyId !== formal.propertyId ||
    job.executionSnapshotId !== formal.executionSnapshotId ||
    (job.submittedExecutionSequence ?? job.approvedExecutionSequence) !==
      formal.executionSequence
  )
    throw Error("quality.errors.contextChanged");
}
export const saveCriterion = mutation({
  args: {
    ...editArgs,
    criterionKey: v.string(),
    outcome: criterionOutcome,
    note: v.string(),
    reason: v.optional(v.string()),
    photos: v.array(
      v.object({
        storageId: v.id("_storage"),
        intentId: v.id("attachmentUploadIntents"),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const { user, job, inspection, formal } = await authorizeQualityInspection(
      ctx,
      args.sessionToken,
      args.inspectionId,
      true,
    );
    const previousOperation = await duplicate(
      ctx,
      inspection._id,
      args.operationId,
      user._id,
    );
    if (previousOperation) return previousOperation.version;
    checkVersion(formal, args.expectedVersion);
    requireQualityEligibility(job);
    unchangedContext(job, formal);
    if (
      formal.state === "draft" &&
      job.activeQualityInspectionId !== inspection._id
    )
      throw Error("quality.errors.closed");
    const tasks = await criteria(ctx, formal),
      task = tasks.find((t) => t.key === args.criterionKey);
    if (!task) throw Error("Invalid criterion");
    if (
      args.note.length > 2000 ||
      (args.reason?.length ?? 0) > 1000 ||
      args.photos.length > 5
    )
      throw Error("Inspection content limit");
    if (args.outcome === "not_applicable" && !task.allowNotApplicable)
      throw Error("quality.errors.notApplicable");
    if (args.outcome !== "pass" && args.note.trim().length < 5)
      throw Error("quality.errors.details");
    const before = formal.results.find((r) => r.criterionKey === task.key);
    if (
      (formal.state === "finalized" ||
        (before && before.actorId !== user._id)) &&
      (args.reason?.trim().length ?? 0) < 5
    )
      throw Error("quality.errors.reason");
    const now = Date.now(),
      photos = [...(before?.photos ?? [])];
    if (photos.length + args.photos.length > 5)
      throw Error("Maximum five photos per criterion");
    for (const photo of args.photos) {
      await consumeAttachmentUpload(
        ctx,
        args.sessionToken,
        {
          kind: "qualityInspectionPhoto",
          inspectionId: inspection._id,
          criterionKey: task.key,
        },
        photo.storageId,
        photo.intentId,
      );
      photos.push({
        storageId: photo.storageId,
        actorId: user._id,
        actorName: user.name.slice(0, 200),
        at: now,
      });
    }
    const after = {
      criterionKey: task.key,
      outcome: args.outcome,
      note: args.note.trim(),
      photos,
      actorId: user._id,
      actorName: user.name.slice(0, 200),
      at: now,
    };
    const results = [
      ...formal.results.filter((r) => r.criterionKey !== task.key),
      after,
    ];
    if (
      results.reduce((n, r) => n + r.photos.length, 0) > 50 ||
      new TextEncoder().encode(JSON.stringify(results)).byteLength > 512 * 1024
    )
      throw Error("Inspection content limit");
    const outcome =
      formal.state === "finalized"
        ? validateResults(tasks, results)
        : undefined;
    const version = formal.version + 1;
    await ctx.db.patch(inspection._id, {
      formal: {
        ...formal,
        results,
        version,
        ...(outcome ? { outcome, amendedAt: now } : {}),
      },
    });
    if (
      outcome &&
      job.qualityInspectionSummary?.inspectionId === inspection._id
    )
      await ctx.db.patch(job._id, {
        qualityInspectionSummary: {
          inspectionId: inspection._id,
          state: outcome,
          updatedAt: now,
        },
      });
    await ctx.db.insert("qualityInspectionEvents", {
      companyId: user.companyId,
      inspectionId: inspection._id,
      operationId: `${user._id}:${args.operationId}`,
      version,
      actorId: user._id,
      actorName: user.name.slice(0, 200),
      at: now,
      kind: "criterion",
      reason: args.reason?.trim(),
      before,
      after,
    });
    return version;
  },
});
export const finalize = mutation({
  args: editArgs,
  returns: v.number(),
  handler: async (ctx, args) => {
    const { user, job, inspection, formal } = await authorizeQualityInspection(
      ctx,
      args.sessionToken,
      args.inspectionId,
      true,
    );
    const previousOperation = await duplicate(
      ctx,
      inspection._id,
      args.operationId,
      user._id,
    );
    if (previousOperation) return previousOperation.version;
    checkVersion(formal, args.expectedVersion);
    requireQualityEligibility(job);
    unchangedContext(job, formal);
    if (
      formal.state !== "draft" ||
      job.activeQualityInspectionId !== inspection._id
    )
      throw Error("quality.errors.closed");
    const outcome = validateResults(
        await criteria(ctx, formal),
        formal.results,
      ),
      now = Date.now(),
      version = formal.version + 1;
    await ctx.db.patch(inspection._id, {
      formal: {
        ...formal,
        state: "finalized",
        version,
        outcome,
        originalOutcome: outcome,
        finalizedAt: now,
        finalizedById: user._id,
        finalizedByName: user.name.slice(0, 200),
      },
    });
    await ctx.db.patch(job._id, {
      inspectionCycleOpen: false,
      activeQualityInspectionId: undefined,
      qualityInspectionSummary: {
        inspectionId: inspection._id,
        state: outcome,
        updatedAt: now,
      },
    });
    await ctx.db.insert("qualityInspectionEvents", {
      companyId: user.companyId,
      inspectionId: inspection._id,
      operationId: `${user._id}:${args.operationId}`,
      version,
      actorId: user._id,
      actorName: user.name.slice(0, 200),
      at: now,
      kind: "finalize",
    });
    await logAudit(ctx, {
      companyId: user.companyId,
      userId: user._id,
      action: "finalize_quality_inspection",
      entityType: "managerInspection",
      entityId: inspection._id,
      details: outcome,
    });
    return version;
  },
});
export const withdraw = mutation({
  args: { ...editArgs, reason: v.string() },
  returns: v.number(),
  handler: async (ctx, args) => {
    const { user, job, inspection, formal } = await authorizeQualityInspection(
      ctx,
      args.sessionToken,
      args.inspectionId,
      true,
    );
    const previousOperation = await duplicate(
      ctx,
      inspection._id,
      args.operationId,
      user._id,
    );
    if (previousOperation) return previousOperation.version;
    checkVersion(formal, args.expectedVersion);
    if (
      formal.state !== "draft" ||
      job.activeQualityInspectionId !== inspection._id
    )
      throw Error("quality.errors.closed");
    if (args.reason.trim().length < 5 || args.reason.length > 1000)
      throw Error("quality.errors.reason");
    const now = Date.now(),
      version = formal.version + 1;
    await ctx.db.patch(inspection._id, {
      formal: { ...formal, state: "withdrawn", version },
    });
    await ctx.db.patch(job._id, {
      activeQualityInspectionId: undefined,
      qualityInspectionSummary: {
        inspectionId: inspection._id,
        state: "withdrawn",
        updatedAt: now,
      },
    });
    await ctx.db.insert("qualityInspectionEvents", {
      companyId: user.companyId,
      inspectionId: inspection._id,
      operationId: `${user._id}:${args.operationId}`,
      version,
      actorId: user._id,
      actorName: user.name.slice(0, 200),
      at: now,
      kind: "withdraw",
      reason: args.reason.trim(),
    });
    return version;
  },
});
export const events = query({
  args: {
    ...auth,
    inspectionId: v.id("managerInspections"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(
      v.object({
        version: v.number(),
        actorName: v.string(),
        at: v.number(),
        kind: v.string(),
        reason: v.optional(v.string()),
        before: v.optional(qualityResult),
        after: v.optional(qualityResult),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    await authorizeQualityInspection(ctx, args.sessionToken, args.inspectionId);
    if (args.paginationOpts.numItems < 1 || args.paginationOpts.numItems > 20)
      throw Error("Invalid page size");
    const page = await ctx.db
      .query("qualityInspectionEvents")
      .withIndex("by_inspectionId_version", (q) =>
        q.eq("inspectionId", args.inspectionId),
      )
      .order("desc")
      .paginate(args.paginationOpts);
    return {
      isDone: page.isDone,
      continueCursor: page.continueCursor,
      page: page.page.map(
        ({ version, actorName, at, kind, reason, before, after }) => ({
          version,
          actorName,
          at,
          kind,
          reason,
          before,
          after,
        }),
      ),
    };
  },
});
export const evidenceUrls = query({
  args: {
    ...auth,
    inspectionId: v.id("managerInspections"),
    criterionKey: v.string(),
  },
  returns: v.array(
    v.object({
      storageId: v.id("_storage"),
      url: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, args) => {
    const { formal } = await authorizeQualityInspection(
      ctx,
      args.sessionToken,
      args.inspectionId,
    );
    const result = formal.results.find(
      (r) => r.criterionKey === args.criterionKey,
    );
    return Promise.all(
      (result?.photos ?? []).map(async (photo) => ({
        storageId: photo.storageId,
        url: await ctx.storage.getUrl(photo.storageId),
      })),
    );
  },
});

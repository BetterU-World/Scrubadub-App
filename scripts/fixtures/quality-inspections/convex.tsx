import { getFunctionName } from "convex/server";
import { state, standard, changed, useVersion, actor } from "./state";
import photo from "../checklist-library/reference-a.png";
export function useQuery(ref: any, args: any) {
  useVersion();
  if (args === "skip") return undefined;
  const name = getFunctionName(ref);
  if (name === "qualityInspections:jobView") {
    const row =
      state.assessments.find((r: any) => r.id === args.inspectionId) ??
      state.assessments[0];
    return {
      canInspect: actor() === "manager",
      eligible: ["submitted", "approved"].includes(state.status),
      cycleOpen: state.cycleOpen,
      standard: row
        ? state.revisions.find((r: any) => r._id === row.formal.revisionId)
        : standard,
      assessment: row ?? null,
    };
  }
  if (name === "qualityInspections:evidenceUrls")
    return [{ storageId: "photo", url: photo }];
  if (name === "referencePhotos:urls")
    return args.assetIds.map((assetId: string) => ({ assetId, url: photo }));
  if (name === "qualityInspections:propertyContext")
    return { type: "residential", active: !state.propertyArchived };
  if (name === "qualityInspections:getBinding")
    return args.propertyId ? state.propertyBinding : state.binding;
  if (name === "queries/checklistDefinitions:get") {
    const definition = state.definitions.find(
      (d: any) => d._id === args.definitionId,
    );
    return definition
      ? {
          definition,
          revision: state.revisions.find(
            (r: any) => r._id === definition.currentRevisionId,
          ),
        }
      : undefined;
  }
  return undefined;
}
export function usePaginatedQuery(ref: any, args: any) {
  useVersion();
  if (args === "skip")
    return { results: [], status: "Exhausted", loadMore() {} };
  const name = getFunctionName(ref);
  let results: any[] = [];
  if (name === "qualityInspections:history") results = state.assessments;
  if (name === "qualityInspections:events")
    results = state.events
      .filter((e: any) => e.inspectionId === args.inspectionId)
      .toReversed();
  if (name === "qualityInspections:catalog")
    results = state.definitions.filter(
      (d: any) =>
        d.state === args.state && d.scopePropertyId === args.propertyId,
    );
  return {
    results: structuredClone(results),
    status: "Exhausted",
    loadMore() {},
  };
}
export function useMutation(ref: any) {
  const name = getFunctionName(ref);
  return async (args: any) => {
    let result: any = null;
    if (name === "qualityInspections:begin") {
      const id = "inspection-" + (state.assessments.length + 1);
      const definition = state.definitions.find(
        (d: any) => d._id === (state.propertyBinding ?? state.binding),
      );
      const revision = state.revisions.find(
        (r: any) => r._id === definition.currentRevisionId,
      );
      state.assessments.unshift({
        id,
        managerId: actor(),
        createdAt: Date.now(),
        formal: {
          definitionId: definition._id,
          revisionId: revision._id,
          standardName: revision.name,
          propertyId: "property",
          propertyType: "residential",
          jobType: "standard",
          state: "draft",
          version: 0,
          inspectorName: actor(),
          results: [],
        },
      });
      result = id;
    }
    if (name === "attachmentUploads:begin")
      return {
        uploadUrl: "/fixture-upload",
        contentType: "image/png",
        intentId: "intent-" + crypto.randomUUID(),
      };
    if (
      [
        "qualityInspections:saveCriterion",
        "qualityInspections:finalize",
        "qualityInspections:withdraw",
      ].includes(name)
    ) {
      const row = state.assessments.find(
          (r: any) => r.id === args.inspectionId,
        ),
        formal = row.formal;
      if (formal.version !== args.expectedVersion)
        throw Error("quality.errors.conflict");
      if (
        name !== "qualityInspections:withdraw" &&
        !["submitted", "approved"].includes(state.status)
      )
        throw Error("quality.errors.ineligible");
      if (name === "qualityInspections:saveCriterion") {
        const before = formal.results.find(
          (r: any) => r.criterionKey === args.criterionKey,
        );
        const after = {
          criterionKey: args.criterionKey,
          outcome: args.outcome,
          note: args.note,
          photos: [
            ...(before?.photos ?? []),
            ...args.photos.map((p: any) => ({
              storageId: p.storageId,
              actorId: actor(),
              actorName: actor(),
              at: Date.now(),
            })),
          ],
          actorId: actor(),
          actorName: actor(),
          at: Date.now(),
        };
        formal.results = [
          ...formal.results.filter(
            (r: any) => r.criterionKey !== args.criterionKey,
          ),
          after,
        ];
        state.events.push({
          inspectionId: row.id,
          version: formal.version + 1,
          actorName: actor(),
          at: Date.now(),
          kind: "criterion",
          reason: args.reason,
          before,
          after,
        });
        if (formal.state === "finalized") {
          formal.outcome = formal.results.some((r: any) => r.outcome === "fail")
            ? "failed"
            : "passed";
          formal.amendedAt = Date.now();
        }
      }
      if (name === "qualityInspections:finalize") {
        const tasks = state.revisions
          .find((r: any) => r._id === formal.revisionId)
          .sections.flatMap((s: any) => s.tasks);
        for (const task of tasks) {
          const r = formal.results.find(
            (r: any) => r.criterionKey === task.key,
          );
          if (!r) throw Error("quality.errors.incomplete");
          if (task.photoRequired && !r.photos.length)
            throw Error("quality.errors.photo");
        }
        formal.outcome = formal.results.some((r: any) => r.outcome === "fail")
          ? "failed"
          : "passed";
        formal.originalOutcome = formal.outcome;
        formal.state = "finalized";
        formal.finalizedAt = Date.now();
        formal.finalizedByName = actor();
        state.cycleOpen = false;
      }
      if (name === "qualityInspections:withdraw") formal.state = "withdrawn";
      formal.version++;
      result = formal.version;
    }
    if (name === "mutations/inspections:reopenInspection")
      state.cycleOpen = true;
    if (name === "qualityInspections:setBinding") {
      if (args.propertyId) state.propertyBinding = args.definitionId;
      else state.binding = args.definitionId;
    }
    if (
      name === "mutations/checklistDefinitions:create" ||
      name === "qualityInspections:copyToProperty"
    ) {
      const source = state.definitions.find(
        (d: any) => d._id === args.sourceDefinitionId,
      );
      const content =
        args.content ??
        state.revisions.find((r: any) => r._id === source.currentRevisionId);
      const id = "definition-" + crypto.randomUUID(),
        revisionId = "revision-" + crypto.randomUUID();
      const sections = content.sections.map((s: any) => ({
        ...s,
        key: s.key ?? crypto.randomUUID(),
        tasks: s.tasks.map((t: any) => ({
          ...t,
          key: t.key ?? crypto.randomUUID(),
        })),
      }));
      state.definitions.push({
        ...state.definitions[0],
        _id: id,
        name: content.name,
        currentRevisionId: revisionId,
        scopePropertyId: args.propertyId,
      });
      state.revisions.push({
        ...standard,
        ...content,
        _id: revisionId,
        definitionId: id,
        sections,
      });
      result = { definitionId: id, revisionId };
    }
    if (name === "mutations/checklistDefinitions:publishRevision") {
      const definition = state.definitions.find(
        (d: any) => d._id === args.definitionId,
      );
      const id = "revision-" + crypto.randomUUID();
      state.revisions.push({
        ...standard,
        ...args.content,
        _id: id,
        definitionId: definition._id,
        number: 2,
      });
      definition.currentRevisionId = id;
      definition.name = args.content.name;
    }
    if (
      name === "mutations/checklistDefinitions:archive" ||
      name === "mutations/checklistDefinitions:restore"
    )
      state.definitions.find((d: any) => d._id === args.definitionId).state =
        name.endsWith("archive") ? "archived" : "active";
    changed();
    return result;
  };
}

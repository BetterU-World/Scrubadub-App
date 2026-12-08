import { useState } from "react";
import { getFunctionName } from "convex/server";
import { currentActor, changed, names, state, useVersion } from "./state";
import photo from "../checklist-library/reference-a.png";
const canWrite = () =>
  state.job.status === "in_progress" &&
  currentActor() !== "owner" &&
  !(currentActor() === "A" && state.revokedA);
export function useQuery(ref: any, args: any) {
  useVersion();
  if (args === "skip") return undefined;
  const name = getFunctionName(ref);
  if (name === "queries/jobs:get")
    return {
      ...state.job,
      canCurrentUserExecute:
        currentActor() === "owner" ||
        !(currentActor() === "A" && state.revokedA),
      canCurrentUserSubmit: true,
    };
  if (name === "queries/forms:getByJob")
    return {
      _id: "form",
      status: state.job.status,
      cleanerId: "A",
      photoStorageIds: [],
    };
  if (name === "queries/forms:getItems") return state.items;
  if (name === "queries/forms:fastModeEligibility") return true;
  if (name === "workerCompensation:submissionCandidates")
    return ["A", "B"]
      .filter((n) => n !== "A" || !state.revokedA)
      .map((userId) => ({ userId, displayName: names[userId] }));
  if (name === "collaborativeExecution:list")
    return {
      canWrite: canWrite(),
      canCorrect:
        currentActor() === "owner" && state.job.status === "in_progress",
      entries: state.entries
        .filter((e: any) => e.itemId === args.itemId)
        .map((e: any) => ({
          id: e.id,
          kind: e.kind,
          authorName: names[e.authorId],
          editedByName:
            e.editorId && e.editorId !== e.authorId
              ? names[e.editorId]
              : undefined,
          own: e.authorId === currentActor(),
          revision: e.revision,
          note: e.note,
          photoUrl: e.photoStorageId ? photo : null,
          updatedAt: Date.now(),
        })),
    };
  return null;
}
export function usePaginatedQuery(ref: any, args: any, opts: any) {
  useVersion();
  const [count, setCount] = useState(opts.initialNumItems);
  const rows = state.events
    .filter((e: any) => e.itemId === args.itemId)
    .toReversed();
  return {
    results: rows.slice(0, count),
    status: rows.length > count ? "CanLoadMore" : "Exhausted",
    loadMore: (n: number) => setCount(count + n),
  };
}
const methods = new Map();
const error = (code: string) => {
  throw { data: "collaboration.errors." + code };
};
function record(item: any, before: any, after: any, reason?: string) {
  state.events.push({
    id: crypto.randomUUID(),
    itemId: item._id,
    actorName: names[currentActor()],
    at: Date.now(),
    kind: after.note ? "note" : "completion",
    reason,
    before,
    after,
    beforePhotoUrl: before.photoStorageId ? photo : null,
    afterPhotoUrl: after.photoStorageId ? photo : null,
  });
  item.lastContribution = { name: names[currentActor()], at: Date.now() };
}
function complete(
  item: any,
  value: boolean,
  expected: number,
  reviewer = false,
  reason?: string,
) {
  if (item.completed === value) return;
  if ((item.completionRevision ?? 0) !== expected) error("conflict");
  if (
    item.completed &&
    item.completionConfirmation?.confirmedById !== currentActor() &&
    !reviewer
  )
    error("ownership");
  record(item, { completed: item.completed }, { completed: value }, reason);
  item.completed = value;
  item.completionRevision = (item.completionRevision ?? 0) + 1;
  item.completionConfirmation = value
    ? {
        method: "individual",
        confirmedById: currentActor(),
        confirmedByName: names[currentActor()],
        confirmedAt: Date.now(),
      }
    : undefined;
}
export function useMutation(ref: any) {
  const name = getFunctionName(ref);
  if (!methods.has(name))
    methods.set(name, async (args: any) => {
      if (name === "attachmentUploads:begin")
        return {
          uploadUrl: location.origin + "/fixture-upload",
          intentId: crypto.randomUUID(),
          contentType: "image/png",
        };
      if (name === "mutations/forms:updateScore") return null;
      if (name === "mutations/forms:submit") {
        if (
          state.items.some(
            (i: any) => !i.completed || (i.photoRequired && !i.photoStorageId),
          )
        )
          throw Error("Missing required work");
        state.job.status = "submitted";
        changed();
        return { alreadySubmitted: false };
      }
      if (
        !canWrite() &&
        !(
          currentActor() === "owner" &&
          name === "collaborativeExecution:correct"
        )
      )
        error("closed");
      const item = state.items.find((i: any) => i._id === args.itemId);
      if (name === "mutations/forms:updateItem")
        complete(item, args.completed, args.expectedRevision ?? 0);
      else if (name === "mutations/forms:confirmSection")
        state.items
          .filter((i: any) => i.sectionKey === args.sectionKey && !i.completed)
          .forEach((i: any) => complete(i, true, i.completionRevision ?? 0));
      else if (
        name === "collaborativeExecution:add" ||
        name === "collaborativeExecution:correct"
      ) {
        if (state.requests[args.operationId]) return null;
        const reviewer = name === "collaborativeExecution:correct";
        if (
          reviewer &&
          (currentActor() !== "owner" || args.reason.trim().length < 5)
        )
          error("reviewer");
        if (args.kind === "completion")
          complete(
            item,
            args.completed,
            args.expectedRevision,
            reviewer,
            args.reason,
          );
        else {
          let entry = args.contributionId
            ? state.entries.find((e: any) => e.id === args.contributionId)
            : null;
          if (entry) {
            if (entry.authorId !== currentActor() && !reviewer)
              error("ownership");
            if (entry.revision !== args.expectedRevision) error("conflict");
            const before = {
              note: entry.note,
              photoStorageId: entry.photoStorageId,
            };
            entry.note = args.note;
            entry.photoStorageId = args.photoStorageId;
            entry.revision++;
            entry.editorId = currentActor();
            record(
              item,
              before,
              { note: entry.note, photoStorageId: entry.photoStorageId },
              args.reason,
            );
          } else {
            entry = {
              id: crypto.randomUUID(),
              itemId: item._id,
              authorId: currentActor(),
              kind: args.kind,
              note: args.note,
              photoStorageId: args.photoStorageId,
              revision: 0,
            };
            state.entries.push(entry);
            record(
              item,
              {},
              args.kind === "note"
                ? { note: args.note }
                : { photoStorageId: args.photoStorageId },
            );
            item.contributionCount = (item.contributionCount ?? 0) + 1;
          }
          if (args.kind === "photo" && !item.photoStorageId) {
            item.photoStorageId = args.photoStorageId;
            item.primaryPhotoContributionId = entry.id;
          }
          if (
            args.kind === "note" &&
            (!item.note || item.primaryNoteContributionId === entry.id)
          ) {
            item.note = entry.note;
            item.primaryNoteContributionId = entry.id;
          }
        }
        state.requests[args.operationId] = true;
      } else throw Error("Unexpected synthetic mutation " + name);
      state.items = state.items.map((i: any) => ({
        ...i,
        photoUrl: i.photoStorageId ? photo : null,
      }));
      changed();
      return null;
    });
  return methods.get(name);
}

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
  if (name === "taskExceptions:get") return exceptionData();
  if (name === "taskExceptions:evidence")
    return (
      state.reports
        .find((r: any) => r.id === args.exceptionId)
        ?.evidence.map((e: any) => ({
          url: photo,
          uploaderId: e.uploaderId,
          at: e.at,
        })) ?? []
    );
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
        .filter((e: any) => !args.itemId || e.itemId === args.itemId)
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
  const rows = (
    getFunctionName(ref) === "taskExceptions:history"
      ? state.exceptionEvents
      : state.events
  )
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
      if (name === "mutations/jobs:resumeJob") {
        state.job.currentPauseStartedAt = undefined;
        changed();
        return null;
      }
      if (name.startsWith("taskExceptions:"))
        return exceptionMutation(name, args);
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
          .filter(
            (i: any) =>
              i.sectionKey === args.sectionKey &&
              !i.completed &&
              !state.reports.some((r: any) => r.itemId === i._id && r.active),
          )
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

function exceptionData() {
  return {
    status: state.job.status,
    token:
      String(state.reviewRevision) +
      JSON.stringify(
        state.items.map((i: any) => [i.completed, i.completionRevision]),
      ),
    reviewer: currentActor() === "owner",
    canReopen: currentActor() === "owner",
    canReport: canWrite(),
    remediationPaused: state.job.currentPauseStartedAt !== undefined,
    canHandoff: canWrite(),
    disposition: state.job.disposition,
    endedAt: state.job.visitEndedAt,
    endedBy: state.job.endedBy,
    tasks: state.items.map((i: any) => ({
      id: i._id,
      name: i.itemName,
      completed: i.completed,
      completionRequired: true,
      photoRequired: i.photoRequired,
      completionRevision: i.completionRevision ?? 0,
    })),
    reports: state.reports.map((r: any) => ({
      ...r,
      evidenceCount: r.evidence.length,
    })),
  };
}
function exceptionMutation(name: string, args: any) {
  const action = name.split(":")[1];
  if (state.requests[args.operationId]) return state.requests[args.operationId];
  const details =
    action === "report" ? args.note : (args.details ?? args.reason);
  const actor = currentActor();
  const record = (kind: string, before?: any, after?: any) =>
    state.exceptionEvents.push({
      id: crypto.randomUUID(),
      actorName: names[actor],
      at: Date.now(),
      action: kind,
      reason: details,
      before: before ? JSON.stringify(before) : undefined,
      after: after ? JSON.stringify(after) : undefined,
    });
  if (action === "report") {
    if (!canWrite()) throw Error("exceptions.errors.closed");
    const r = {
      id: crypto.randomUUID(),
      itemId: args.itemId,
      reporterId: actor,
      reporterName: names[actor],
      createdAt: Date.now(),
      reason: args.reason,
      note: args.note,
      state: "open",
      active: true,
      revision: 1,
      evidence: args.photoStorageId
        ? [
            {
              storageId: args.photoStorageId,
              uploaderId: actor,
              at: Date.now(),
            },
          ]
        : [],
    };
    state.reports.push(r);
    record("reported", undefined, r);
    state.requests[args.operationId] = r.id;
    state.reviewRevision++;
    changed();
    return r.id;
  }
  if (action === "change") {
    const r = state.reports.find((r: any) => r.id === args.exceptionId);
    if (r.revision !== args.expectedRevision)
      throw Error("exceptions.errors.conflict");
    if (
      ["amend", "withdraw"].includes(args.action) &&
      r.reporterId !== actor &&
      actor !== "owner"
    )
      throw Error("exceptions.errors.ownership");
    const before = { ...r };
    if (args.action === "amend") {
      r.note = args.note;
      r.reason = args.reason;
      if (args.photoStorageId)
        r.evidence.push({
          storageId: args.photoStorageId,
          uploaderId: actor,
          at: Date.now(),
        });
    } else if (args.action === "complete") {
      r.state = "resolved";
      r.active = false;
      const i = state.items.find((i: any) => i._id === r.itemId);
      complete(i, true, args.expectedCompletionRevision);
    } else {
      r.state = (
        {
          acknowledge: "acknowledged",
          followup: "followup",
          resolve: "resolved",
          withdraw: "withdrawn",
        } as any
      )[args.action];
      r.active = !["resolved", "withdrawn"].includes(r.state);
    }
    r.revision++;
    record(args.action, before, r);
  } else if (action === "handoff") {
    if (!canWrite()) throw Error("exceptions.errors.closed");
    if (args.expectedState !== exceptionData().token)
      throw Error("exceptions.errors.conflict");
    state.job.status = "exception_review";
    state.job.timerStoppedAt = Date.now();
    state.job.visitEndedAt = state.job.timerStoppedAt;
    state.job.endedBy = names[actor];
    state.job.disposition = "pending";
    record("handoff");
  } else if (action === "review") {
    if (actor !== "owner") throw Error("exceptions.errors.reviewer");
    if (args.action === "reopen") {
      state.job.status = "in_progress";
      state.job.timerStoppedAt = undefined;
      state.job.currentPauseStartedAt = state.job.visitEndedAt;
      record("reopened");
    } else {
      state.job.disposition =
        args.action === "acknowledge" ? "acknowledged" : "followup";
      record("review_" + args.action);
    }
  }
  state.reviewRevision++;
  state.requests[args.operationId] = true;
  changed();
  return null;
}

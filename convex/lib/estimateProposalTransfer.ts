import { v, type Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { chargeBasis, type EstimateSelection } from "./estimateAddOns";
import {
  proposalAddOnLineValidator,
  validateProposalAddOnLines,
  type ProposalAddOnLine,
} from "./proposalAddOnLineItems";

export const estimateManagedLine = v.object({
  estimateId: v.id("smartEstimates"),
  selectionId: v.string(),
  proposalLineId: v.string(),
  snapshot: proposalAddOnLineValidator,
  chargeBasis,
  firstService: v.optional(v.boolean()),
});
export type ManagedEstimateLine = Infer<typeof estimateManagedLine>;
export const transferResolution = v.object({
  selectionId: v.string(),
  action: v.union(
    v.literal("restore"),
    v.literal("adopt"),
    v.literal("remove"),
    v.literal("keep_manual"),
  ),
  proposalLineId: v.optional(v.string()),
});
export type TransferResolution = Infer<typeof transferResolution>;
export const transferReceipt = v.object({
  revisionId: v.id("smartEstimateRevisions"),
  reviewedDigest: v.string(),
  resultFingerprint: v.string(),
  resultRevision: v.number(),
});
const change = v.object({
  selectionId: v.string(),
  proposalLineId: v.string(),
  action: v.union(
    v.literal("add"),
    v.literal("update"),
    v.literal("remove"),
    v.literal("unchanged"),
    v.literal("conflict"),
    v.literal("adopt"),
    v.literal("keep_manual"),
  ),
  reason: v.optional(
    v.union(
      v.literal("edited"),
      v.literal("deleted"),
      v.literal("request_match"),
    ),
  ),
  before: v.optional(proposalAddOnLineValidator),
  after: v.optional(proposalAddOnLineValidator),
});
export const transferView = v.object({
  digest: v.string(),
  estimateRevision: v.number(),
  proposalRevision: v.number(),
  beforeBase: v.object({
    oneTimePriceCents: v.optional(v.number()),
    monthlyPriceCents: v.optional(v.number()),
  }),
  afterBase: v.object({
    oneTimePriceCents: v.optional(v.number()),
    monthlyPriceCents: v.optional(v.number()),
  }),
  changes: v.array(change),
  conflicts: v.number(),
  finalLines: v.array(proposalAddOnLineValidator),
});
export type TransferView = Infer<typeof transferView>;
export function stablePricingFingerprint(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );
}

/** Pure reconciliation. The caller validates context, approved revision, target OCC and billing destination. */
export function planEstimateTransfer(args: {
  estimateId: Id<"smartEstimates">;
  revisionId: Id<"smartEstimateRevisions">;
  estimateRevision: number;
  proposalRevision: number;
  selections: EstimateSelection[];
  lines: ProposalAddOnLine[];
  managed: ManagedEstimateLine[];
  resolutions?: TransferResolution[];
  beforeBase: TransferView["beforeBase"];
  afterBase: TransferView["afterBase"];
}) {
  if (args.managed.length > 50 || (args.resolutions?.length ?? 0) > 50)
    throw Error("Too many proposal resolutions");
  const choices = new Map<string, TransferResolution>();
  for (const r of args.resolutions ?? []) {
    if (choices.has(r.selectionId))
      throw Error("Duplicate proposal resolution");
    choices.set(r.selectionId, r);
  }
  const current = validateProposalAddOnLines(args.lines);
  const own = args.managed.filter((m) => m.estimateId === args.estimateId);
  const origins = new Set<string>(),
    targets = new Set<string>();
  for (const m of args.managed) {
    const key = m.estimateId + ":" + m.selectionId;
    if (origins.has(key) || targets.has(m.proposalLineId))
      throw Error("Ambiguous estimate line mapping");
    origins.add(key);
    targets.add(m.proposalLineId);
  }
  const output = [...current],
    mappings = args.managed.filter((m) => m.estimateId !== args.estimateId),
    changes: TransferView["changes"] = [];
  const handled = new Set<string>();
  const replace = (id: string, line?: ProposalAddOnLine) => {
    const i = output.findIndex((l) => l.lineItemId === id);
    if (i >= 0) {
      if (line) output[i] = line;
      else output.splice(i, 1);
    } else if (line) output.push(line);
  };
  for (const selected of args.selections) {
    const id = selected.line.lineItemId;
    handled.add(id);
    const prior = own.find((m) => m.selectionId === id),
      choice = choices.get(id);
    let targetId = prior?.proposalLineId ?? `estimate_${args.estimateId}_${id}`;
    let before = current.find((l) => l.lineItemId === targetId);
    if (!prior) {
      if (before)
        throw Error("Proposal item identity conflicts with this estimate");
      const candidates =
        selected.line.sourceType === "request_snapshot"
          ? current.filter(
              (l) =>
                !targets.has(l.lineItemId) &&
                l.sourceType === "request_snapshot" &&
                l.sourceClientRequestId ===
                  selected.line.sourceClientRequestId &&
                l.sourceCompanyAddOnId === selected.line.sourceCompanyAddOnId,
            )
          : [];
      if (candidates.length) {
        const adopt = candidates.find(
          (l) => l.lineItemId === choice?.proposalLineId,
        );
        if (choice?.action !== "adopt" || !adopt) {
          changes.push({
            selectionId: id,
            proposalLineId: candidates[0].lineItemId,
            action: "conflict",
            reason: "request_match",
            before: candidates[0],
            after: { ...selected.line, lineItemId: candidates[0].lineItemId },
          });
          continue;
        }
        targetId = adopt.lineItemId;
        before = adopt;
      }
    }
    const after = { ...selected.line, lineItemId: targetId };
    const changedTarget =
      prior &&
      (!before ||
        stablePricingFingerprint(before) !==
          stablePricingFingerprint(prior.snapshot));
    if (
      changedTarget &&
      choice?.action !== "restore" &&
      !(
        choice?.action === "adopt" &&
        before &&
        stablePricingFingerprint(before) === stablePricingFingerprint(after)
      )
    ) {
      changes.push({
        selectionId: id,
        proposalLineId: targetId,
        action: "conflict",
        reason: before ? "edited" : "deleted",
        before,
        after,
      });
      continue;
    }
    if (choice?.action === "remove" || choice?.action === "keep_manual")
      throw Error(
        "Remove the estimate selection and approve it before omitting this extra",
      );
    changes.push({
      selectionId: id,
      proposalLineId: targetId,
      action: !before
        ? "add"
        : choice?.action === "adopt"
          ? "adopt"
          : stablePricingFingerprint(before) === stablePricingFingerprint(after)
            ? "unchanged"
            : "update",
      before,
      after,
    });
    replace(targetId, after);
    targets.add(targetId);
    mappings.push({
      estimateId: args.estimateId,
      selectionId: id,
      proposalLineId: targetId,
      snapshot: after,
      chargeBasis: selected.chargeBasis,
      firstService: selected.firstService,
    });
  }
  for (const prior of own.filter((m) => !handled.has(m.selectionId))) {
    handled.add(prior.selectionId);
    const before = current.find((l) => l.lineItemId === prior.proposalLineId),
      choice = choices.get(prior.selectionId);
    if (
      before &&
      stablePricingFingerprint(before) !==
        stablePricingFingerprint(prior.snapshot) &&
      !["remove", "keep_manual"].includes(choice?.action ?? "")
    ) {
      changes.push({
        selectionId: prior.selectionId,
        proposalLineId: prior.proposalLineId,
        action: "conflict",
        reason: "edited",
        before,
      });
      continue;
    }
    if (choice?.action === "restore" || choice?.action === "adopt")
      throw Error("This extra is no longer in the approved estimate");
    const keep = choice?.action === "keep_manual";
    changes.push({
      selectionId: prior.selectionId,
      proposalLineId: prior.proposalLineId,
      action: keep ? "keep_manual" : "remove",
      before,
    });
    if (!keep) replace(prior.proposalLineId);
  }
  for (const id of choices.keys())
    if (!handled.has(id)) throw Error("Unknown proposal resolution");
  // Preserve manual ordering; place this estimate's managed slots in the selected order.
  const managedIds = new Set(
    mappings
      .filter((m) => m.estimateId === args.estimateId)
      .map((m) => m.proposalLineId),
  );
  const ordered = args.selections
    .map(
      (s) =>
        mappings.find(
          (m) =>
            m.estimateId === args.estimateId &&
            m.selectionId === s.line.lineItemId,
        )?.snapshot,
    )
    .filter((l): l is ManagedEstimateLine["snapshot"] => !!l);
  let index = 0;
  const orderedOutput = output.map((l) =>
    managedIds.has(l.lineItemId) ? ordered[index++] : l,
  );
  const conflicts = changes.filter((c) => c.action === "conflict").length;
  const finalLines = conflicts
    ? output
    : validateProposalAddOnLines(orderedOutput);
  const digest = stablePricingFingerprint({
    estimateId: args.estimateId,
    revisionId: args.revisionId,
    estimateRevision: args.estimateRevision,
    proposalRevision: args.proposalRevision,
    beforeBase: args.beforeBase,
    afterBase: args.afterBase,
    selections: args.selections,
    current,
    managed: args.managed,
    resolutions: args.resolutions ?? [],
    changes,
  });
  return {
    view: {
      digest,
      estimateRevision: args.estimateRevision,
      proposalRevision: args.proposalRevision,
      beforeBase: args.beforeBase,
      afterBase: args.afterBase,
      changes,
      conflicts,
      finalLines,
    },
    mappings,
  };
}

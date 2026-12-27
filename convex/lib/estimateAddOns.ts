import { v, type Infer } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { companyAddOnSelectionVersion } from "./companyAddOnSelection";
import {
  normalizeProposalAddOnLine,
  proposalAddOnLineValidator,
  MAX_PROPOSAL_ADD_ON_LINES,
} from "./proposalAddOnLineItems";

export const chargeBasis = v.union(
  v.literal("per_service"),
  v.literal("one_time"),
  v.literal("monthly"),
);
const catalogSnapshot = v.object({
  name: v.string(),
  pricingMethod: proposalAddOnLineValidator.fields.pricingMethod,
  unitPriceCents: v.number(),
  unitLabel: v.optional(v.string()),
});
export const estimateAddOnSelection = v.object({
  line: proposalAddOnLineValidator,
  chargeBasis,
  firstService: v.optional(v.boolean()),
  catalogVersion: v.optional(v.string()),
  catalogSnapshot: v.optional(catalogSnapshot),
});
export type EstimateSelection = Infer<typeof estimateAddOnSelection>;
export function normalizeEstimateSelections(values: EstimateSelection[]) {
  if (values.length > MAX_PROPOSAL_ADD_ON_LINES)
    throw Error("Too many estimate extras");
  const ids = new Set<string>();
  const requested = new Set<string>();
  return values.map((value) => {
    const line = normalizeProposalAddOnLine(value.line);
    if (
      !/^[a-zA-Z0-9_-]{1,64}$/.test(line.lineItemId) ||
      ids.has(line.lineItemId)
    )
      throw Error("Estimate extra identities must be unique");
    ids.add(line.lineItemId);
    if (line.sourceType === "request_snapshot") {
      const key = line.sourceClientRequestId + ":" + line.sourceCompanyAddOnId;
      if (requested.has(key))
        throw Error("Requested extra is already selected");
      requested.add(key);
    }
    if (
      line.billingCadence !==
      (value.chargeBasis === "monthly" ? "monthly" : "one_time")
    )
      throw Error("Extra charge basis does not match its cadence");
    if (value.firstService && value.chargeBasis !== "one_time")
      throw Error("Only one-time extras can apply to the first service");
    if (value.catalogVersion && value.catalogVersion.length > 100)
      throw Error("Invalid catalog version");
    if (
      line.sourceType !== "catalog" &&
      (value.catalogVersion || value.catalogSnapshot)
    )
      throw Error("Only catalog selections carry a catalog snapshot");
    return { ...value, line } as EstimateSelection;
  });
}

/** Preserve pinned source snapshots; only an explicit version change refreshes a catalog selection. */
export async function validateEstimateSelections(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  values: EstimateSelection[],
  previous: EstimateSelection[] = [],
  request?: Doc<"clientRequests"> | null,
) {
  const normalized = normalizeEstimateSelections(values);
  const result: EstimateSelection[] = [];
  for (const value of normalized) {
    const prior = previous.find(
      (p) => p.line.lineItemId === value.line.lineItemId,
    );
    const line = value.line;
    if (
      prior &&
      (line.sourceType !== prior.line.sourceType ||
        line.sourceCompanyAddOnId !== prior.line.sourceCompanyAddOnId ||
        line.sourceClientRequestId !== prior.line.sourceClientRequestId)
    )
      throw Error("An extra's source identity cannot change");
    if (line.sourceType === "catalog") {
      if (prior && value.catalogVersion === prior.catalogVersion) {
        result.push({
          ...value,
          catalogVersion: prior.catalogVersion,
          catalogSnapshot: prior.catalogSnapshot,
        });
        continue;
      }
      const item = await ctx.db.get(line.sourceCompanyAddOnId!);
      if (
        !item ||
        item.companyId !== companyId ||
        !item.isActive ||
        item.archivedAt !== undefined
      )
        throw Error("Catalog extra is unavailable");
      if (value.catalogVersion !== companyAddOnSelectionVersion(item))
        throw Error("Catalog pricing changed. Review this extra before saving");
      result.push({
        ...value,
        catalogSnapshot: {
          name: item.name,
          pricingMethod: item.pricingMethod,
          unitPriceCents: item.priceCents,
          unitLabel: item.unitLabel,
        },
      });
    } else if (line.sourceType === "request_snapshot" && !prior) {
      const source = request?.requestedAddOnSnapshots?.find(
        (x) => x.sourceCompanyAddOnId === line.sourceCompanyAddOnId,
      );
      if (
        !request ||
        line.sourceClientRequestId !== request._id ||
        request.companyId !== companyId ||
        !source ||
        source.name !== line.name ||
        source.pricingMethod !== line.pricingMethod ||
        source.priceCents !== line.unitPriceCents ||
        source.unitLabel !== line.unitLabel ||
        (source.pricingMethod === "per_unit"
          ? (source.quantity ?? 1)
          : undefined) !== line.quantity
      )
        throw Error("Requested extra does not match this request");
      result.push(value);
    } else result.push(value);
  }
  return result;
}

export const quoteBucket = v.object({
  knownCents: v.number(),
  lowerBoundCents: v.number(),
  pendingCount: v.number(),
});
export const quoteBreakdown = v.object({
  baseComplete: v.boolean(),
  baseCents: v.optional(v.number()),
  extras: v.object({
    per_service: quoteBucket,
    one_time: quoteBucket,
    monthly: quoteBucket,
  }),
  totals: v.object({
    per_service: quoteBucket,
    one_time: quoteBucket,
    monthly: quoteBucket,
  }),
  unresolvedCount: v.number(),
  firstService: v.optional(
    v.object({
      first: quoteBucket,
      subsequent: quoteBucket,
      separateOneTime: quoteBucket,
    }),
  ),
});
export type QuoteBreakdown = Infer<typeof quoteBreakdown>;

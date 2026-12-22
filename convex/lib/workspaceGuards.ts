import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
export async function walkthroughEstimate(
  ctx: QueryCtx | MutationCtx,
  row: Doc<"walkthroughs">,
) {
  const rows = await ctx.db
    .query("smartEstimates")
    .withIndex("by_companyId_walkthroughId", (q) =>
      q.eq("companyId", row.companyId).eq("walkthroughId", row._id),
    )
    .take(2);
  if (rows.length > 1) throw Error("Ambiguous walkthrough estimate");
  return rows[0] ?? null;
}
export function checkWalkthroughRevision(
  row: Doc<"walkthroughs">,
  expected?: number,
) {
  if (
    (row.editRevision !== undefined || expected !== undefined) &&
    expected !== (row.editRevision ?? 0)
  )
    throw Error("Walkthrough draft changed");
}
export async function guardWalkthroughContext(
  ctx: MutationCtx,
  row: Doc<"walkthroughs">,
  next: {
    clientRequestId?: Id<"clientRequests">;
    propertyId?: Id<"properties">;
  },
) {
  const estimate = await walkthroughEstimate(ctx, row);
  if (
    estimate &&
    (row.clientRequestId !== next.clientRequestId ||
      row.propertyId !== next.propertyId)
  )
    throw Error("Associate linked sales work together");
}

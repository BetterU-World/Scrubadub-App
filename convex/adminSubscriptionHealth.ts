import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { v, type Infer } from "convex/values";
import { auth, counts, mode } from "./lib/subscriptionHealthModel";
type Report = {
  counts: Record<string, number>;
  asOf: number;
  finishedAt: number;
  pages: number;
  mode: Infer<typeof mode>;
};
/** Explicit read-only enumeration. No partial totals, provider calls, auth touches or persisted aggregates. */
export const report = action({
  args: auth,
  returns: v.object({
    counts,
    asOf: v.number(),
    finishedAt: v.number(),
    pages: v.number(),
    mode,
  }),
  handler: async (ctx, args): Promise<Report> => {
    const initialMode = await ctx.runQuery(
      internal.adminSubscriptionHealthData.authorize,
      args,
    );
    const asOf = Date.now(),
      totals: Record<string, number> = {};
    let pages = 0;
    for (const table of [
      "companies",
      "subscriptionLifecycleEvents",
      "subscriptionNotices",
      "subscriptionCheckoutAttempts",
    ] as const) {
      let cursor: string | null = null;
      while (true) {
        if (Date.now() - asOf > 8 * 60000)
          throw new Error(
            "Report exceeded its bounded read interval. No partial totals returned; use company diagnostics.",
          );
        const page: {
          counts: Record<string, number>;
          isDone: boolean;
          continueCursor: string;
        } =
          table === "companies"
            ? await ctx.runQuery(
                internal.adminSubscriptionHealthData.scanCompanies,
                { ...args, cursor, refreshKey: asOf },
              )
            : await ctx.runQuery(
                internal.adminSubscriptionHealthData.scanRecords,
                { ...args, cursor, refreshKey: asOf, table },
              );
        for (const [key, count] of Object.entries(page.counts))
          totals[key] = (totals[key] ?? 0) + count;
        pages++;
        if (page.isDone) break;
        cursor = page.continueCursor;
      }
    }
    const finalMode = await ctx.runQuery(
      internal.adminSubscriptionHealthData.authorize,
      args,
    );
    if (JSON.stringify(initialMode) !== JSON.stringify(finalMode))
      throw new Error(
        "Release controls changed during the read interval. Rerun the report.",
      );
    return {
      counts: totals,
      asOf,
      finishedAt: Date.now(),
      pages,
      mode: finalMode,
    };
  },
});

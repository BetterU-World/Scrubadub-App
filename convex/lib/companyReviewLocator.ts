import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
/** Shared immutable locator provisioning. Neither display nor collection is activated here. */
export async function ensureCompanyReviewLocator(
  ctx: MutationCtx,
  companyId: Id<"companies">,
) {
  const old = await ctx.db
    .query("companyReviewLinks")
    .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
    .unique();
  if (old) return old;
  for (let i = 0; i < 10; i++) {
    const publicId = Array.from(
      crypto.getRandomValues(new Uint8Array(20)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (
      await ctx.db
        .query("companyReviewLinks")
        .withIndex("by_publicId", (q) => q.eq("publicId", publicId))
        .unique()
    )
      continue;
    const id = await ctx.db.insert("companyReviewLinks", {
      companyId,
      publicId,
      enabled: false,
      createdAt: Date.now(),
    });
    return (await ctx.db.get(id))!;
  }
  throw Error("Unable to provision review link");
}

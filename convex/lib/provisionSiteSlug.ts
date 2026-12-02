import type { MutationCtx } from "../_generated/server";
import { slugify, SLUG_RE, RESERVED_SLUGS, randomSuffix } from "./slugs";
export async function generateUniqueSlug(
  ctx: Pick<MutationCtx, "db">,
  name: string
): Promise<string> {
  const base = slugify(name);

  // Ensure base meets minimum length (3 chars)
  const safeBase = base.length >= 3 ? base : `co-${base || randomSuffix(4)}`;

  const candidates: string[] = [safeBase];
  for (let i = 0; i < 9; i++) {
    const suffix = randomSuffix(4);
    const candidate = `${safeBase}-${suffix}`.slice(0, 50);
    candidates.push(candidate);
  }
  // Last resort: fully random
  candidates.push(randomSuffix(8));

  for (const slug of candidates) {
    if (!SLUG_RE.test(slug)) continue;
    if (RESERVED_SLUGS.has(slug)) continue;

    const taken = await ctx.db
      .query("companySites")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();

    if (!taken) return slug;
  }

  // Should never reach here, but safety fallback
  return `site-${randomSuffix(8)}`;
}

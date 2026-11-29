import { ConvexError, v } from "convex/values";
import { normalizeSiteAccent, type MiniSiteAppearance } from "../../packages/frontend/api/_miniSiteAppearance";

export const miniSiteAppearanceValidator = v.object({
  theme: v.union(v.literal("light"), v.literal("dark")),
  accent: v.optional(v.string()),
});

export function validateMiniSiteAppearance(appearance: MiniSiteAppearance): MiniSiteAppearance {
  if (appearance.accent === undefined) return { theme: appearance.theme };
  const accent = normalizeSiteAccent(appearance.accent);
  if (!accent) throw new ConvexError({ code: "INVALID_MINI_SITE_APPEARANCE" });
  return { theme: appearance.theme, accent };
}

import type { CSSProperties } from "react";
import { siteAppearanceTokens, type MiniSiteAppearance } from "../../api/_miniSiteAppearance";

export function siteAppearanceScope(appearance?: MiniSiteAppearance) {
  return {
    "data-site-appearance": appearance?.theme,
    style: appearance ? siteAppearanceTokens(appearance) as CSSProperties : undefined,
  };
}

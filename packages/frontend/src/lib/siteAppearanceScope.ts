import type { CSSProperties } from "react";
import { siteAppearanceTokens, type MiniSiteAppearance } from "../../api/_miniSiteAppearance";

import type { MiniSiteLayout } from "../../../../convex/lib/miniSiteTemplates";

export function siteAppearanceScope(appearance?: MiniSiteAppearance, layout?: MiniSiteLayout) {
  return {
    "data-site-appearance": appearance?.theme,
    style: appearance ? siteAppearanceTokens(appearance, layout) as CSSProperties : undefined,
  };
}

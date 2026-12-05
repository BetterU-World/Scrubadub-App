import type { LegalRelease } from "./registry";
/** No new production version/date/publication is approved. Add final immutable payloads and reviewed release metadata only after explicit authorization. */
export const approvedLegalRelease: LegalRelease | null = null;
/** Verified previously published final releases remain readable after a later alias/version change. Never put review candidates here. */
export const previouslyPublishedLegalReleases: readonly LegalRelease[] = [];

import type { LegalRelease } from "./registry";
/** No new production version/date/publication is approved. Add final immutable payloads and reviewed release metadata only after explicit authorization. */
// Qualified attorney review has not occurred. The founder intends to obtain appropriate review
// and a suitable public mailing address. No contact-applicability or risk-acceptance release
// disposition is recorded here; implementation approval does not authorize publication.
export const approvedLegalRelease: LegalRelease | null = null;
/** Verified previously published final releases remain readable after a later alias/version change. Never put review candidates here. */
export const previouslyPublishedLegalReleases: readonly LegalRelease[] = [];

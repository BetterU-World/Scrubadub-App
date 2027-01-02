# Local service request checks

These entry points render production components against in-memory data. They have no
backend connection, customer sessions, external delivery, or shared application data.
They are not imported by production entry points.

Run `node scripts/verifyServiceRequestV2.mjs` from the repository root with
`SCRUB_QA_CHROME` pointing to an installed Chromium executable and
`SCRUB_QA_ARTIFACT_DIR` pointing to an output directory. The script checks English
and Spanish at mobile and desktop widths, legacy/configured/empty service choices,
stable preselection, retry payload preservation, confirmation, and owner service
editing. Screenshots use ordinary product copy without internal labels.

# My Site V5 polish review

Base: current main `578d875` (PR #342; PR #341 already merged). Scope: PDF editor lifecycle, Serenity E, Vibrant G. No deployment or production data changes. Existing untracked work was preserved.

## PDF findings and fix

**Reproduced defect:** selecting a PDF always created a site entry without `approval`, even when the owner picker returned a passed inspection and an existing explicit public approval for the current version. Saving accepted this private entry, while public projection correctly excluded it. The new component regression fails on the original implementation and passes after the fix.

Selection now copies only the current server-returned approval when the PDF is eligible, passed, and versioned. It creates no approval and changes no backend authorization. New/private/replaced PDFs still require the owner's acknowledgment and the approval mutation. Existing saved entries with missing approval can be repaired through acknowledgment/approval, followed by Save changes.

**Preview defect:** the owner preview rendered before the separately subscribed document metadata arrived, initially projecting an empty resource array. Preview now waits for selected resource metadata. Download buttons remain disabled. A component integration test checks this loading transition and draft visibility.

**Workflow clarity:** the founder recalls clicking available options and saving but cannot confirm explicit version approval. The exact production PDF state was not inspected, so the selection defect is not claimed as the proven cause of that particular incident. The editor now shows four publication steps, actionable private/check-passed states, and a persistent save-area warning when enabled PDFs remain private, in English and Spanish. Save success no longer stands alone when PDF publication is incomplete.

### Lifecycle trace

| Stage | Code and verification |
| --- | --- |
| Upload/storage | `useCanonicalResourceUpload` → nonce-bound resource upload intent/candidate → `resourceUploads.finalize` → bounded validation → `companyResources.finalizeUpload`. Canonical private storage is unchanged; upload tests cover validation, replacement and tenant isolation. |
| Selection | `MicrositeResourceFields.add` retains only a current pre-existing approval. Private uploads receive none. |
| Inspection | `requestInspection` designates the exact storage version and schedules the worker; `claimTransfer`/`finish` enforce lease/version. No bypass added. |
| Approval | Acknowledgment and `approve(expectedVersion)` remain required for new approvals. Component test walks check → passed → acknowledgment → approval → replacement requiring reapproval. |
| Persistence | `companySites.upsertSite` validates entries with `validateResourceEntries`; `getMySite` retrieves saved entries. |
| Visibility | Entry and resources section must be enabled. Public projection additionally requires current approval and valid inspection/storage. |
| Preview | Waits for metadata; shared `MiniSiteContent` renders draft metadata with inert PDF buttons. Preview is an editing aid, not proof of publication. |
| Public rendering | `getBySlug` → `projectedResources` → shared `ResourceCards`. React and initial public HTML resource rendering tested across A–H. |
| Download | `/microsite-resource/:slug/:entry/:approval` reauthorizes publication, visibility, tenant, version and approval before streaming an attachment. No raw storage URL exposed. |
| Revocation | Controlled HTTP fixture verifies download, cross-tenant revocation denial, then owner revocation → no public resource/section → old URL 404, while private storage survives. Existing tests cover unpublication, hidden entries/sections, replacement, archive, suspension and limits. |

## Visual changes

Signature and old Serenity shared warm neutrals, serif display type, a left-aligned split hero and premium editorial hierarchy. Signature is preserved: all 24 before/after Signature captures have matching hashes.

Serenity now uses welcoming sans-serif display type, a centered intro above organic panoramic imagery, generous vertical spacing, soft section contours, open service rows beside the heading on desktop, and rounded personal portraits. Quiet light/dark neutrals separate it from Signature; owner accent settings still drive accessible links/actions.

Vibrant now uses a bold brand-action hero with inverse text, oversized heavy type, a subtle geometric ring, circular photo composition, contrasting service surface, two-column outlined cards with offset solid shadows, asymmetric corners and larger CTA hierarchy. Colors derive from the existing owner-accent contrast system. No animation added.

All template IDs/selections, shared editing/rendering, content settings, intake/application links and Connect Your Site remain intact. The other six templates are not redesigned.

## Screenshots and browser checks

Each stage has **72 full-page screenshots**: C/E/G × desktop 1440/mobile 390 × light/dark × sparse/populated × teal `#0D7568`, purple `#9333EA`, gold `#CA8A04`.

- [Desktop light comparison](comparison-1440-light.png)
- [Desktop dark comparison](comparison-1440-dark.png)
- [Mobile light comparison](comparison-390-light.png)
- [Mobile dark comparison](comparison-390-dark.png)

Columns: Signature / Serenity / Vibrant. Rows: before / after. Comparisons crop the upper page; individual files contain full pages. Filename: `{C|E|G}-{390|1440}-{light|dark}-{hex}[-sparse].webp` under [before](before/) and [after](after/).

Reproduce from repo root: set `SCRUB_QA_CHROME` to Chromium and `SCRUB_QA_ARTIFACT_DIR` to an absolute output directory; run `node scripts/verifyMySitePolish.mjs`. Run `node scripts/mySitePolishContactSheets.mjs` to rebuild comparisons. Fictional local fixtures use production `MiniSiteContent`, block external requests and have no backend/session/production-data connection.

The browser matrix includes 320/768 px: **144 combinations per stage**, image loading, one H1, overflow, gallery Escape dismissal and final CTA contrast ≥4.5. Final checks assert Vibrant card shadows survive shared styling and Serenity retains its stacked desktop hero. Signature's pre-existing decorative image overhang at 768 px and sparse artwork overhang at desktop are recorded, not changed; document overflow is disallowed.

## Validation and limitations

`before/results.json` and `after/results.json` contain browser results: 144 combinations each, zero runtime errors. All 24 Signature screenshot pairs are byte-identical.

Final focused suite: **159 passed, 1 skipped** across 15 files (`--maxWorkers=2 --testTimeout=15000`). It covers editor/rendering, backend authorization/publication, upload/isolation, worker transport, localization, appearance and Connect Your Site. Two existing password-heavy tests exceeded their default five-second allowance during a concurrent build; the full suite passed with reduced concurrency. Frontend/backend typechecks, production frontend build and `git diff --check` passed. Build retains its existing large-bundle advisory and generated 24 public HTML documents.

### Files changed

- PDF editor: `packages/frontend/src/pages/owner/MicrositeResourceFields.tsx`, `SiteSetupPage.tsx`.
- Regression tests: `MicrositeResourceFields.test.ts`, `SiteSetupServiceDetails.test.ts`, `packages/frontend/src/pages/public/MiniSiteContent.test.ts`, `convex/lib/__tests__/miniSiteSections.test.ts`.
- Visuals: `packages/frontend/src/index.css`, `packages/frontend/api/_miniSiteAppearance.ts`.
- English/Spanish publication guidance: `packages/frontend/src/i18n/{en,es}/common.json`.
- Reproduction: `scripts/fixtures/my-site-v5/entry.tsx`, `scripts/verifyMySitePolish.mjs`, `scripts/mySitePolishContactSheets.mjs`.
- Evidence: this review, four comparison sheets, 144 full-page screenshots and two JSON browser reports under `docs/my-site-polish/`.

The native QPDF integration test is skipped without `SCRUB_TEST_QPDF` (12.4.2) and `SCRUB_TEST_PYTHON`. Worker transport tests run; controlled lifecycle fixtures seed a passed inspection rather than invoking a real worker. Live production inspection configuration and the original PDF still need a founder-approved smoke test. No Convex functions/schema changed; no backend push was performed. No real customer document was approved or exposed.

## Deployment and rollback

After founder approval, deploy the frontend normally. No migration, backfill, environment update, worker rollout or backend ordering dependency. Keep existing PDF worker configuration/privacy guards. Roll back this frontend commit to restore prior visuals/editor behavior; saved approvals remain subject to unchanged backend authorization. Revoke designation or disable an entry/section to stop access independently of rollback.

## Founder smoke test

- Upload a small static PDF. Confirm success also explains it remains private.
- Follow Check document → passed → acknowledgment → Approve this version. Enable entry/section, publish site and save.
- Preview shows metadata with disabled download. The public page shows the PDF; signed-out download succeeds.
- Remove/save/reselect the already-approved PDF, then save. Verify its existing approval is retained and it appears publicly.
- Hide entry/section or unpublish: the old download URL returns 404. Re-enable/save and verify the expected state.
- Replace/revoke through document controls: old URL fails; replacement needs new approval. Private download remains staff-authorized.
- Compare E/G on phone/desktop, light/dark and the company accent; check long names, empty sections, gallery Escape, service details, quote/application links and English/Spanish.
- Confirm Signature/other templates retain their designs and Connect Your Site links still work.

Do not merge or deploy until founder approval.

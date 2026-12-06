# Phase 4.1 — testimonials in My Site Builder

Development-only refinement based on merged Phase 4 (`d6983347`). No production deployment, customer-record access, emails, invitation activation or unrelated builder redesign.

## What existed and what changed

The builder already had a `reviews` section in its shared section registry: visibility, custom heading, accessible up/down placement alongside Gallery and other sections, live preview and the normal save/publish lifecycle. All eight templates use the same section renderer. External review platform links were already configured in this section. Testimonials themselves came from the newest globally approved/consented feedback; there was no surface-specific subset or testimonial-order control. The old section panel primarily directed owners to Reviews & Feedback.

The existing section panel now contains a website-only Cards/List control and an eligible testimonial picker, with ordered selection, remove, explicit empty and automatic modes. It follows the site's own theme and existing section/order controls; no second styling system, new navigation or billing tier. The contextual Reviews & Feedback link remains for collection and publication approval, not required for website presentation. Existing external review platform controls remain.

Reviews & Feedback continues to own private feedback, collection, publication approval, invitations and external SCRUB Connect. Its approval labels now describe global public eligibility instead of implying a specific website selection. Connect's separate picker is saved with its existing external display settings; its appearance stays external-only. Existing Connect preview changes to selection take effect after saving, as explained in the panel. Website preview includes unsaved website selection/layout edits immediately.

## Small additive selection model

- `companySites.testimonialSelection?: Id<clientFeedback>[]` stores website order.
- `companyReviewLinks.displaySelection?: Id<clientFeedback>[]` stores external Connect order.
- `companySites.presentation.testimonialLayout?: "cards" | "list"` follows the current presentation model and existing website palette/theme. Missing means the existing cards layout.

Canonical feedback is never duplicated. `featuredOnSite` keeps its existing meaning as global publication eligibility, together with reviewed status, complete valid Phase 1 consent and canonical company ownership. No field is inferred or backfilled.

Selection semantics:

| Value | Behavior |
| --- | --- |
| Missing stored array | Existing automatic newest-first projection; no owner must reselect |
| Empty array | Deliberately display no SCRUB testimonials |
| Ordered IDs | Revalidate each row and display eligible rows in that exact order |
| Write argument omitted | Preserve saved selection, including older clients saving unrelated settings |
| Write argument `null` | Reset to automatic by removing the optional stored field |

At most 24 distinct IDs may be stored per surface. Website automatic behavior remains the existing default six; custom selection may show up to 24, subject to any explicit public query limit. Connect retains its existing 1–12 display limit and copied URL limits, applied to the selected eligible order. Enabling/disabling either collection or external display does not change website selection. Stable public IDs, routes and iframe markup are unchanged.

Every read uses `listPresentationTestimonials`: automatic mode delegates to the existing canonical projection; explicit mode reads at most 24 feedback records and applies the same consent, reviewed/featured and ownership predicates before projection. Public preview uses the same helper, including unsaved selections. Global unpublication or consent revocation immediately excludes the entry on the next reactive result for **every** surface, regardless of stored IDs. Phase 4 freshness/reconnection behavior remains unchanged; do not promise instantaneous updates in suspended/offline clients.

Writes are owner/session/tenant-scoped. New selections must currently be globally eligible and owned by the company. Already saved withdrawn/missing IDs may retain their position when other presentation edits are saved; they grant no visibility and never change feedback or consent. The picker labels them generically as unavailable and allows removal. Restoring publication makes a retained entry eligible again. Foreign rows are rejected even when supplied as prior selections. Query arguments cannot disclose another tenant's content.

## Bounds and remaining limitations

The picker offers the newest 24 eligible testimonials plus any older saved selections, with at most 24 selected. It is deliberately not an unbounded feedback browser or a new reputation inbox. Older unselected entries beyond this picker window need a future focused pagination refinement; no migration or broad review-management system was introduced.

Automatic and picker reads retain Phase 4's fail-closed direct/legacy scan budgets. A budget failure shows an unavailable candidate list, preserves saved selections and does not return a partial automatic projection. Explicit saved selections remain bounded by 24 reads plus ownership resolution. Automatic-to-custom switching is disabled while candidates are loading/unavailable. Missing/unconfigured and intentional empty remain distinct through save/reload.

The microsite keeps its existing no-JavaScript HTML fallback behavior; client testimonials remain part of the existing reactive React rendering. No new SSR review fetching or SEO aggregate claims. External iframe fixed-height scrolling and builder compatibility limitations are unchanged.

## Validation and evidence

- Synthetic Convex tests: automatic preservation, independent ordered subsets, omitted/null/empty writes, persisted reload, unsaved/saved preview equivalence, global unpublication/consent withdrawal, rejected private/foreign/duplicate/excessive IDs, manager denial, selected-only privacy and section visibility/order.
- React tests: EN/ES picker mode, reorder/remove/clear/reset, escaped text, withdrawn/unavailable handling; actual builder save/reload of heading/layout/selection; existing section controls and eight-template preview/public rendering, including order, visibility and theme preservation.
- Existing Phase 1/2/4 feedback, service review, Connect, inbox and framing regressions are retained. Vercel headers are unchanged; this branch is explicitly blocked from auto-deployment.
- `node scripts/verify-testimonials-builder.mjs` runs the actual builder locally with synthetic Convex/auth providers and fixture-only local save persistence. Chrome evidence covers EN/ES at 320px and 1280px: section movement, ordered choice, list preview, no horizontal overflow, save/reload and contextual management link. It blocks external network. Screenshots/results are local untracked artifacts under `artifacts/testimonials-builder-phase41/`. `SCRUB_CHROME_PATH` may override the standard Windows Chrome path.
- Both typechecks, frontend production build, focused regressions, `git diff --check` and full GitHub CI are release prerequisites. The existing large frontend chunk warning remains.

Browser evidence is isolated/mocked, not connected Convex or production acceptance. Backend predicates are independently exercised with convex-test. No real testimonials, customer records, provider calls or emails were used.

## Backend-first release and rollback

This task creates one draft PR only. No merge or deployment is authorized. Keep `codex/testimonials-builder-ux` auto-deployment disabled.

For a separately authorized release: verify exact reviewed source/current main/CI/target; run exact-source production dry run; deploy optional arrays/layout and compatible functions first; confirm schema and existing locator/publication indexes ready (no new indexes); then merge and verify matching frontend. Preserve Phase 4 exact-route framing and Phase 3B disabled sending without changing its configuration. Use authorized fixtures for connected owner save/preview/public/Connect/unpublication and EN/ES acceptance; verify old URLs/embeds continue working.

Prefer a forward correction. Retain additive schema fields on rollback: an older backend may ignore custom selections and show automatic eligible testimonials, so it is not a safe rollback for an intentional empty/custom subset. Keep a selection-aware backend and schema even if reverting the frontend. Do not restore old schemas rejecting the new fields, duplicate/delete feedback, rotate permanent IDs, backfill consent or weaken global publication predicates. No rollback or production data migration was performed.

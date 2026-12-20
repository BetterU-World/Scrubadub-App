# Sales Experience V2 Phase 01A — Immediate Quick Estimate

Implemented from remote main `b230dcecf8e53233ba4b9b6e408e7bd907465053`, independently verified unchanged on December 20, 2026. Work is isolated on `codex/sales-experience-v2-phase01a`; the founder's original checkout, generated-file modification, and unrelated artifacts were preserved.

## Result and user workflow

An owner or delegated sales manager can price a cleaning before creating any business record.

1. Dashboard → **Sales → Quick Estimate**, or Requests → **Quick Estimate**. The existing **Schedule a cleaning** primary dashboard action and its restriction rules remain intact. No new bottom-navigation destination or unfinished Walkthrough route is exposed.
2. `/estimates/quick` starts with a blank Flat price. Enter an amount immediately, or choose square footage, labor time, or bedroom/bathroom pricing and enter the applicable facts/rates. Saved company profiles are optional.
3. See the live base price. Optional minimum and final-price adjustment retain the existing validation. The page clearly states that proposal add-ons are not included.
4. **Save estimate** reveals inline customer intake. Select an active existing customer with email, or enter a real prospect name/email. Choose the service location classification; address is optional. No canonical property is required.
5. **Cancel** returns to the same unsaved calculation, preserving intake and pricing values. Save failures retain the values and show localized feedback.
6. **Save privately** creates one real manual request and one unapproved Smart Estimate, then opens `/requests/:id?estimate=1` with the existing estimate builder. The request header now has **Open estimate**, which reopens the current request's worksheet without requiring users to find the Walkthrough section. Saved work remains accessible through Requests.

The header action is not offered for archived requests. Existing walkthrough-source selection, approved revisions, proposal add-ons, stale checks, and application remain in the existing builder. The header does not arbitrarily select or reparent an assessment.

| Before | After |
|---|---|
| Create lead and enter name/email before discovering calculation | Calculate immediately; contact intake starts only at explicit Save |
| Find estimate under Walkthrough, with restrictive direct-button visibility | Dedicated route plus dashboard/Requests entry and request-header open/resume |
| Optional profile and calculation controls mixed with approval/application | Transient page shows inputs and price; guarded approval/application remain in the saved worksheet |
| Customer/property setup may appear prerequisite | No client relationship, property, walkthrough, profile or proposal needed for calculation; only real request identity required to persist in 01A |

This release intentionally does **not** provide durable customer-free drafts. Leaving the transient page discards unsaved work, as stated beside Save. Customer-free durability remains the approved Phase 01B milestone.

## Canonical reuse and persistence

- `SmartEstimateFields` supplies all four method-specific input sets and existing numeric scaling/input modes.
- `EstimateControls` shares preview validation/calculation, optional profile selection, profile fact-preservation semantics, price adjustment and error mapping with `SmartEstimateBuilder`.
- Preview calls the existing `validateEstimateDraft` and `calculateEstimate`. The pricing engine file, integer arithmetic, rounding, half-baths, blank/zero handling, labor-minutes semantics, minimum/override rules and billing semantics are unchanged.
- `saveQuick` calls the existing internal `openDraft` to persist the request-bound estimate. This keeps profile revision/context validation and the canonical draft creation path.
- Existing request-bound Save/Approve/Apply and proposal-owned add-ons are retained. Quick Estimate creates no approval revision and performs no application or delivery.

### Atomicity and idempotency

The frontend holds one random operation key for the transient estimate and reuses it on retry. A synchronous in-flight guard also prevents duplicate submits in the same rendered form.

The server derives a receipt key from **company + authenticated staff actor + client operation key**. It uses the existing optional `clientRequests.idempotencyKey` and existing `by_originClientUserId_idempotencyKey` index, with undefined origin client user for staff-created requests. Authenticated-client request receipts occupy a different indexed origin-user range. No table, field, index or migration was added.

The request insert, receipt and nested canonical estimate mutation participate in one transaction. A downstream validation failure rolls everything back. Concurrent inserts for the same receipt conflict through the indexed read and OCC retry; the retry returns the committed request/estimate IDs. The first committed operation wins. Retrying with changed inputs does not silently overwrite that committed estimate or later edits; the saved context is returned for review.

The operation creates only a manual request and draft estimate. It does not call relationship ensure, property creation, walkthrough/proposal creation, notifications, invitations, email, jobs, invoices, or pricing profile creation. Tests verify unchanged related-record counts and no external fetches.

## Authorization and relationships

- `quickAccess` checks the established session-token authentication, owner/delegated sales capability, Smart Estimate authoring gate and operational restriction state. Entries hide when unavailable; the route also refuses to render the form.
- `saveQuick` independently repeats server access checks and the existing new-work/configuration operation checks. Frontend visibility is not its authorization mechanism.
- Company and actor are derived from the validated session; no client-supplied company is accepted. Invalid sessions, actor/session mismatch and no-sales managers are rejected.
- Prospect intake creates no canonical client relationship. Existing-customer reuse follows the current sales-authorized `listForSelect`/manual-request permission boundary and validates active same-company identity again at Save. No customer record is edited.
- The optional backend saved-location argument requires **separate client-management permission**, an active same-company property, exact selected-customer relationship and matching location type. Sales-only managers cannot use that argument to gain location-management privileges. The initial UI uses an optional observed address rather than requiring a location picker.
- Profile IDs are validated by canonical `openDraft`; cross-company/unavailable profiles fail atomically. Existing request reuse occurs through the request-header/current builder, not by allowing Quick Save to overwrite arbitrary requests.

## Release availability findings

**Production configuration verified read-only:** `npx convex env get SCRUB_SMART_ESTIMATES_RELEASE_ENABLED --prod` returned `true` on December 20, 2026. No environment variable was written.

**Code verified:** `smartEstimatesAuthoringEnabled` uses that global flag for both `estimates` and `brandedProposal`, followed by `companySubscriptionAllowsWrites`. If the global flag is disabled, each surface falls back to its existing preview-company variable. These are rollout controls, not subscription-tier entitlements. Neither the authoring gate nor sales/configuration capability logic branches on Solo, Team or Pro. New tests verify equivalent active-subscription access and saving for `scrub_solo`, `scrub_team`, and `scrub_pro`.

Quick Estimate does not bypass these gates. Preview fallback still respects the new flow's operation restrictions. No unexpected permanent tier restriction was found, and no founder flag-change decision is needed.

**Unverified:** a particular production subscriber's live session/permissions, active deployed commit, and authenticated end-to-end behavior of this unmerged code. The flag value is a point-in-time configuration observation, not a claim that this branch is deployed.

`packages/frontend/vercel.json` includes a branch-specific `deploymentEnabled: false` entry following the repository's existing convention, to prevent this draft branch from automatically creating a preview deployment. No production deployment configuration or live release setting was changed.

## Validation

- Final combined run: **19 suites, 158 tests passed**. New backend tests cover all three tiers, no writes from availability/profile reads, atomic save/rollback, repeated and concurrent Save, first-result retry behavior, resume/edit without overwrite, active customer reuse, sales-only managers, location permissions, foreign/incompatible records, invalid identity/session/calculation, zero pricing, release off and restricted workspaces.
- New rendered jsdom interaction tests cover all four live methods, canonical parity, Flat without profiles, zero versus blank, scaled area/half-baths, labor guidance, minimum/override reason handling, deferred/canceled intake, retained data/key after failure, successful handoff callback, localized copy/focus and route denial. Entry tests cover localized bounded menu and unavailable states.
- Existing regressions include Smart Estimates, walkthrough reliability/continuity, issued proposal snapshots, accepted add-on propagation, proposal editor/delivery, request scheduling, dashboard scheduling visibility, Quick Jobs, subscription operations and navigation.
- Frontend and Convex TypeScript checks: passed. Local production frontend build: passed, including public prerender. The build reports a large application-chunk warning; no build failure was found.
- `git diff --check`: passed. No changes to schema or generated files. Existing generated module declarations already infer added exports from the edited modules; no generated file was manually edited.
- No full repository test-suite pass is claimed. Existing source-based regression assertions are distinguished from the new rendered jsdom tests and actual browser fixture checks.

The initial combined run had one test-only mismatch: an English decimal expectation for Spanish currency. The test was corrected to assert locale formatting; the final run is green. No pre-existing test failure was encountered in the selected suites.

## Browser evidence and limits

The loopback-only fixture renders the actual new page, dashboard presentation, Requests page and saved builder with **mocked staff session, queries and save data**. It connects to no Convex deployment. Its top banner identifies the fixture. This provides real rendered component/layout evidence, not authenticated client→server certification. Actual transaction behavior is separately tested with `convex-test`.

Checked 375×812 English, 390×844 Spanish, 1440×900 desktop and 390×500 reduced height. Observed Flat $200.00 and square-footage Spanish 100,03 US$ for 1000.25 × USD 0.10; cancellation preserved price; simulated Save reopened the original builder with the same price. Introduced visible form controls measured 44 CSS px high. No document horizontal overflow was observed at the measured widths, and the checked fixture interactions logged no console errors/warnings. Existing Requests filter scrolling remains intentionally contained.

Visual checking found cramped desktop Requests actions; their container now resists shrinking and switches to a separate row below the desktop breakpoint. The revised screenshots are included.

Physical mobile keyboard behavior, 200% browser zoom, the full production app shell/bottom navigation, request-header behavior in a live authenticated session, and real browser persistence remain **unverified**. The reduced-height check is not a claim to have tested a physical software keyboard. No environment was seeded, reset or mutated to obtain screenshots, and no backend code was pushed to a development or production deployment.

Reproduce the component fixture with `node scripts/quick-estimate-visual.mjs`, then open `http://127.0.0.1:5187/` or `/estimates/quick?lang=es`. Its aliases and CSP isolate it from live services. The fixture is outside production entry points and is not shipped as an application route.

| Evidence | Capture |
|---|---|
| Initial English mobile | [375×812](evidence/sales-phase01a/quick-initial-375-en.jpg) |
| Manual Flat without profiles | [375×812](evidence/sales-phase01a/quick-flat-375-en.jpg), [desktop](evidence/sales-phase01a/quick-flat-1440-en.jpg) |
| Spanish calculated pricing | [390×844](evidence/sales-phase01a/quick-area-390-es.jpg) |
| Spanish save intake | [390×844](evidence/sales-phase01a/quick-intake-390-es.jpg) |
| Reduced-height intake/action | [390×500](evidence/sales-phase01a/quick-intake-390-reduced-height-en.jpg) |
| Simulated saved worksheet | [375×812](evidence/sales-phase01a/saved-builder-375-en.jpg) |
| Dashboard sales menu | [desktop](evidence/sales-phase01a/dashboard-sales-1440-en.jpg), [Spanish mobile](evidence/sales-phase01a/dashboard-sales-390-es.jpg) |
| Requests entry | [desktop](evidence/sales-phase01a/requests-entry-1440-en.jpg), [Spanish mobile](evidence/sales-phase01a/requests-entry-390-es.jpg) |

![English mobile manual price](evidence/sales-phase01a/quick-flat-375-en.jpg)

![Spanish mobile intake](evidence/sales-phase01a/quick-intake-390-es.jpg)

## Changed files and systems

| Files | Purpose |
|---|---|
| `convex/mutations/smartEstimates.ts` | Explicit transactional, idempotent Quick Save through canonical `openDraft` |
| `convex/queries/smartEstimatePreview.ts` | Restricted-operation-aware Quick Estimate availability |
| `convex/lib/__tests__/quickEstimates.test.ts` | Transaction/security/tier regressions |
| `packages/frontend/src/App.tsx` | Owner/sales-manager route plus reserved app prefix |
| `…/components/owner/EstimateControls.tsx`, `SmartEstimateBuilder.tsx` | Shared preview/profile/adjustment controls; existing saved workflow retained |
| `…/components/owner/QuickEstimateEntry.tsx`, `.test.ts` | Server-gated dashboard menu/Requests link and tests |
| `…/pages/owner/QuickEstimatePage.tsx`, `.test.ts` | Transient calculator, explicit intake, failure preservation and handoff |
| `…/features/owner-dashboard/OwnerDashboardPresentation.tsx` | Compact sales menu alongside existing cleaning action |
| `…/pages/owner/RequestListPage.tsx`, `RequestDetailPage.tsx` | Discoverable list/header entries and saved worksheet opening |
| `…/i18n/en/common.json`, `…/i18n/es/common.json` | Localized product text and errors |
| `packages/frontend/vercel.json` | Draft-branch automatic-deployment opt-out only |
| `scripts/quick-estimate-visual.mjs`, `scripts/fixtures/quick-estimate-visual/*` | Reproducible local-only visual fixture |
| This report and `docs/evidence/sales-phase01a/*` | Smoke instructions, screenshots and verification record |

## Founder smoke test

Use a verified safe development/QA environment containing this branch when normal release review permits it. Do not seed/reset until `SCRUB_QA_ENABLED`, external-side-effect disablement, loopback APP_URL and the named fixture deployment requirements are established. No deployment is performed by this PR task.

1. Sign in as an active owner with authoring enabled. At 375×812 and 390×844, open Dashboard → Sales → Quick Estimate. Verify Schedule a cleaning remains available. Repeat entry from Requests.
2. Without profiles or customer records, enter Flat 200 and confirm 200.00. Clear it (incomplete), then enter 0 (valid zero estimate). Opening/calculating should add no business records.
3. Verify square footage: 1000.25 at 0.10 → 100.03; labor: 90 labor-minutes at 60/hour → 90.00; rooms: base100 + 2 bedrooms×25 + 1.5 baths×20 → 180.00. No example rates are prefilled by the product.
4. Try a below-minimum adjustment with and without a reason. Select a saved profile if one already exists; confirm quote facts remain and no company configuration is silently created.
5. Click Save estimate, fill real fixture contact, then Cancel. Confirm calculation and intake values remain. Reopen Save; choose an existing active fixture customer or enter a prospect. Address is optional.
6. Save privately. Confirm one request/estimate and no relationship, property, walkthrough, proposal, approval, job, invoice, invitation or email was created. Confirm the existing builder opens with the same inputs/override. Close it; use request-header Open estimate to resume. Revisit from Requests.
7. Simulate a recoverable connection failure; retry/double-submit and confirm one committed request/estimate. Server regression tests exercise true concurrent requests and downstream rollback.
8. Repeat as sales-only manager: calculate and save prospect/reuse customer, with no new general client/location privileges. Confirm no-sales manager and unavailable/restricted authoring cannot enter/save.
9. Use an existing request with a walkthrough/proposal: header entry must reopen the current worksheet, keep source/revision/add-ons, and preserve stale approval/application checks. Verify normal Quick Job scheduling still works.
10. Repeat English/Spanish, keyboard focus, physical mobile keyboard, reduced height and 200% zoom in the full application shell. This last production-like check remains a release-review responsibility, not a passing claim from the isolated fixture.

## Scope, risks and Phase 01B foundation

No product or architectural decision beyond the approved scope was made. The idempotency receipt reuses existing schema; the optional location argument is guarded and does not grant privileges. The branch opt-out is a release precaution consistent with repository convention.

Material limits: transient calculations are lost when leaving the page; saved contact still needs name/email under the existing request contract; catalog add-ons remain proposal-owned and excluded from this base preview. A retry returns the first committed save rather than treating new input as an update. These are explicit Phase 01A boundaries.

The shared controlled input/profile/adjustment/preview components and separated persistence callback support Phase 01B's unbound draft API without rebuilding the calculator. No unbound state, customer-free durable draft, sales drafts workspace, estimate-owned add-on storage or standalone walkthrough promotion has been implemented. Durable add-ons remain approved for Phase 03, not removed from the sprint.

**No production data/configuration changes, merge or deployment were performed.**

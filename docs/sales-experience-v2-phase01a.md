# Sales Experience V2 Phase 01A — Immediate Quick Estimate

Implemented from remote main `b230dcecf8e53233ba4b9b6e408e7bd907465053`, independently verified unchanged on December 20, 2026. Work is isolated on `codex/sales-experience-v2-phase01a`; the founder's original checkout, generated-file modification, and unrelated artifacts were preserved.

**Latest QA readiness: ready for founder merge approval.** Reviewed backend d45cf99 is deployed to QA majestic-turtle-198; the three approved indexes and new functions are verified. Real owner/manager smoke, deterministic lost-response recovery, record integrity and full-shell EN/ES browser checks passed. A desktop request-header layout issue was fixed and rechecked. Physical keyboard, 200% zoom and native popup behavior remain explicitly unverified. See the completed authenticated-validation section below. PR remains draft and unmerged.

## Result and user workflow

An owner or delegated sales manager can price a cleaning before creating any business record.

1. Dashboard → **Sales → Quick Estimate**, or Requests → **Quick Estimate**. The existing **Schedule a cleaning** primary dashboard action and its restriction rules remain intact. No new bottom-navigation destination or unfinished Walkthrough route is exposed.
2. `/estimates/quick` starts with a blank Flat price. Enter an amount immediately, or choose square footage, labor time, or bedroom/bathroom pricing and enter the applicable facts/rates. Saved company profiles are optional.
3. See the live base price. Optional minimum and final-price adjustment retain the existing validation. The page clearly states that proposal add-ons are not included.
4. **Save estimate** reveals inline customer intake. Select an active existing customer with email, or enter a real prospect name/email. Choose the service location classification; address is optional. No canonical property is required.
5. **Cancel** returns to the same unsaved calculation, preserving intake and pricing values. Save failures retain the values and show localized feedback.
6. On an ordinary first success, **Save privately** creates one real manual request and one unapproved Smart Estimate, then opens `/requests/:id?estimate=1` with the existing estimate builder. The request header now has **Open estimate**, which reopens the current request's worksheet without requiring users to find the Walkthrough section. Saved work remains accessible through Requests.
7. If the save recovers an already committed attempt, the page instead announces **Previously saved estimate recovered**. It states that this attempt saved no new changes, preserves current pricing/contact inputs as an unsaved reference, and offers **Review saved estimate (new tab)**. The current page remains open; the link opens the canonical request worksheet. Save/Cancel are removed and further form submits cannot issue another save. No revised values are automatically applied.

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

The request insert, receipt and nested canonical estimate mutation participate in one transaction. A downstream validation failure rolls everything back. Concurrent inserts for the same receipt conflict through the indexed read and OCC retry; the retry returns the committed request/estimate IDs. The response now also returns `recovered: false` for creation and `recovered: true` for any receipt replay. The first committed operation wins. Retrying with changed inputs does not silently overwrite that committed estimate or later edits. Every replay conservatively requires explicit review, even when the inputs might be identical; no payload comparison or new receipt infrastructure is needed.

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

- Final hardening combined run: **19 suites, 167 tests passed**. New backend tests cover all three tiers, no writes from availability/profile reads, atomic save/rollback, repeated and concurrent Save, first-result retry behavior, resume/edit without overwrite, active customer reuse, sales-only managers, location permissions, foreign/incompatible records, invalid identity/session/calculation, zero pricing, release off and restricted workspaces. Hardening adds committed-save/lost-response simulations for identical, changed-price and changed-customer retries, explicit replay indicators, corrected retries after definite failure, and missing-email record preservation.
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
7. Simulate a response discarded after a $200 save commits; change the visible amount to $250 and contact fields, then retry with the same operation key. Confirm the recovery notice, retained revised values and new-tab review link. The saved worksheet must retain $200 and the original contact; changes occur only through explicit canonical editing. Repeat with identical retry input, and after a definite validation failure followed by correction. Confirm exactly one request/estimate. Server regression tests exercise committed-result loss, true concurrent requests and downstream rollback deterministically.
8. Repeat as sales-only manager: calculate and save prospect/reuse customer, with no new general client/location privileges. Confirm no-sales manager and unavailable/restricted authoring cannot enter/save.
9. Use an existing request with a walkthrough/proposal: header entry must reopen the current worksheet, keep source/revision/add-ons, and preserve stale approval/application checks. Verify normal Quick Job scheduling still works.
10. Repeat English/Spanish, keyboard focus, physical mobile keyboard, reduced height and 200% zoom in the full application shell. This last production-like check remains a release-review responsibility, not a passing claim from the isolated fixture.

## Scope, risks and Phase 01B foundation

No product or architectural decision beyond the approved scope was made. The idempotency receipt reuses existing schema; the optional location argument is guarded and does not grant privileges. The branch opt-out is a release precaution consistent with repository convention.

Material limits: transient calculations are lost when leaving the page; saved contact still needs name/email under the existing request contract; catalog add-ons remain proposal-owned and excluded from this base preview. A retry returns the first committed save rather than treating new input as an update. These are explicit Phase 01A boundaries.

The shared controlled input/profile/adjustment/preview components and separated persistence callback support Phase 01B's unbound draft API without rebuilding the calculator. No unbound state, customer-free durable draft, sales drafts workspace, estimate-owned add-on storage or standalone walkthrough promotion has been implemented. Durable add-ons remain approved for Phase 03, not removed from the sprint.

**No production data/configuration changes, merge or deployment were performed.**

## Final hardening pass — December 20, 2026

### Confirmed issue and smallest resolution

The original server's first-commit-wins behavior was correct, but its response did not distinguish receipt recovery. After a lost response and revised inputs, automatic navigation could imply that the revised submission had been saved. The new `recovered` response flag and explicit review notice resolve that communication problem without changing persistence authority, operation keys, schema or financial semantics.

Ordinary first success continues directly to the saved worksheet. A recovered operation stays on the calculator, focuses the localized recovery notice, and preserves revised price, override, profile selection, location classification, address and customer fields in component state. **Your current entries (not saved)** identifies the intake reference. The canonical review link opens a separate tab with `noopener noreferrer`; no pricing/contact values or session token are placed in the URL. No value transfer or overwrite occurs automatically. Further submissions are blocked after recovery and no new key is generated.

The preserved reference remains transient: closing/reloading that calculator loses those local revisions. This is intentional Phase 01A scope, not durable offline storage. The recovered request/estimate itself remains durably available through the established workflow.

### Missing-email review

The original selector already displayed customers without email as disabled options. Hardening also treats whitespace-only email as missing and adds visible EN/ES guidance: the customer cannot be selected for saving yet, calculation may continue, and creating a duplicate prospect or invented email is not a workaround. The contact-validation error no longer suggests choosing another customer. No customer edit, invitation, duplicate relationship or new client-management capability was introduced. Backend tests verify rejection leaves the customer and all record counts unchanged, including for a sales-only manager.

### Authenticated validation preflight and exact blocker

Read-only checks against the configured development target established:

| Check | Observation |
|---|---|
| Exact target | `https://majestic-turtle-198.convex.cloud`, the named QA fixture deployment |
| `SCRUB_QA_ENABLED` | `true` |
| `SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS` | `true` |
| `APP_URL` | `http://localhost:5173` |
| Read-only `qaFixtures:status` | Fixture exists with owner, manager, worker and client personas; no seeding/reset needed |
| Published function spec: `mutations/smartEstimates.js:saveQuick` | **Absent** |
| Published function spec: `queries/smartEstimatePreview.js:quickAccess` | **Absent** |
| Existing `queries/smartEstimatePreview.js:workspace` | Present |

The fixture manager is sales-authorized in the repository fixture definition (and also has broader existing permissions); this pass did not alter that actor. Sales-only permission boundaries remain covered by backend regression tests, not a claim of live persona validation.

The exact blocker is missing deployed PR code, not missing fixtures or unknown safety flags. An authenticated run of this branch would require a QA deployment, which is not authorized by this hardening request. No attempt was made to run the new UI against absent functions, push code, change flags, seed/reset, or sign in to create sessions unnecessarily. No production customer data was used.

**Smallest founder-assisted completion procedure:**

1. Separately authorize a QA-only deployment of the reviewed PR #387 head to `majestic-turtle-198`, with existing data/configuration preserved and no reset/seed. Coordinate with any other user of this shared development deployment before changing its code. Confirm the fixture safety flags and authoring eligibility again immediately before testing; request separate approval for any required configuration change.
2. After that authorized deployment, serve the same frontend commit at `http://localhost:5173` pointed to that QA target. Use the existing fixture owner and delegated manager. Verify the two new functions are published before beginning; no new discovery or fixture reset is necessary.
3. Execute the ten smoke checks above in the full application shell, including new-tab canonical recovery. For deterministic browser lost-response validation, use a test transport that discards the successful first mutation result **after** awaiting server completion, then retry the same operation key. Do not infer a commit merely from toggling offline at an arbitrary time. Compare fixture request/estimate counts and original stored values before/after.
4. Check 375×812, 390×844, English/Spanish, physical keyboard behavior and 200% zoom where available. Record authenticated results before changing this readiness recommendation.

### Updated evidence and results

- **167 tests / 19 suites passed**, including the original Phase 01A regression selection. The focused recovery/missing-email run passed **29 tests in 2 suites**. No new regression or pre-existing failure was encountered in these selected runs; no full-suite pass is claimed.
- Frontend typecheck, Convex typecheck, production frontend build/public prerender and `git diff --check` passed. The build's application chunk-size warning remains non-fatal and was also present before hardening.
- Actual isolated-browser checks exercised the simulated $200 commit/lost response → revised $250/contact → recovered notice in English at 375×812 and Spanish at 390×844. Revised inputs remained visible, Save buttons disappeared, focus moved to the notice, and no document horizontal overflow was observed. Missing-email guidance/disabled option were also verified. The simulated commit is in the fixture adapter; it is **not authenticated persistence**.
- New captures: [English recovery](evidence/sales-phase01a/hardening/recovered-375-en.jpg), [Spanish recovery](evidence/sales-phase01a/hardening/recovered-390-es.jpg), [Spanish missing-email guidance](evidence/sales-phase01a/hardening/missing-email-390-es.jpg). Reproduce with the local fixture at `/estimates/quick?scenario=lost-response&lang=es`.
- Authenticated end-to-end, full app-shell mobile integration, physical mobile keyboard and 200% zoom remain unverified. Prior mocked screenshots and current isolated screenshots are not represented as authenticated evidence.

Hardening files: `convex/mutations/smartEstimates.ts`; `convex/lib/__tests__/quickEstimates.test.ts`; `packages/frontend/src/pages/owner/QuickEstimatePage.tsx` and `.test.ts`; EN/ES `common.json`; `scripts/fixtures/quick-estimate-visual/convex.ts`; this report; three new hardening screenshots. No schema/generated/release-gate/pricing-engine changes.

**Recommendation: hold pending the specific separately approved QA deployment and authenticated owner/manager smoke run.** PR #387 stays a draft. No merge, deployment, environment mutation or Phase 01B implementation was performed during hardening.

## Authorized QA deployment and authenticated validation — completed

**Recommendation: PR #387 is ready for founder merge approval. Keep it draft and unmerged until the founder authorizes merge.** The earlier index/login/QA-release-gate blockers are resolved. No production deployment or Phase 01B work occurred.

### Exact source, target and safety

- Deployed backend: reviewed implementation **`d45cf99b7b3875d27cd7646b15b7c634fa16e5e5`**, with no backend source differences. Before deployment, the active implementation branch was `codex/sales-experience-v2-phase01a` at documentation-only head `a5e0810ebc83dc378e2e468dac3031b7e95bfad8`; backend/frontend/scripts matched the reviewed implementation.
- Exact target: **`dev:majestic-turtle-198` / `https://majestic-turtle-198.convex.cloud`**. Production `canny-spider-91` was excluded. The metadata helper has production access disabled.
- Noninteractive CLI login status succeeded. The approved development deployment completed with exit **0**, successful Convex typechecking, and **“Convex functions ready!”** using the command below. The deployed revision is established by the source comparison and completed push; no unsupported cloud Git-SHA metadata claim is made.
- Before deployment, no other active repository workflow, Convex watcher or frontend server was found. The original checkout's branch/generated-file modification was preserved; work used the existing isolated implementation worktree.
- Read back before and after validation: **`SCRUB_QA_ENABLED=true`**, **`SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS=true`**, **`APP_URL=http://localhost:5173`**.
- The founder separately approved setting only **`SCRUB_SMART_ESTIMATES_PREVIEW_COMPANY_ID=j97370vk315ap7h3j1ma81ngj18fcztx`** on this QA deployment. Its exact value was read back. Before this exception, real owner/manager saves were denied by the release gate and produced no business records. No other remote environment variable, production flag, role, subscription or fixture permission was changed.
- Existing fixture company/personas were reused. No reset, seed, destructive migration, deletion, validator change or baseline-record rewrite was performed. Four intentional QA Save operations were preserved for review.

```text
CONVEX_DEPLOYMENT=dev:majestic-turtle-198
node node_modules/convex/bin/main.js dev --once --typecheck enable --codegen disable --tail-logs disable
```

The earlier CLI setup issue was resolved using the existing authenticated account without the CLI's problematic explicit env-file path. Locked dependencies were installed in the isolated worktree so the Convex node external-package metadata was packaged correctly. No application/package-lock change or remote configuration workaround was needed. These resolved setup issues produced no additional documentation-only commits.

### Published functions and approved indexes

Postdeployment function metadata contains **`mutations/smartEstimates:saveQuick`** (including the replay indicator) and **`queries/smartEstimatePreview:quickAccess`**. Actual authenticated calls exercised both successfully.

| Approved index | Fields | Verified state |
|---|---|---|
| `residentialOccurrences.by_jobId` | `jobId` | Active schema; indexed query succeeded |
| `auditLog.by_companyId_entityType_entityId` | `companyId`, `entityType`, `entityId` | Active schema; indexed query succeeded |
| `calendarReservations.by_linkedJobId` | `linkedJobId` | Active schema; indexed query succeeded |

All three indexed probes completed successfully, returning zero matching probe rows. Zero rows are not represented as a populated-fixture test. Normalized comparison after deployment found **141 matching tables, matching validators, no missing indexes and no additional schema differences**. The successful push added exactly the three approved indexes.

### Authenticated application and authorization results

The loopback frontend ran the actual application shell against QA with real existing owner and manager sign-in. This replaces the earlier mocked-only persistence limitation. Normal routes use the reviewed implementation directly; only the opt-in response-loss test uses the local boundary shim described below.

| Check | Actual result |
|---|---|
| Owner Dashboard → Sales → Quick Estimate | Passed; Schedule a cleaning remained available |
| Owner and manager Requests → Quick Estimate | Passed; delegated manager reached Requests through Hub |
| Manual calculation without profile or customer setup | Passed; zero saved pricing profiles, contact fields deferred until Save |
| Four methods | Flat **$200.00**; **1000.25 ft² × $0.10 = $100.03**; **90 combined worker minutes × $60/hour = $90.00**; **$100 + 2×$25 + 1.5×$20 = $180.00** |
| No writes before explicit Save | Snapshot unchanged after all four calculations, intake and Cancel |
| Cancellation and intake | Price **$180.00** retained; existing Avery customer reusable; required-field validation blocked incomplete intake |
| Atomic Save | One request plus one request-bound unapproved estimate; ordinary success opened existing builder at **$180.00** |
| Resume | Requests row and request-header Open estimate reopened the canonical worksheet |
| Owner/manager authority | Both quickAccess true; successful owner browser Saves and manager live API/browser recovery |
| Unauthorized actors | Worker quickAccess false; worker Save, invalid session and actor/session mismatch rejected |
| Release gate | Owner/manager denied before the separately approved preview flag; no pre-gate Save records |
| Definite failure and corrected retry | Manager invalid-email call rejected; same operation key then succeeded |
| Concurrent/repeated manager Save | Two concurrent calls returned identical request/estimate IDs, one creation and one recovery; changed $250/contact retry returned the same pair |
| Existing walkthrough/proposal continuity | Existing North Pier completed assessment, accepted **$2,400/month** proposal, signed agreement and commercial account remained readable with existing legacy-snapshot warnings |
| Existing scheduling/Quick Job | Schedule a cleaning opened the existing Quick Job form with fixture locations/controls; no new job was submitted |
| Approval/application safeguards | Saved worksheet remained unapproved, no approval revisions; Apply disabled without a proposal; existing regression suites passed |

Live subscription-restricted workspaces and sales-only manager variants were not manufactured by altering the fixture. Their release/subscription/capability safeguards are covered by the passing local regression tests. Existing proposal delivery/acceptance and job creation were not repeated in QA; continuity claims are read-only data/UI checks plus the existing regression selection, not a new full lifecycle certification.

### Deterministic real lost-response recovery

Exercised twice: owner in English at **375×812**, manager in Spanish at **390×844**. A loopback-only test transport wrapper awaited the real `saveQuick` success, then discarded that resolved response by throwing once. A separate read-only QA snapshot confirmed the transaction had committed before retry. This did not use an arbitrary offline transition or a mocked backend.

1. Submitted **$200**, Sam Avery / `sam.avery@example.test`; server transaction committed.
2. Browser displayed localized uncertain-Save feedback and retained inputs.
3. Changed the visible calculation to **$250**, contact to Rowan Ellis / `client@brightharbor.example.test` (existing synthetic fixture contact data).
4. Retried through the same mounted form and original operation key.
5. Recovery notice appeared; **$250 and revised contact remained visible as unsaved reference**, Save/Cancel actions were removed, and no automatic navigation or write occurred.
6. Canonical worksheet opened with **$200**. Stored requests still contain the original Sam Avery contact; draft revision remained **1**. Exactly one request/estimate exists per operation.

The review link has `target="_blank"` and `rel="noopener noreferrer"`. The in-app browser's clicked link reused its current tab, so native popup preservation is not claimed as passed. For Spanish review, opening the exact observed link explicitly in a separate authenticated tab confirmed canonical **$200** alongside the original tab's retained **$250/contact**. A conventional-browser popup check remains unverified; local link behavior tests passed.

### Record integrity evidence

Every pre-existing record in the **12 tracked business tables** compared byte-for-byte equal in normalized JSON snapshots. No baseline record disappeared or changed.

| Table | Before | After |
|---|---:|---:|
| clientRequests | 6 | **10** |
| smartEstimates | 0 | **4** |
| smartEstimateRevisions | 0 | 0 |
| clientRelationships | 5 | 5 |
| properties | 11 | 11 |
| walkthroughs | 2 | 2 |
| proposals | 5 | 5 |
| jobs | 16 | 16 |
| invoices | 6 | 6 |
| notifications | 12 | 12 |
| smartPricingProfiles | 0 | 0 |
| serviceAgreements | 3 | 3 |

The four pairs correspond exactly to owner normal **$180**, owner lost-response **$200**, manager concurrent/repeated **$200**, and manager Spanish lost-response **$200**. Each has one estimate bound to its request. Retries created no additional pair, preserved original contact and price, and produced no relationship/property/proposal/job/invoice/notification. Ordinary authentication session writes are outside these business-table counts. No claim of inspecting external provider delivery logs is made; external side effects remained disabled and tracked notifications did not change.

[Sanitized machine-readable evidence](evidence/sales-phase01a/authenticated-qa/validation.json) records exact IDs, prices, phase counts, baseline comparison, index/function verification, test results and limitations. Credentials/session tokens and raw baseline records are not committed.

### Full-shell layout, localization and material fix

- Actual authenticated desktop browser emulation: **375×812 English**, **390×844 Spanish**, **1280×900 desktop**, **390×500 reduced height**. These are not physical mobile-device tests.
- Introduced form inputs measured **44 CSS px** high; Spanish recovery review action measured **64 px**. No document horizontal overflow was observed in the checked calculator/recovery layouts. Save/intake actions remained reachable by scrolling and keyboard focus at reduced height. Intake focus and failure/recovery focus were observed through the accessibility tree.
- English/Spanish calculation, Save, failure, retained-input and recovery copy rendered in the complete application shell. The browser-native required-field tooltip stayed English because browser locale is separate from app locale; app guidance itself was Spanish.
- QA found a **desktop request-header regression**: the action row squeezed the name/description into a narrow column. Fixed only `RequestDetailPage.tsx` by placing its existing action group below `PageHeader`. Verified readable heading, wrapped actions and successful Open estimate after the fix. Backend and authorization logic are unchanged from `d45cf99`.
- The existing QA DEV badge can overlap bottom-navigation labels. Page navigation was exercised through Dashboard/Hub/Requests and explicit page links; this run does not certify every obscured bottom-nav hit target.
- **Unverified:** 200% browser zoom (Control++ did not change measured viewport/devicePixelRatio), physical mobile software keyboard, and conventional-browser new-tab retention. Reduced viewport height is not represented as a keyboard test.

| Authenticated evidence | Capture |
|---|---|
| Owner Dashboard Sales menu | [375px English](evidence/sales-phase01a/authenticated-qa/owner-dashboard-375-en.jpg) |
| Owner calculated rooms / saved worksheet | [calculator](evidence/sales-phase01a/authenticated-qa/owner-rooms-375-en.jpg), [saved $180](evidence/sales-phase01a/authenticated-qa/owner-saved-180.jpg) |
| Owner committed-response recovery / original | [notice](evidence/sales-phase01a/authenticated-qa/owner-recovery-375-en.jpg), [canonical $200](evidence/sales-phase01a/authenticated-qa/owner-recovered-canonical-200.jpg) |
| Spanish calculator / reduced-height intake | [390px](evidence/sales-phase01a/authenticated-qa/owner-calculator-390-es.jpg), [390×500](evidence/sales-phase01a/authenticated-qa/owner-intake-reduced-height-es.jpg) |
| Manager full-shell recovery / unsaved local values | [Spanish notice](evidence/sales-phase01a/authenticated-qa/manager-recovery-390-es.jpg), [retained $250/contact](evidence/sales-phase01a/authenticated-qa/manager-recovery-retained-inputs-390-es.jpg) |
| Manager canonical original | [Spanish desktop $200](evidence/sales-phase01a/authenticated-qa/manager-canonical-200-desktop-es.jpg) |
| Request-header correction | [desktop](evidence/sales-phase01a/authenticated-qa/manager-request-header-fixed-desktop.jpg) |
| Existing Quick Job form | [375px](evidence/sales-phase01a/authenticated-qa/owner-quickjob-375-en.jpg) |

### Final checks and release recommendation

- Fresh combined regression selection: **19 suites / 167 tests passed**.
- After the header correction: **5 affected frontend suites / 31 tests passed**.
- Frontend and Convex typechecks passed; frontend typecheck repeated after the correction.
- Frontend production build and **24 public prerenders** passed. Existing non-fatal large application-chunk warning remains.
- `git diff --check` passed. Backend/schema/generated/package-lock files remain unchanged from reviewed source. The final frontend differs only by the documented request-header layout correction.
- Test server stopped after validation. QA data/configuration remain available for founder review; only the explicitly approved QA preview setting and four intentional request/estimate pairs were added.

**PR #387 is ready for founder merge approval**, with the browser/device limitations above recorded rather than treated as passes. It remains a draft. No merge, production deployment, production configuration change, fixture reset/reseed or Phase 01B implementation occurred. The prior historical HOLD recommendations and pending-authenticated-test statements earlier in this report are superseded by this section.

## CI follow-up — StaffAuthApp query mock

The founder identified five failed `StaffAuthApp.test.ts` cases in [Actions run 50716128307](https://github.com/BetterU-World/Scrubadub-App/actions/runs/50716128307) at PR head `0418e59`. The earlier 167-test selection omitted this app-shell suite; it was insufficient to establish a full-suite pass. CI's typechecks and native PDF inspection passed, but Vitest failed and prevented the build from running.

### Root cause and smallest correction

The same **5 failures / 35 passes** reproduced locally in the isolated app-shell suite. Both local and CI logs show `Unexpected query queries/smartEstimatePreview:quickAccess`, thrown by the test's strict `convex/react` mock. Phase 01A's real `OwnerDashboardPresentation` now renders `QuickEstimateEntry`, which asks this existing backend query whether authoring is available. The mock lacked a response, so it threw during dashboard rendering and the actual error boundary replaced the dashboard. Assertions then failed for owner sign-out, signup/established-owner notices, the two onboarding-query failure-isolation cases, and sign-in-to-workspace transition. No genuine server authentication rejection caused these failures.

The correction adds exactly one explicit mock branch returning `false` for `quickAccess`, consistent with an auth fixture that has not enabled the optional estimate entry. The real dashboard, app, session recovery and error boundary continue to render in the tests. The catch-all unexpected-query exception and all existing assertions remain intact. Separate Quick Estimate tests retain enabled/disabled/restricted entry coverage.

**Classification: test-mocking incompatibility introduced by the new dashboard query dependency, not a runtime app-shell/authentication regression.** No runtime source, backend, release gate, session logic, permission, dependency, schema or environment changed in this correction. The previous QA findings and browser limitations remain applicable; no authenticated QA, deployment or fixture operation was repeated.

### Verification

- Affected/related run: **4 suites / 62 tests passed**, including all **40 StaffAuthApp tests** and existing dashboard/Quick Estimate coverage.
- Full local `npx vitest run`: **334 suites passed / 1 skipped; 3,857 tests passed / 1 skipped**. All five original failures are resolved. Windows-local native PDF limits are not substituted for the mandatory Linux CI native-inspection job.
- Convex and frontend TypeScript checks passed. Frontend production build and all **24 public prerenders** passed; the existing non-fatal application chunk-size warning remains.
- `git diff --check` passed.
- The final GitHub Actions run and exact pushed-head result are recorded in the [PR #387 verification summary](https://github.com/BetterU-World/Scrubadub-App/pull/387), including native PDF inspection and the build that the previous failure skipped. Merge readiness requires that head's CI to be green; this report does not treat the prior failed run as passing.

Only the auth test mock and this implementation report changed. PR #387 remains draft and unmerged for founder approval; no production deployment, production configuration/data change, fixture reset or Phase 01B work occurred.

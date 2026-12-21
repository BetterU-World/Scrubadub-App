# Sales Experience V2 Phase 01B — Persistent estimate drafts

Baseline: `origin/main` **f66b18417d18236e5715412890d7fe8bfef3fd54**. Isolated branch: `codex/sales-experience-v2-phase01b`. The founder's other checkouts, generated-file modification and untracked artifacts were preserved.

**Latest QA outcome:** reviewed backend `c1ad3de` has been deployed to **majestic-turtle-198** under separate founder authorization. Focused authenticated owner/manager validation passed after a frontend-only recovery-continuation fix. Three intentional estimates, three requests and one approval revision were added; all pre-existing records in the 12 tracked business tables were preserved. See the final authenticated-QA section and PR summary for exact-head CI and merge recommendation. No production deployment or Phase 02 work.

## Result

Quick Estimate now offers **Save draft** without contact information or a complete calculation. The existing Phase 01A customer-bound **Save estimate** remains available and retains its atomic request creation and recovered-operation notice. Saving a private draft opens the same estimate in **Saved estimates**, accessible through the existing Dashboard Sales menu, Requests actions and Quick Estimate page.

Saved estimates support partial/zero inputs, optional prospect name/email/address/classification, editing, explicit fact-preserving request linking, archive and restore. They are company-owned internal sales work, not client-visible documents or a new sales pipeline. Associated estimates reopen the existing request worksheet for approval/application. No proposal, client, property, walkthrough, job, invoice or notification is created by private Save.

The shared pricing engine, integer/scaled quantities, minimum/override rules and profile revision behavior remain authoritative. A draft need not be calculable; approval still requires a complete valid calculation. Optional contact email is not validated as a request identity until the owner explicitly creates a request. No fabricated email is used.

## Schema and APIs

Only the existing `smartEstimates` table changes:

- `clientRequestId` becomes optional. Existing bound rows remain valid without rewrites.
- Optional `createdByUserId`, `updatedByUserId`, `updatedAt`, `archivedAt`.
- Optional `creationReceipt`, `lastOperationReceipt`, `associationReceipt`.
- Optional `prospect` containing name, email, address and residential/STR/commercial classification. Pricing facts remain solely in `input`; no second bedroom/bathroom/area object.
- **Two additive indexes:** `by_companyId_archivedAt_updatedAt` (`companyId`, `archivedAt`, `updatedAt`) and `by_companyId_creationReceipt` (`companyId`, `creationReceipt`). The existing company/request index is preserved.

New mutations in `convex/mutations/smartEstimates.ts`: `createPrivate`, `savePrivate`, `archivePrivate`, `restorePrivate`, `associatePrivate`. New queries in `convex/queries/smartEstimatePreview.ts`: `savedList`, `savedDraft`, `associationRequests`. All new registered functions have argument and return validators. Lists use indexed pagination. Projections exclude internal receipts and derive existing request display names without duplicating them in storage.

`convex/lib/estimateDraftModel.ts` centralizes validators and projections. Existing generated types infer new exports from the existing mutation/query modules; generated files are not manually edited.

`estimateContext` supports no request and validates any walkthrough/company links without querying an undefined request index. Existing request-index lookups always receive an actual request ID. Existing bound mutation paths explicitly reject unbound/archived estimates rather than allowing approval or application without a valid request.

## Identity, concurrency and recovery

- Creation receipts are scoped by authenticated actor and company. Concurrent/repeated creation returns the same ID, including after archive; archived receipts are retained indefinitely.
- Editing, archive and restore use `expectedDraftRevision`; concurrent/stale writes cannot overwrite newer work. The latest operation receipt recognizes a committed retry. A delayed older retry after another mutation receives a conflict and canonical identity/revision, never an automatic overwrite.
- Association has its own durable receipt. It keeps the estimate ID and saved pricing/profile, increments the draft revision and atomically attaches to a selected request or explicitly creates a real manual request. Concurrent different association keys are contained by OCC/revision checks.
- New-request validation is shared with Phase 01A. Existing-customer reuse preserves the sales permission boundary; selecting a canonical property requires the separate existing client-management capability.
- Company, active request/property, customer, property and walkthrough compatibility are validated transactionally. Existing walkthrough links may be attached as part of association; no walkthrough is created. Failures roll back request creation and linkage. An occupied request returns its canonical estimate ID without replacing either record.
- Private draft edits never write property facts. Request context/facts remain separate from quote inputs. Bound approval revisions and issued snapshots are not rewritten.
- The editor initializes from saved values only when opened. Reactive updates do not reset local edits. Failed requests retain the operation key/revision; recovery/conflict notices preserve revised inputs and offer an explicit new-tab canonical review. **Replace my entries with the saved version** is a deliberate discard/adoption action. An explicit **Retry the same action** remains available even if the server's reactive archive/link update has removed the ordinary action.
- No hard deletion, cascade, expiry or unbind operation exists. Archive/restore increments the revision, so historical approvals cannot silently become current again.

## Authorization and boundaries

Uses existing session-token verification, company-level owner/delegated sales permissions, Smart Estimate release availability and subscription operation restrictions. It does not add a tier gate, expand manager privileges or change environment variables. Workers, invalid/mismatched sessions and foreign-company records are denied.

New browser routes: `/estimates/saved` and `/estimates/saved/:estimateId`. Manager routes retain the sales-capability condition. The page also checks existing availability. Existing Phase 01A entry-query mocking remains covered by `StaffAuthApp.test.ts`.

Phase 02 guided intake, walkthrough-first workspace entry, condition/photos/scope editing, calculator expansion and pre-proposal add-ons are not implemented. Phase 03 proposal-first entry/client creation/delivery and Phase 04 operational handoffs are unchanged. Existing add-on snapshot/propagation systems remain intact; add-ons are still explicitly excluded from the base estimate preview.

## Validation

- Initial focused backend/Phase 01A/auth selection: **106 tests / 6 suites passed**.
- New draft backend and rendered EN/ES UI selection after recovery review: **23 tests / 2 suites passed**, including different drafts racing for one empty request.
- Complete-suite verification: unrestricted full run and a bounded-concurrency rerun were performed. Final bounded-run counts and exact-head GitHub Actions results are recorded in the draft PR verification summary, including any failures rather than substituting the focused selection for a full pass.
- Frontend/backend typechecks and frontend production build/**24 public prerenders** passed. Existing non-fatal application chunk-size warning remains. `git diff --check` passed.
- The first unrestricted local full-suite attempt exceeded existing 5-second timeouts under load in five pre-existing suites (12 failures, including cascading test-transaction cleanup failures). No production logic, test timeout, assertion or CI configuration was weakened. The full suite was repeated with `--maxWorkers=2` to bound local contention.
- Final GitHub Actions status for the exact pushed head is recorded in the draft PR verification summary. CI includes mandatory native PDF inspection and the ordinary unmodified full-suite/typecheck/build workflow.

Backend tests cover multiple drafts/pagination, no incidental records, concurrent creation/edits/association, deterministic commit-then-retry recovery with changed price/contact, stale retries, archived creation receipts, restore, association rollback, occupied requests, invalid identity/email, foreign/archived targets, sales/worker permissions, release/subscription denial, archived pricing profiles and request-bound approval/application/history.

Rendered UI tests cover blank private Save, EN/ES recovery with retained $250/contact, stable retry keys, explicit canonical adoption after a conflict, reactive update preservation, occupied-request review, archive/restore and retry after an archive response is lost. Existing Phase 01A tests preserve customer-bound Save/recovery and calculations.

### Browser evidence and limits

Local component fixture only: actual components/CSS with mocked session/queries/mutations and a visible fixture banner. **No authenticated QA or real browser-to-backend persistence is claimed.** Transaction behavior is exercised with `convex-test`, not inferred from browser screenshots.

Checked 375×812 English recovery and unfinished Save, 390×844 Spanish recovery, 390×500 Spanish archive/restore, and 1280×900 Saved Estimates discovery. Recovery retained $250 and revised contact values; canonical-adoption action restored $200. Save/archive/restore actions were reachable by scrolling/focus. Measured controls were 44 CSS px high; checked document scroll width equaled client width.

| Evidence | Screenshot |
|---|---|
| Blank calculation can be saved privately | [375px English](evidence/sales-phase01b/partial-save-375-en.jpg) |
| Retained local edits after simulated committed-response loss | [375px English](evidence/sales-phase01b/recovery-375-en.jpg), [390px Spanish](evidence/sales-phase01b/recovery-390-es.jpg) |
| Reduced-height archive/restore | [390×500 Spanish](evidence/sales-phase01b/archive-390-reduced-es.jpg) |
| Saved estimate list | [Desktop](evidence/sales-phase01b/saved-list-desktop-en.jpg) |

Reproduce: `node scripts/quick-estimate-visual.mjs`; open `/estimates/quick` or `/estimates/saved/fixture-private?scenario=lost-response&lang=es` at `http://127.0.0.1:5187`. Fixture changes are outside production entry points and cannot contact Convex.

Unverified: authenticated full-application QA against deployed Phase 01B functions/indexes, physical mobile/software-keyboard behavior, 200% browser zoom and conventional-browser popup behavior. Reduced viewport height is not a software-keyboard test. These are explicit validation limits, not claims of failure or automatic merge blockers.

## Deployment requirements and rollback

The founder subsequently authorized the **QA-only** deployment documented below. No production deployment has been performed. Backend/schema/indexes must be deployed before serving the new frontend; both indexes were verified usable in QA. No seed/reset/backfill or remote environment change was needed. Existing release controls remain unchanged. The draft branch has the repository-conventional automatic Vercel deployment opt-out.

After unbound records exist, reverting to Phase 01A's old required-request schema is unsafe and will fail validation. A rollback must retain the compatible widened schema/optional metadata (or roll back only the frontend); do not delete drafts to force an old schema deployment.

## Authorized-QA smoke procedure after deployment approval

1. Verify exact QA target, safety flags and preserved fixtures; deploy the backend with two approved additive indexes, then run the matching frontend. Never target production for this smoke run.
2. Save a blank/partial draft, including zero values. Confirm one estimate and no incidental business records. Save several more and paginate the company list; reload/resume the original ID.
3. Edit prospect/rates/profile, save, reopen, archive and restore. Verify historical profiles remain referenced and no canonical property facts change.
4. Deterministically discard a successful create/save response after commit. Revise $200 to $250/contact and retry the same key. Verify original persisted values, explicit recovery, retained local changes and no duplicate. Repeat for archive and linking after reactive state changes.
5. Link to an empty existing request and to an explicitly created real request; confirm same estimate ID and one request. Retry/concurrently link; test occupied/foreign/archived/mismatched targets and rollback.
6. Confirm linked worksheet approval/application, stale approval protection and unchanged Phase 01A Save/recovery, walkthrough/proposal/Quick Job continuity. Repeat as delegated sales manager and denied actors.
7. Check EN/ES full-shell mobile, physical keyboard, reduced height and zoom where available; distinguish emulation from physical-device testing.

Draft PR only. No merge, production configuration change, fixture reset/reseed or Phase 02 implementation is authorized by this delivery.

## Authorized authenticated QA — December 21, 2026

### Deployment and safety

- PR #388 was an unmerged draft at reviewed **`c1ad3dec731eb2538c75a2186ba705aae5a94a6a`**, matching the clean tracked implementation worktree. CLI authentication succeeded noninteractively.
- Target asserted explicitly as **`dev:majestic-turtle-198` / `https://majestic-turtle-198.convex.cloud`**. Production **`canny-spider-91`** was excluded. No competing Convex/Vite/development frontend process was observed before deployment.
- Before and after QA, read-only checks returned **`SCRUB_QA_ENABLED=true`**, **`SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS=true`**, **`APP_URL=http://localhost:5173`**, and the existing preview-company ID **`j97370vk315ap7h3j1ma81ngj18fcztx`**. No remote environment variable, permission or subscription configuration changed.
- Active QA matched the merged baseline across **141 tables**. Reviewed differences were confined to `smartEstimates`: documented optional request linkage/metadata and exactly the two approved additive indexes. No unrelated validators, tables or indexes differed.
- The authorized one-shot development push completed with exit **0**, successful backend typechecking and **“Convex functions ready!”**. It added only `smartEstimates.by_companyId_archivedAt_updatedAt` and `smartEstimates.by_companyId_creationReceipt`. CLI-created local `.env.local` was ignored; remote configuration was preserved.
- Postdeployment comparison matched all **141 reviewed table schemas**. Both indexes executed real indexed reads successfully; the active-estimate index returned seven records in the final fixture-company probe, and the synthetic creation-receipt probe returned zero. All five new mutations, all three new queries, `saveQuick` and `quickAccess` were published and used.
- The immediate postdeployment snapshot exactly matched the predeployment baseline. No reset, reseed, historical rewrite or destructive migration occurred.

```text
CONVEX_DEPLOYMENT=dev:majestic-turtle-198
node node_modules/convex/bin/main.js dev --once --typecheck enable --codegen disable --tail-logs disable
```

The deployed backend remains exactly **c1ad3de**. The QA-discovered correction changes only frontend behavior/copy/tests, so no backend redeployment or additional index approval was required.

### Authenticated results

The actual frontend/application shell ran on loopback against QA with the existing owner Maya Chen and delegated manager Jordan Brooks. No mocked session or backend was used. Normal frontend behavior was unchanged except for the explicitly opt-in lost-response boundary described below.

| Check | Observed result |
|---|---|
| Blank customer-free Save | Owner saved blank Flat input; one estimate, no price, customer or request; reload resumed the same ID |
| Multiple partial drafts | Second estimate saved 1,000 square feet without a rate; both appeared in Saved Estimates alongside existing records |
| Edit/archive/restore | Optional QA identification saved without a price; second draft archived and restored with its same ID and partial inputs |
| Owner linking | Explicit new-request action linked the existing $250 estimate; same estimate ID, one request, revision increment |
| Occupied request | Linking the second draft to the first draft's request returned the occupied notice and canonical review link; neither estimate changed |
| Denied/invalid operations | Worker, invalid session, actor/session mismatch, invalid request identity and mismatched customer/property rejected; before/after business snapshots were identical |
| Manager access | Manager resumed and edited the owner-created draft through the actual Spanish shell; company ownership did not impose creator-only access |
| Concurrent linking/retry | Manager's two distinct link keys at revision 6 produced one saved result and one conflict; exactly one request committed. Retrying the winning key recovered the same request/estimate IDs |
| Phase 01A Save | Customer-bound Save created one $125 request/estimate pair and opened the canonical builder; request-header resume worked |
| Approval/application guards | Manager approved that $125 price internally, creating one immutable revision. Apply was disabled without a proposal. Server rejected applying it to an existing draft proposal from a different request, without changing any record |
| Phase 01A retry | Replayed its original Save key with changed $150 inputs; recovered the original $125 estimate without overwrite or duplicate |

No new proposal was created, sent or accepted. A successful live application into a proposal was **not** attempted because QA authorization prohibited proposals and required preserving historical records. The positive application path remains covered by the existing backend regression tests, including approval/application after linking a private draft. This is distinguished from the live disabled-button/context-denial checks above.

Invalid and concurrent linking produced no partial/orphan writes. This run did not inject a post-insert exception into the shared deployment or alter draft linkage through privileged writes; deterministic post-insert rollback remains covered by `estimateDrafts.test.ts`. No new test-only backend function or deployment workaround was introduced.

### Material bug found and corrected: continuing after recovery

The reviewed frontend correctly retained revised local values after recovery but removed Save actions. Its only continuation replaced local work with the canonical version. An owner therefore could not intentionally save the retained edits without reentering them. The authenticated $200→$250 scenario reproduced this defect.

Added **Keep my entries and continue editing** / **Conservar mis datos y seguir editando** for recovered **Save** operations on active, still-private estimates. It keeps local inputs, adopts only the exact recovered canonical revision as the next expected revision, clears the old operation key, and performs **no mutation**. A subsequent explicit Save issues a fresh key. It is unavailable for archived/linked estimates and disabled if a newer canonical revision has appeared. Conflicts do not gain an automatic rebase/overwrite path. Saved/unsaved comparison is field-order independent, avoiding false dirty labels when equivalent server objects use another key order.

Real owner verification on the same estimate:

1. Server saved **$200** and original QA contact; the local transport discarded the awaited successful response.
2. Independent read-only snapshot proved that commit. Local inputs changed to **$250** and revised QA contact; retry returned recovered, with canonical $200 unchanged.
3. A separate authenticated review tab displayed the original $200/contact.
4. Clicking the new continuation retained the local changes. The complete business snapshot was **identical before and after continuation**.
5. Clicking Save separately stored **$250/contact**, advanced revision **4→5**, and used a different persisted operation receipt. Estimate count/ID stayed unchanged. Explicit linking then advanced it to revision 6.

Repeated as the delegated manager in Spanish: recovered original **$150** (1,000 ft² × $0.15), retained **$175** local inputs, continued without an automatic Save, then explicitly saved with a fresh receipt at revision **5→6**. Concurrent request linking advanced that same estimate to revision 7.

The discarded-response shim is loopback-only, activates only with `?qaTransport=lost-response`, awaits actual `savePrivate` success and throws once at the browser transport boundary. No offline inference, mocked persistence or deployment-code injection was used. The old defect and fixed path were exercised on the same owner record; the development refresh required repeating the $200 save, which created only another draft revision, not another estimate.

### Record integrity

| Tracked table | Before | After |
|---|---:|---:|
| smartEstimates | 4 | **7** |
| clientRequests | 10 | **13** |
| smartEstimateRevisions | 0 | **1** |
| clientRelationships | 5 | 5 |
| properties | 11 | 11 |
| walkthroughs | 2 | 2 |
| proposals | 5 | 5 |
| jobs | 16 | 16 |
| invoices | 6 | 6 |
| notifications | 12 | 12 |
| smartPricingProfiles | 0 | 0 |
| serviceAgreements | 3 | 3 |

All pre-existing rows in these tables were unchanged in normalized JSON comparisons; none disappeared. Authentication sessions are outside these business counts. Existing QA users/roles were reused without permission or credential changes. No delivery, payment or notification operation was invoked, and side-effect suppression remained enabled.

Intentional records retained for founder review:

| Purpose | Estimate ID | Request ID | Final base |
|---|---|---|---:|
| Owner blank/recovery/link | `z1785qs0azre3b7rqvka77c4bd8mhvvx` | `kn7296hja47pj1q69dy7kx601n8mgaj7` | $250 |
| Partial/manager/conflict/link | `z1701186kc03kxnz1b1c3gxggn8mgy4e` | `kn7dq1z6hm8gx6vq27qgtew69h8mh94x` | $175 |
| Phase 01A compatibility | `z176jh4we700x8qy0hnntakmf58mhtkx` | `kn7bma1v1ath45efvzb5kj7fch8mgzz9` | $125 |

The single approval revision is `yx75p79f1gcgenzcxz6zydzg1x8mhs9z`. Each new request has exactly one estimate. Records have QA 01B names and existing synthetic fixture contact emails. No cleanup/deletion was performed.

### Full-shell mobile/localization evidence

Actual authenticated **desktop browser emulation** covered **375×812 English**, **390×844 Spanish**, **390×500 reduced height**, and **1280×900 desktop**. Save, recovery/continuation, archive/restore, request linking and canonical resume were reachable by scrolling/focus. Checked page scroll width equaled client width; introduced inputs and Save actions measured at least 44 CSS px. Long continuation labels wrapped inside their buttons.

| Evidence | Capture |
|---|---|
| Archived partial draft | [375px English](evidence/sales-phase01b/authenticated-qa/owner-archive-375-en.jpg) |
| Defect before correction | [Missing continuation](evidence/sales-phase01b/authenticated-qa/recovered-missing-continue-375-en.jpg) |
| Fixed recovery action / intentional new Save | [English continuation](evidence/sales-phase01b/authenticated-qa/owner-recovered-continue-375-en.jpg), [saved $250/contact](evidence/sales-phase01b/authenticated-qa/owner-fresh-save-250-375-en.jpg) |
| Canonical original review | [Original $200](evidence/sales-phase01b/authenticated-qa/owner-canonical-200-desktop.jpg) |
| Occupied-request conflict | [375px English](evidence/sales-phase01b/authenticated-qa/owner-occupied-request-375-en.jpg) |
| Spanish manager recovery / reduced height | [390px recovery](evidence/sales-phase01b/authenticated-qa/manager-recovered-continue-390-es.jpg), [390×500 unsaved work](evidence/sales-phase01b/authenticated-qa/manager-unsaved-reduced-height-es.jpg) |
| Manager identity and linked worksheet | [Desktop Spanish](evidence/sales-phase01b/authenticated-qa/manager-linked-desktop-es.jpg) |
| Phase 01A canonical approval | [Desktop](evidence/sales-phase01b/authenticated-qa/phase01a-canonical-approved-desktop.jpg) |

Physical mobile devices/software keyboards, 200% browser zoom and native popup retention in a conventional browser remain unverified. The in-app browser's previous new-tab limitation was handled by explicitly opening the observed canonical URL in another authenticated tab; no native-popup pass is claimed. Existing QA DEV badge overlap with bottom-navigation labels remains a QA-shell limitation. The manager fixture has additional delegated capabilities; a strictly sales-only variant was not created or modified in QA and remains covered locally.

[Sanitized validation evidence](evidence/sales-phase01b/authenticated-qa/validation.json) includes deployment/schema/function/index checks, counts, record IDs, operation-receipt comparisons, denials and limitations. [Executed transport source](evidence/sales-phase01b/authenticated-qa/transport-source.txt) contains no credentials. Raw baseline documents and authentication tokens are not committed.

### Final verification and recommendation

The correction passed **68 focused tests / 3 suites**, including StaffAuthApp, Phase 01A and EN/ES recovery tests. Added coverage proves no automatic Save, a fresh operation key/revision, retained local price/contact, refusal to continue over a newer revision or archived/linked lifecycle, and order-independent saved-state comparison. Both typechecks, frontend production build/**24 public prerenders**, and diff whitespace checks passed. Existing non-fatal chunk-size warning remains.

The exact final-head GitHub Actions run and complete-suite result are recorded in the PR verification summary. Authenticated checks pass after the correction; **ready for founder merge approval once final-head CI is green**. Keep PR #388 draft and unmerged until authorized. No production deployment, remote configuration change, fixture reset/reseed, new proposal, historical-record mutation or Phase 02 implementation occurred. The local frontend server was stopped after QA.

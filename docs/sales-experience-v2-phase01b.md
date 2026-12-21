# Sales Experience V2 Phase 01B — Persistent estimate drafts

Baseline: `origin/main` **f66b18417d18236e5715412890d7fe8bfef3fd54**. Isolated branch: `codex/sales-experience-v2-phase01b`. The founder's other checkouts, generated-file modification and untracked artifacts were preserved.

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

**No QA or production deployment has been performed.** Deploy only after separate founder authorization. Backend/schema/indexes must be deployed before serving the new frontend; wait for both added indexes to be usable. No seed/reset/backfill or environment change is required. Existing release controls remain unchanged. The draft branch has the repository-conventional automatic Vercel deployment opt-out.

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

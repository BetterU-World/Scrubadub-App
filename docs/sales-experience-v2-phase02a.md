# Sales Experience V2 — Phase 02A implementation

## Focused Sharp deployment correction

The first QA push failed before activation because this isolated worktree borrowed the parent checkout's `node_modules`. Convex 1.31.7's external-package resolver only registers packages under the project-local `node_modules`; it therefore bundled Sharp's JavaScript loader instead of declaring a server-installed native dependency. Windows could load the parent-installed Sharp, but that bundle could not load a Linux ARM64 binding. Sharp 0.35.5, its default import, `externalPackages: ["sharp"]`, and the lockfile's Linux ARM64 Sharp/libvips optional packages were already correct.

Correction: install the unchanged lockfile with `npm ci --include=optional` inside the worktree. A small `check:convex-native` preflight now guards the standard backend build/dev scripts against a missing project-local Sharp installation or a lockfile version mismatch. No dependency version, image validation, permission, runtime variable or image-processing implementation changed. Direct CLI invocations must also run this preflight.

Focused verification: the guard rejected the original borrowed-installation layout, then passed after the local install. Convex's actual `--debug-bundle-path` build explicitly skipped pushing and produced `nodeDependencies: [{name: "sharp", version: "0.35.5"}]`, retained the bare Sharp import and excluded its bundled loader. A real Windows-native module-load/encode check and all six existing image normalization tests passed. Final-head CI and the single controlled QA attempt are recorded in the PR verification summary; local checks do not claim Linux ARM64 runtime execution.

This follows [Convex's external-package guidance](https://docs.convex.dev/functions/bundling#external-packages): native packages are installed on the server at the locally installed version. [Sharp's installation guidance](https://sharp.pixelplumbing.com/install/) explains platform-specific optional binaries. The full lockfile was retained; no foreign-platform binary was copied from Windows into a deployment bundle.

The subsequent lean authenticated check exposed one frontend-only defect: the global public-site classifier did not reserve `/walkthroughs`, so standalone start/resume paths never reached their existing staff routes. The fix adds that single reserved prefix. Owner and delegated-sales-manager start/resume app-shell regressions plus the workspace tests passed (55 tests). No backend function changed and no second backend deployment is required; the PR summary records deployed backend revision, final frontend head, final-head CI and the four lean outcomes.

## Review status and boundaries

Implemented on `codex/sales-experience-v2-phase02a`, isolated from the founder checkout, based on freshly fetched main `62bce24bde70c6e2e4c4a50116310a59fd1c740e` (Phase 01B merged). This is a **draft implementation for founder review and authenticated QA authorization**. It is not a production release or a claim that the full Phase 02 sprint is complete.

No Convex deployment, environment modification, fixture reset, seed, production mutation, notification, payment, proposal delivery, or merge was performed. The branch's Vercel automatic deployment is disabled in the established branch configuration. Founder changes in the original checkout remain untouched.

The draft PR's verification section records the exact final head and GitHub Actions run, after the commit exists. This report travels with that implementation; final CI evidence is updated in the PR body without a documentation-only commit cycle.

## Implemented experience

- One reusable estimating workspace powers Quick Estimate, saved estimates, request-header estimating, request walkthrough resume/edit, and standalone `/walkthroughs/start` and `/walkthroughs/:walkthroughId`. Existing estimate/request URLs remain valid. Dashboard Sales and Requests entry controls expose Quick Estimate, Start walkthrough and Saved work.
- The calculator opens immediately without a customer, request, saved profile or walkthrough. Flat, area, rooms and labor retain all entered facts and rates when switching strategies. Optional service category, bedrooms, bathrooms and cleanable area remain available independently of strategy. Explicit cleaner-count × visit-minutes conversion writes canonical total labor minutes once; the existing pricing engine remains authoritative.
- Service category, quote basis (`one_time`, `per_service`, `monthly`) and frequency are separate. Frequency never multiplies the price. Per-service work remains private and is blocked from automatic recurring proposal conversion. Base-only pricing and excluded add-ons are explicit.
- Walkthrough-first work can save meaningful observations without creating an empty estimate. Blank/partial estimate Save remains supported. Merely opening a section creates nothing. Observation notes, rooms, labor recommendations and shared structured property-intelligence definitions progressively enrich the same work.
- Customer/prospect/address and canonical client/property references are optional. Existing client/location selectors retain server validation. Explicit canonical creation opens the existing forms in another tab with bounded suggestions from entered values; submission remains explicit and server-authorized. No placeholder name/email or automatic client invitation is introduced.
- Saved work separates estimate-backed work from standalone walkthroughs and deduplicates associated records. Rows show identity/title, pricing basis when present, association/archive state, walkthrough status and update time. Pagination remains bounded; a walkthrough page may be sparse after associated rows are filtered, with Load more retained.
- Proposal-ready scope is an explicit confirmation; editing the scope clears that confirmation. Internal risk/access/staffing notes and photos are not silently copied into customer-facing proposal scope.

## Canonical ownership, Save and concurrency

`smartEstimates` owns quote assumptions, manual rates/override/profile reference and optional service context. `walkthroughs` owns observations, rooms, notes and historical URL references. `properties` owns canonical location facts and bedroom inventory. `clientRequests` remains an explicitly created or selected request. Existing approved estimate revisions and issued proposal documents remain immutable.

The `saveWork` mutation validates the entire submitted operation before transaction commit. It writes only the selected canonical estimate/walkthrough. Dirty estimate and walkthrough changes share one transaction and one operation key. There is no client-side chain that can leave a half-saved pair. Explicit Save can create one estimate, one meaningful walkthrough, or both; it does not implicitly create clients, properties, requests, appointments, proposals, jobs or invoices.

Explicit attachment of two existing saved records requires reviewed revisions for both. Implicit attachment is rejected, an occupied walkthrough cannot gain a second estimate, and mismatched client/property/request contexts are rejected. Explicit request association preserves the estimate ID, validates target occupancy and real customer identity, and transactionally rolls back invalid context. Final review additionally closed the private-estimate/request-bound-walkthrough edge case: supplying a request selector or attaching such a walkthrough cannot implicitly reparent the estimate. Association must happen first; regression coverage proves denied attempts leave counts unchanged and the subsequently associated/attached pair reopens correctly by estimate ID. Existing Phase 01A customer-bound Save remains available through the same canonical backend contracts.

Every existing-record workspace write requires the reviewed estimate draft revision and walkthrough edit revision. Walkthrough update, complete, archive, scheduling/cancellation through update, proposal creation and existing estimate association also advance or enforce the walkthrough revision. Historical rows without a revision are interpreted as revision zero; their first compatible legacy edit initializes the guard. Subsequent old-path writes cannot omit the now-present revision. The retained appointment/legacy form captures revision, context and property baseline when opened; reactive query updates do not rebase old form contents onto a new revision. Its DOM regression publishes a concurrent revision and verifies Save still submits the original reviewed revision. Replacement cannot select an occupied walkthrough.

Property fact adoption into a quote is explicit per field; changing quantity never copies a rate or recalculates frequency. Disagreements between property and observed facts stay visible. Canonical correction is a separate `canManageClients` action with a server-checked address/area/baths baseline. It does not change bedroom inventory, quote inputs, prior approvals or issued documents. The existing linked-property correction path also checks its server baseline.

## Lost-response behavior and evidence

Creation receipts are indexed by company and derived from the verified actor plus operation key. Retrying a committed operation discovers the canonical ID before attempting another insert. Updates use operation receipts and reviewed revisions. A later canonical change produces conflict or disables continuation; it is never silently adopted as the user's new editing baseline.

The editor retains entered values after an unconfirmed response. Retry keeps the original key even after the visible calculation/contact changes. A recovered result displays a focused notice, a separate canonical-review link, explicit replacement, and (only for the exact originally committed revision pair) explicit continuation. Continuing retains local edits, clears the old key and requires another intentional Save with a fresh key. Pending attachment retries retain the selected target and originally reviewed target revision.

Backend regression evidence uses the actual Convex mutation implementation in `convex-test`: Save $200, await transaction completion, discard its successful result at the test boundary, retry with $250 and revised contact using the original key, and assert the original $200 is unchanged, IDs/counts are unchanged, then Save $250 with a new key and reviewed revisions. Concurrent duplicate creation returns one saved and one recovered result with **one estimate, one walkthrough and zero requests**; the three pre-existing client relationships and properties remain unchanged. Failed combined writes and occupied/context conflicts compare business-record counts before/after to prove rollback. This is deterministic test evidence, **not authenticated deployed QA**.

## Sales-manager catalog correction

`queries/companyAddOns:forSales` requires a verified owner or manager with `canManageSalesAndCommercial`, derives the company from that session, enforces restrictions and returns a bounded active/nonarchived sales projection: ID, name, pricing method, price, unit label and selection version. It excludes configuration/internal metadata. Existing catalog configuration queries/mutations still require their original business-configuration capability. Strictly sales-only manager tests prove read succeeds and configuration fails. A local error boundary contains catalog query failures within the proposal picker, preserving the application shell; it does not turn an authorization error into broader access.

## Schema and API changes — not deployed

Exactly three additive indexes relative to the implementation base:

| Table | Index | Fields |
| --- | --- | --- |
| `smartEstimates` | `by_companyId_walkthroughId` | `companyId`, `walkthroughId` |
| `walkthroughs` | `by_companyId_creationReceipt` | `companyId`, `creationReceipt` |
| `walkthroughs` | `by_companyId_updatedAt` | `companyId`, `updatedAt` |

Optional schema additions: estimate `serviceContext` and `clientRelationshipId`; immutable approval revision `serviceContext`; walkthrough `editRevision`, creation/last-operation/association receipts and `archivedFromStatus`. The walkthrough category validator is shared with its unchanged seven accepted values. No table removal, required-field migration, historical rewrite or index removal is included.

New functions registered in the existing `mutations/smartEstimates` module: `getWork` (query), `listWork` (paginated query), `saveWork`, `archiveWork`, `associateWork`, `correctWorkProperty`; plus the sales catalog query above. Public functions validate arguments/returns, use existing SCRUB session authentication, tenant/capability checks, subscription restrictions and estimate preview/release gates. No generated API file was manually edited.

## Photo scope decision: focused Phase 02C is required

Integrated uploads are **not implemented in 02A**. This uses the founder's expressly permitted focused 02C split, not a claim that URL entry fulfills integrated photos.

Focused evidence: the existing walkthrough photo validator stores `{url, caption?, uploadedAt?}` without tenant-owned storage attachment identity or lifecycle. The shared `mutations/storage:generateUploadUrl` verifies staff/subscription but is not a per-walkthrough attachment authorization/commit protocol. `validateUpload` accepts client-declared metadata. Existing private resource delivery in `convex/http.ts` is a separate resource-specific authenticated/range protocol, not a drop-in walkthrough photo contract. Reusing a general stored URL as private photo retrieval would not provide the required per-walkthrough authorization, revocation and orphan lifecycle. A shared storage-policy retrofit would materially expand this increment's security scope.

02A preserves existing URL/caption editing and historical references. New URL references require HTTPS; historical URLs can remain unchanged while other observations are edited. No shared storage policy, historical file deletion, background cleanup or proposal publication behavior changed. The tests cover malformed new references and preservation of historical references, not upload authorization.

Focused 02C must deliver authenticated owner/sales-manager tenant-scoped image upload/retrieval, authoritative MIME/size checks, attachment ownership/finalization, cancellation/orphan lifecycle, captions/room placement, historical URL compatibility, mobile capture and explicit proposal/customer-visibility boundaries. Private retrieval must not expose general permanent public file URLs. Phase 02 is incomplete until this and durable add-ons ship.

## Validation and rendered evidence

Local checks: focused regressions passed; the pre-hardening complete-suite checkpoint was **340 passed suites / 3,914 passed tests**, with one pre-existing platform-dependent skipped suite/test; both Convex/frontend TypeScript checks and frontend-only production build passed. Final association and legacy-editor concurrency hardening passed three affected suites (33 tests). A repeat overlapping edits mixed loaded source revisions and is not final-head evidence; a clean frozen-head run is required before completion. The full final-head GitHub Actions outcome, including its exact test count, is recorded in the PR verification section. Build emits the existing large-chunk advisory. Expected authorization/transport-failure tests log diagnostic stderr while passing.

The initial full run found one existing proposal-provenance test invoking walkthrough Update without its now-required revision. Its caller was corrected to pass the current stored revision; assertions were preserved. Related legacy walkthrough/estimate tests likewise supply reviewed revisions. There was no timeout increase, skipped failing regression, or weakened production authorization.

Rendered checks use `node scripts/estimating-workspace-visual.mjs` at loopback port 5188, actual workspace components and actual `AppLayout`/navigation, with explicitly mocked auth/query/mutation persistence and a visible fixture banner. The fixture blocks live-backend connections. It is reproducible source, not an authenticated application session. Quick entry, manual calculation, standalone observation-first Save/discovery and retained-value recovery/fresh Save were exercised through the UI.

| Check | Observation |
| --- | --- |
| 1280×900 desktop EN | Immediate calculator, shared shell, sticky summary/Save, entry controls and observations rendered |
| 375×812 mobile EN | No horizontal overflow; CSS client/scroll width both 360px after scrollbar; 44px Save above bottom navigation |
| 390×844 mobile ES | Localized layout and retained values; no horizontal overflow (client/scroll both 375px after scrollbar) |
| 390×500 reduced height / keyboard focus | Textarea reached with keyboard focus; mobile action region becomes static rather than covering the editor; content scrolls |
| Recovery EN desktop / ES mobile | Notice receives `status` focus, retains $250, wraps review/continue buttons and disables Save until explicit continuation |
| 200% browser zoom | Not verified: available IAB control exposes viewport resizing, not an authoritative browser zoom control; no CSS zoom substituted |
| Physical device / virtual keyboard | Not verified; desktop browser viewport emulation and DOM keyboard focus only |
| Authenticated persistence / deployed index usability | Not performed; requires separate founder QA deployment authorization |

Screenshots below are actual rendered implemented components, with mocked session/data as described:

- [Sales entry demonstration](evidence/sales-phase02a/sales-entry-1280-en.png)
- [Quick calculator — desktop EN](evidence/sales-phase02a/quick-flat-1280-en.png)
- [Quick calculator — 375 EN](evidence/sales-phase02a/quick-flat-375-en.png)
- [Quick calculator — 390 ES](evidence/sales-phase02a/quick-flat-390-es.png)
- [Standalone observations — desktop EN](evidence/sales-phase02a/walkthrough-observations-1280-en.png)
- [Standalone discovery](evidence/sales-phase02a/saved-walkthrough-discovery-1280-en.png)
- [Reduced-height focus](evidence/sales-phase02a/walkthrough-short-height-focus-390-en.png)
- [Recovered local $250 — desktop EN](evidence/sales-phase02a/recovery-retains-250-1280-en.png)
- [Recovered local $250 — 390 ES](evidence/sales-phase02a/recovery-retains-250-390-es.png)

## QA prerequisites and founder smoke test

First obtain founder authorization for this exact backend/frontend revision and the three indexes. Before any future deployment, reconfirm `majestic-turtle-198` (never production `canny-spider-91`), current shared-deployment use, `SCRUB_QA_ENABLED=true`, `SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS=true`, `APP_URL=http://localhost:5173`, existing estimate release/preview access and preserved QA persona/record baselines. Inspect the actual deployment diff and stop for additional schema/configuration requirements. This report does not grant environment changes or deployment permission.

After separately authorized QA deployment and verification of the indexes/functions:

1. Owner and strictly sales-only manager: Dashboard Sales / Requests → Quick Estimate; save blank/partial, then use each pricing strategy, preserve generic facts/rates and check cleaner×visit labor conversion.
2. Start walkthrough without customer/request. Add meaningful scope/room/intelligence observations, save, reload and discover under Walkthroughs. Confirm no empty estimate, request or canonical client/property was invented. Add pricing later and retain the same walkthrough; estimate-backed work appears once under Estimates.
3. Existing estimate: add observations, save once and retain the estimate ID. Edit both entities concurrently in another session to verify conflict and no partial write. Check archive/restore and legacy appointment scheduling/status behavior.
4. Select real QA canonical context or retain prospect/address only. Open explicit canonical forms with prefilled suggestions, without submitting unwanted records. Explicitly attach compatible saved work and link an existing/new QA request. Reject occupied request/walkthrough, foreign tenant, mismatched property/client and stale property correction without count changes.
5. Use a deterministic browser/test-transport boundary that awaits server commit then discards its successful result. Save $200, revise to $250/contact, retry the original key. Verify canonical $200 and counts, focused recovery notice and retained local $250. Explicitly continue, intentionally Save with a fresh operation, verify same ID/revision progression. Also reject continuation if another actor changed canonical work after the recovered commit. Do not infer a commit from arbitrary offline timing.
6. Existing one-time/monthly estimate approval/application: preserve proposal revision protections, unsaved proposal warning, immutable approved/issued snapshots, independent add-on lines and no send. Per-service conversion stays blocked pending 02B.
7. Sales manager reads proposal catalog but cannot configure it; unauthorized/restricted/release-disabled actors cannot save. Simulate catalog read failure and confirm local containment. Repeat EN/ES at 375/390, short height, real 200% zoom and a real mobile keyboard if available. Log small intentional QA record deltas and no external side effects.

## Rollout, rollback and remaining scope

No rollout is authorized by this PR. Future release should publish compatible backend/schema/indexes first, verify index readiness and gates, then the matching frontend. Preserve data and receipts; do not reseed/backfill. Inspect and preserve any incompatible/ambiguous historical associations rather than auto-repairing them.

If rollback is necessary after future use, disable authoring with the established release process and revert the frontend while retaining compatible optional fields/indexes and canonical records. Do not deploy an older restrictive schema over newly populated optional fields or delete new drafts/receipts. Older revision-unaware clients may be unable to edit revisioned walkthroughs; use the compatible backend/frontend pair. Snapshot/history restoration is not a pricing migration.

**02B remains required, not started:** durable estimate add-on selections/quantities, rate/minimum/time semantics, first-service versus subsequent-service behavior, immutable approval snapshots, deterministic proposal transfer/reconciliation and duplicate-billing/execution protection. **02C remains required:** the focused integrated private-photo contract above. No inert add-on/upload controls imply these features are complete.

Recommendation: **ready for founder implementation review and authenticated QA authorization once final-head CI is green; hold merge/release pending that QA.** The final draft PR body records the actual CI run and exact reviewed head. Full Phase 02 is not complete.

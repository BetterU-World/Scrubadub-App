# SEV2-01A/B — checklist definitions, library and execution

SEV2-02A follow-up: [property standards and creation-time snapshots](service-execution-v2-property-standards-snapshots.md) records the new backend contracts, complete creation-path matrix, transfer/refresh limits and SEV2-02B starting point. The transitional SEV2-01B behavior below remains the historical implementation record and legacy-job path.

Base: remote main `49785b934c3ccf7eeb5cf7d4ae10b27a60db9c43`.

## SEV2-01A boundary

SEV2-01A introduced an additive configuration API. At that stage nothing read the new definitions during execution. SEV2-01B adds the transitional integration documented below; `forms` / `formItems` remain canonical execution storage. There are still no property bindings, creation-time job snapshots, recurrence or billing changes, or mandatory backfill.

## Storage and identity

- `checklistDefinitions`: company-owned identity, current name/purpose/applicability, active/archive state, current revision ID, actors/timestamps, optional starter and independent-copy provenance.
- `checklistRevisions`: immutable full content, company/definition IDs, revision number, parent revision ID, creation actor/time. Name, purpose and applicability are frozen alongside sections/tasks; the definition mirrors their current values.
- Section/task UUID keys are server generated. Arrays define ordering; there is no second numeric ordering field. Duplicate labels are legal. Existing task keys may move between sections. Existing keys must appear in the expected parent revision, with the correct element kind. Deleted keys cannot be recycled in subsequent revisions.
- Independent copies get new definition, section and task identities, retaining the exact source definition/revision pair. Only same-company provenance is supported here. Partner transfer is a later explicit operational boundary.
- No update, replace or deletion API exists for historical revisions. Identity and first revision are inserted transactionally; the temporarily null current pointer is never an accepted external input. Reads verify pointer ownership. Publication inserts a new revision and atomically advances the pointer.

## Public API

All functions require a verified staff session plus owner authority or manager `canManageBusinessConfiguration`. Optional `userId` is checked against the session, never trusted. Clients, workers, affiliates and other managers are denied configuration reads and writes. Create/publish/duplicate/restore/activation use the existing operational-configuration subscription gate; archive follows the existing catalog archive convention.

`queries/checklistDefinitions`:

| Function | Contract |
|---|---|
| `list` | `paginationOpts`, optional `state`; indexed tenant list of identities, without revision bodies. Omitted state includes both active and archived for configuration history. Selection callers must explicitly request active definitions. |
| `get` | `definitionId` → definition plus current revision; archived definitions remain readable. |
| `getRevision` | `definitionId`, `revisionId` → authorized immutable revision. |
| `listRevisions` | `definitionId`, `paginationOpts` → newest-first revision metadata; retrieve bodies individually. |
| `listStarters` | Available starter keys, versions and unactivated content. |

`mutations/checklistDefinitions`:

| Function | Contract |
|---|---|
| `create` | Complete `content`; all new element keys are `null`. Returns `{definitionId, revisionId}`. |
| `publishRevision` | `definitionId`, mandatory `expectedRevisionId`, complete replacement `content`; existing keys retained, new keys `null`. Rejects archived/stale edits, unknown keys and malformed content. Returns new revision reference. |
| `duplicate` | `sourceDefinitionId`, explicit `sourceRevisionId`, `name`; accepts authorized current or historical content, including archived sources. New active copy; no mutation of source. |
| `archive` / `restore` | `definitionId`; idempotent state changes, attributed/audited, preserving current and historical revisions. |
| `activateStarter` | `starterKey`; indexed transactional company/key lookup and insert. Returns existing current revision on retries. Does not overwrite edits, upgrade starter versions, or restore an archived copy. Restore is explicit. |

Publication is optimistic concurrency control: two publishes using the same parent cannot both succeed. After a timeout, retrieve current state rather than blindly replacing its content. Activation uses a company/starter index read inside the insertion transaction, so Convex OCC protects repeated/concurrent activation. Copies do not reserve the source's starter activation slot.

## Content contract and limits

`content` contains `name`, `purpose`, `applicability`, ordered `sections` and ordered `tasks`.

- Purpose: `execution`, `inspection`, `add_on`. The latter two reserve reusable definition semantics only; neither inspection nor add-on integration is implemented.
- Applicability: nonempty unique existing `jobTypes` and `propertyTypes`, plus optional lowercase variant key (1–80 characters, letters/numbers/underscore/hyphen, beginning with a letter). No job-type union expansion.
- Task: `key`, `label`, optional `instructions`, `completionRequired`, `photoRequired`, `notesAllowed`. Policies are stored only; SEV2-01B must implement their rendering/enforcement. Optional completion and required photos are independent policies; future submission validation must honor each explicitly.
- 1–200 nonempty sections, at most 2,000 tasks total, labels/name 1–200 trimmed characters, instructions at most 4,000 trimmed characters.
- Input and normalized content each limited to 512 KiB of UTF-8 JSON, leaving headroom below Convex's document limit. The combined size cap can be reached before the element count; no silent truncation.
- Definition list pages: 1–100. Revision metadata pages: 1–10 because reading revisions also reads their bounded content. No unbounded scans.

These limits permit large commercial/STR definitions (including 1,000-task tests) while bounding single-document and mutation costs. Empty draft content should live in the future builder until it can be published as a valid revision.

## Available starters

Version 1 exposes only accurate existing families from `lib/constants.ts`:

- `commercial-office-existing`: existing office checklist, standard commercial/office applicability.
- `move-in-out-existing`: existing move-in/out checklist, residential/vacation-rental applicability.
- `post-construction-existing`: existing post-construction checklist.

These are explicitly named existing SCRUB checklists, not a professionally reviewed twelve-category library. The generic guest-oriented checklist is not relabeled into unsupported residential/STR variants. Existing constants, maintenance fallback, property-condition filtering and `getFormTemplate` are unchanged. Starter photo-documentation text remains text, with `photoRequired: false`, matching current semantics.

## Validation and next package

Focused tests cover the configuration permission matrix, session enforcement, ownership/provenance, immutable history, identity changes, stale/competing publication, archived reads, concurrent starter activation, size validation and unchanged stored execution data. Existing execution/assignment/Fast Mode/recurrence regressions are separate compatibility gates.

Generated contracts were produced locally by the installed Convex CLI. Its offline legacy path (`npm exec convex -- codegen --system-udfs --typecheck disable`) regenerates the base contracts. The CLI's official `componentApiDTS` / `componentApiJs` templates were then invoked offline for the verified empty component configuration, preserving the existing `components` export. The resulting committed generated diff only adds the new module references. No generated content was hand-authored and no backend push/deployment was performed. Normal authorized Convex codegen can regenerate these contracts in later packages. Use `npm run typecheck`, focused Vitest tests, `npm run build:frontend`, and `git diff --check`; the root `build` script deploys and must not be used for local validation.

## SEV2-01B — library and reusable editor

Base: merged PR #366, remote main `4e8a37c8bb33ff3d8bed72a74de69b04b1989c74`.

The founder deferred the exhaustive specialized library. Existing general, commercial/office, maintenance, move-in/out and post-construction families are available as starting points; task content in `constants.ts` is unchanged. General cleaning is accurately described as a shared family rather than relabeled residential/STR variants. Existing companies need no setup. New general and maintenance starter keys are version 1; commercial and move-in/out starters are version 2 to reflect broader existing service applicability. Already activated copies are never overwritten or automatically upgraded.

`/owner/settings/checklists` is linked from existing owner settings and delegated-manager company tools. The library distinguishes company checklists, SCRUB starting points, defaults and archives. Company lists use the existing paginated API, newest first. Starter-copy lookup is indexed per available starter, so customizing an already activated starter opens the existing copy even when it is outside a loaded library page. Archived copies require explicit restoration. Preview is read-only; editing, duplication, archive/restore and default selection have explicit actions.

`components/checklists/ChecklistEditor.tsx` is the reusable section/task editor. Its pure draft model separates client-only React identities from server keys: new server keys remain null; existing keys survive rename, reorder and task movement. New tasks default to required completion, optional photos and allowed notes. Instructions and independent task policies are secondary disclosure controls. Accessible up/down buttons are available; no drag/drop dependency. Long task labels use textareas; task rows use content visibility for large lists. Empty sections may exist in drafts but cannot be published.

Saving publishes a complete revision with the editor's original expected parent. Reactive updates never replace the draft or advance its expected parent. Validation/conflict errors preserve the draft. The user can retain it, or explicitly cancel/reopen to retrieve the latest version; no automatic merge. Saves use an immediate in-flight guard. Cancel/removal actions require confirmation for meaningful changes; browser unload and ordinary same-tab links also warn before discarding. User-authored content is never automatically translated. New UI strings support English and Spanish.

## Company-default binding contract

`checklistDefaults` stores one explicit `(companyId, jobType, propertyType) → definitionId` binding, with attribution/time and an index matching that key. No name, last-edit or variant inference occurs.

- `mutations/checklistDefinitions.setDefault`: existing verified configuration permission/subscription gate; active execution purpose, tenant and applicability validation. Passing null deletes only the binding and returns to SCRUB selection. Definitions/revisions are never deleted.
- `queries/checklistDefinitions.listDefaults`: bounded to the 24 current contexts, with current name and `valid`, `archived`, `incompatible` or `unavailable` status. Invalid bindings remain visible for repair, and execution safely falls back.
- `queries/checklistDefinitions.starterCopies`: bounded indexed activation lookup for the current starter catalog.
- Bindings reference identities, not revisions: new forms use the current valid published revision. Publication can make applicability incompatible; the UI explains fallback instead of selecting an unrelated definition.
- Inspection/add-on definitions cannot be full execution defaults. They are not exposed as operational checklist choices in this library. Add-on applicability remains a SEV2-04 refinement.

## Transitional execution materialization

`ensureJobExecutionForm` remains the only form materializer. If a form already exists, it returns it (with existing rework status handling) and never re-resolves requirements.

For a new, non-shared job with a same-company property, it resolves the exact binding, validates current definition/revision ownership and applicability, and copies the content into canonical `formItems`. `forms.definitionId` / `definitionRevisionId` retain provenance. Optional item fields freeze `sectionKey`, `taskKey`, instructions, completion/photo policies and note policy. Labels and ordering remain copied item data. Duplicate section labels are grouped and confirmed by stable key, not merged by text.

No valid binding means the unchanged `getFormTemplate(job.type, property?.type)` fallback and existing property-condition filtering. All legacy items retain required completion, optional photos and allowed notes. Existing form data is never backfilled or reinterpreted from current templates.

General starter property-condition sections carry an optional `propertyConditionCheck` marker. Materialization filters them using the existing frozen job requirement. The editor carries this marker across renames, moves and independent copies; validation preserves a parent's marker if an older editor omits it. It is not reconstructed from historical item labels.

**This is not the final job-creation snapshot boundary.** A scheduled job without a form still resolves its requirements at first form creation. Editing a default can affect such future materialization. Once materialized, requirements are frozen through edits, archival and rework. Property-specific binding, creation-time snapshots and explicit refresh are SEV2-02.

Shared jobs and jobs without a property intentionally retain their established fallback rather than reading another tenant's definitions or inferring scope from property snapshots/accounts. This includes the previously identified shared-commercial fallback limitation; SEV2-02 must address it through an explicit operational transfer contract. Owner self-execution behavior is unchanged.

## Worker policies and Fast Mode

Cleaning and maintenance pages reuse the existing execution UI. Instructions, optional-completion indicators and task-bound photo evidence are additions, with historical notes/photos retained. Task photos use the existing resource-bound attachment issuance/consumption policy. Workers access materialized items through existing job authorization, never configuration queries.

`submitJobExecution` is still the ordinary submission transaction used by forms.submit/jobs.completeJob. It requires every mandatory completion (legacy items default mandatory) and every independently required task photo, including photo-required tasks whose completion is optional. A form-level photo cannot satisfy a task-specific requirement. Required storage must still exist. Inventory, performers, final submission authority and subscription/shared-work guards remain in place. `updateItem` rejects new note writes when notesAllowed is false; existing notes remain readable.

Fast Mode remains available under the existing cleaner eligibility rules. Section confirmation marks pending tasks complete with the same actor/time/method semantics and never creates photos. For custom forms the request includes `sectionKey`, using a new index. The return shape is unchanged. Legacy text-only requests retain the old path; custom text-only requests receive a refresh error rather than accidentally confirming duplicate-named sections. Custom sections support up to the definition's 2,000-task bound; the legacy 1,000-task bound is unchanged. Required-photo feedback remains visible after confirmation; ordinary submission cannot bypass it. Optional completion does not block submission.

## Validation and SEV2-02 handoff

Focused backend tests cover exact/default/fallback selection, invalid/foreign/archive/purpose rejection, current revisions, frozen materialization and rework, duplicate section identities, real bound/deleted photo evidence, independent optional policies, note restrictions, inventory/authority and mixed Fast Mode sections. The existing foundation permission matrix includes the new configuration APIs. Frontend tests cover editing identities, moves, copy keys, validation/conflict recovery, unsaved cancellation, duplicate saves, localized policy presentation and worker blockers.

`node scripts/verify-checklist-library.mjs` runs actual library/editor/worker components in local Chrome against synthetic Convex/auth fixtures, with all nonlocal requests blocked. It captures English/Spanish desktop/mobile library, starters, editor, advanced settings, defaults and Fast Mode screens under `artifacts/sev2-01b-browser`, and records pagination/customize/save/conflict/discard/default/Fast Mode checks. This is browser/UI validation, not a live deployed-backend test; backend behavior is exercised separately with convex-test.

SEV2-02 should start at `checklistDefaultResolution.ts` and `ensureJobExecutionForm`: introduce independent property service bindings, the approved creation-time snapshot resolver across the existing creation-path matrix, and explicit eligible-unstarted refresh. Preserve the new materialized fields/keys/provenance and all legacy forms. Resolve shared/propertyless scope deliberately. Keep owner self-execution policy explicit. No creation-time snapshot, bulk refresh, reference photos, add-on execution, recurrence, periodic scheduling, exceptions or structured inspections were implemented in SEV2-01B.

## PR #367 focused review follow-up

The original picker derived candidates from loaded library pages, and stale-edit feedback required cancel/reopen. Both were confirmed at `5f46a741293a9996998b887b16de1bbcd945bcbc` and addressed without changing execution or publication rules.

- `defaultCandidates` is an independent configuration query. It authenticates the same owner/delegated-manager capability, indexes company + active execution purpose, searches names using a tenant-filtered search index, and filters applicability server-side before returning only ID/name summaries. Each request reads at most 50 definitions. Cursors traverse all matches, including sparse/empty applicable batches; there is no fixed top-N truncation. The picker has debounced name search and its own pagination, never loads unrelated library pages, and retains the current selection while searching. `setDefault` remains the authoritative tenant/applicability/archive validator. Convex builds the added name-search index for existing definitions; no document backfill is required.
- An editing session captures its initial content and expected revision together. Reactive publications never replace the draft or change that parent. A newer saved version can be inspected read-only, including applicability and policies, while the draft remains intact. Loading it requires an explicit discard confirmation; only that confirmation resets the editor and expected parent together. Cancelling inspection or reload retains the draft. A subsequent publication still receives the normal stale-parent check. Archived/non-execution records cannot be reloaded into the execution editor. No automatic merging or forced publication is introduced.
- English/Spanish UI, focused cross-page search/authorization/bounds tests, and editor tests cover cancelled/confirmed reload and the expected parent before/after recovery. The browser harness now verifies finding an older checklist before loading any extra library pages, plus latest inspection and cancelled/confirmed reload on desktop/mobile.

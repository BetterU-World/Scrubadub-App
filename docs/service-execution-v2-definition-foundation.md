# SEV2-01A — checklist definition foundation

Base: remote main `49785b934c3ccf7eeb5cf7d4ae10b27a60db9c43`.

## Boundaries

This is an additive configuration API. `forms` / `formItems` remain canonical execution storage. Nothing reads the new definitions during job creation, form initialization, submission, Fast Mode, rework, inspection, recurrence or billing. No company defaults, property bindings, execution snapshots, photo uploads or backfill are introduced.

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

SEV2-01B starts at this content/edit API and `checklistDefinitionValidation.ts`: build the library/editor, develop reviewed starter content, and integrate the approved minimal company-default selection and worker policy presentation/enforcement. Maintain stable keys and expected-parent publication. Property bindings and creation-path snapshots remain SEV2-02; never replace existing form items with edited definition content.

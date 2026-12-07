# SEV2-02A — property standards and creation-time snapshots

SEV2-02B user-facing completion: [property checklist experience and scheduled requirements](service-execution-v2-property-experience.md) records navigation, save-only activation, reset, individual job update, supporting contract extensions, permission boundaries and the SEV2-03 starting point. The original SEV2-02A contracts below remain the historical foundation record.

Baseline: remote main `bfe665b8bb438e8d90aa52e9337be7df7c4bf601`, merged PR #367 including its focused follow-up. Backend foundation only; no UI, migration, production data changes or deployment.

## Property binding, copies and resolution

`propertyChecklistBindings` stores the explicit indexed logical key `(companyId, propertyId, jobType)` pointing to a versioned checklist definition. `checklistDefinitions.scopePropertyId` distinguishes property copies; absence retains the company library. New scoped indexes/name-search filtering exclude property copies from company lists, archives and default candidates without loading them all or backfilling old records.

`propertyStandards.effective({sessionToken, userId?, propertyId, jobType})` returns effective content, source (`property`, `company`, `system`), effective definition/revision IDs or null and override definition ID or null (including invalid bindings). It verifies property ownership before resolving.

`propertyStandards.customize` takes the same arguments and creates an independent editable copy with fresh section/task identities, scoped/narrowed to that property type and service. Company sources retain exact source definition/revision provenance; system sources record a SHA-256 digest of the exact operational sections. Concurrent/repeated customization of a valid override opens the same current override rather than overwriting it. Inactive properties cannot create copies. Invalid/archived overrides may be replaced with a fresh effective fallback copy; old revisions remain intact.

Use existing `mutations.checklistDefinitions.publishRevision` with the reusable editor and expected parent. Property publications additionally require an owned active property, execution purpose and current property-type applicability. The client cannot change scope. Existing key, size, content and revision concurrency validation remains. There is no second builder/revision engine or task-level live inheritance.

`propertyStandards.reset` adds `expectedDefinitionId` to the property/service arguments. It deletes only the matching binding and audits attribution. A changed binding rejects; an already removed binding is a no-op. Definitions/revisions and job requirements remain intact. Unbound scoped definitions remain historical and outside the company library.

The common resolver in `lib/executionRequirements.ts` selects:

1. Valid active property/service override, matching tenant, property scope, execution purpose and definition/revision applicability.
2. Valid company default for the explicit existing service/property-type context.
3. Existing `getFormTemplate` system fallback.

Foreign, archived, incompatible and unavailable bindings safely fall through. Scoped property definitions cannot become company defaults. No names/variants infer bindings and no service types are added. Owned property identity supplies context; otherwise a verified same-tenant commercial account supplies explicit `commercial` context, without guessing the narrower office subtype. With neither, type remains unknown and the established generic fallback remains. Property-condition filtering uses the job's captured requirement (historical absence means true).

## Immutable capture and canonical materialization

`jobs.executionSnapshotId` points to an immutable `jobExecutionSnapshots` record with tenant/job identity, captured service/property type, resolution source, condition flag, time/actor where available and either an immutable same-tenant definition/revision reference or an `executionRequirementBodies` reference. System/transfer bodies contain only ordered operational sections/tasks, stable keys, wording, instructions, independent completion/photo policies, note policy and condition markers. SHA-256 content addressing deduplicates bodies within each tenant. New system-template content creates a different body; old captures never re-read static constants. Custom revision bodies are not copied into every scheduled job. System keys identify positions in a frozen body, not historical authored identities.

Capture occurs inside the insertion transaction, before creation returns. Ordinary capture retries retain the existing pointer. No snapshot/body update/delete endpoint exists. Commercial generation prepares selection/body once per context, then stores small per-job captures. Refresh history uses a linked prior-snapshot reference rather than an unbounded array on the job.

`ensureJobExecutionForm` remains the canonical materializer. Existing forms/items remain unchanged, with only the pre-existing rework reopening behavior. New forms on captured jobs consume captured revisions/bodies and condition flags, independent of subsequent edits, archives, resets or property changes. Existing `forms`/`formItems` retain ordered keys, wording, instructions, policies and provenance; `forms.executionSnapshotId` identifies the exact capture. Same-tenant custom forms also retain definition/revision IDs.

Rescheduling, reassignment and source edits never resnapshot. Other existing service/location metadata edits also leave captures unchanged; changing requirements needs explicit eligible refresh. SEV2-02B must communicate this frozen impact. Existing photos, notes, approvals, work and reworks are not regenerated or migrated.

Legacy jobs without captures retain the SEV2-01B first-form path and its established shared/propertyless fallback. There is no historical revision fabrication or implicit backfill. Explicit refresh of an eligible legacy future job can create its first capture now, with no previous snapshot.

## Production creation-path coverage

Targeted inventory found six production `insert("jobs", ...)` sites. Each invokes the common capture helper transactionally:

| Path | Insertion/context | Evidence / limits |
| --- | --- | --- |
| Manual creation | `jobs.create` → `createCanonicalJob`; owned property, selected existing service, existing condition resolver | Actual endpoint regression checks capture before any form exists |
| Quick creation | `jobs.createQuick` → same canonical helper; selected or newly validated property | Actual endpoint regression; contact, pricing and assignment logic unchanged |
| Accepted-proposal direct job | `jobs.create` validates proposal/request/property then canonical helper | Accepted-proposal propagation regression asserts capture; acceptance alone does not book |
| Client-request confirmation | `clientRequestScheduling.createJobFromClientRequest`; validated property or commercial account, confirmed service | Concurrent/replayed confirmation regression asserts capture; replay does not resnapshot |
| Accepted schedule proposal / one-time proposal through confirmation | Same scheduling helper, reached by `clientRequestScheduleProposals.accept` and confirmation | Existing scheduling/proposal/pricing regressions; no other insertion site |
| iCal automation / classified guest events / eligible later sync | Single calendar insertion helper; validated reservation property, existing automation service and condition rules | Actual owner classification regression asserts capture; existing classification/deduplication gates retained |
| Commercial recurring generation, including proposal-backed schedules | `generateCommercialJobsFromSchedule`; owned optional property or commercial account, existing standard service | Multi-date recurring propagation regression checks every job; existing 90-day window; preparation once per batch |
| Partner/shared copy | `partners.shareJob`, after existing owner/connection/subscription authorization | Actual share/acceptance/execution regressions; own-tenant immutable operational transfer |
| Red-flag maintenance follow-up | `redFlags.createMaintenanceJob`; flag's owned property, maintenance type | Actual endpoint regression; source acceptance and condition checks retained |
| Other supported executable services | Manual/quick/calendar paths above use actual maintenance/deep-clean/turnover/move-in-out/post-construction types | Existing taxonomy and system-family switch unchanged |
| QA fixture seeds (`qaFixturesInternal`) | Intentionally legacy | Development synthetic historical/completed/in-progress rows; not production creation coverage |
| Reschedule/reassignment/calendar edits/rework/commercial lifecycle updates | No new insertion/capture | Existing lifecycle compatibility; no implicit refresh |

No additional production job insertion sites exist in this baseline. Future insertion paths must call capture in their transaction. This does not claim creation-time capture for development historical fixture insertion.

## Shared/propertyless operational boundary

The existing owner-authorized share transaction conveys operational requirements regardless of `sharePackage`, whose existing package/evidence meaning is unchanged. Captured source requirements transfer into a receiving-tenant body with captured property type/condition context. The receiving snapshot has source `shared`, without source definition/revision IDs, private catalog name or applicability metadata. An internal `sharedSourceSnapshotId` preserves exact capture provenance when available; the configuration projection does not expose it. Existing sharing bridges identify originating jobs.

For a legacy source with a form, transfer copies actual ordered materialized requirements, including keys/policies, rather than a newly edited definition. It transfers no completion state, photos, worker notes, pricing or private catalog metadata. Empty or oversized legacy forms reject sharing for review, with no truncation. A legacy source without a form is resolved for the new copy only; the original remains legacy. Already captured shared work can be shared onward without reinterpreting its payload.

Receiving workers never query another company's library. Readback checks own-tenant job/snapshot/body relationships. Pending/rejected sharing guards, connections, assignment, subscription and accepted-work behavior after disconnect remain. Sender/recipient edits do not change transferred captures. Recipient refresh is ineligible: it cannot substitute recipient defaults for transferred scope. A future renegotiation/cross-company refresh feature would require a separate product agreement; it is not introduced here.

## Explicit future-job refresh

`jobRequirements.refresh({sessionToken, userId?, jobId, expectedSnapshotId, requestId})` returns a snapshot ID. It requires verified business-configuration **and** schedule-management capability (owner qualifies), tenant ownership and the existing operational-configuration subscription gate.

Eligibility is conservative: status scheduled/confirmed and date strictly later than today in the company's timezone. Same-day jobs do not qualify even with a later start time. Reject any arrival/start/completion/approval/cancellation/timer-stop timestamp, current pause/pause history, execution history, submitted/approved sequence, execution admission, nonzero rework count or inventory checklist. Reject existing forms (even empty), inspections or job-associated red flags. Recipient shared jobs and malformed bridges are ineligible.

The expected pointer must match (null for legacy). A per-job request ID (8–100 ASCII letters/digits/underscore/hyphen) makes retries idempotent. Replaying the same request/expected-parent pair returns its original result without writing, even if execution has since started; reusing that key with another parent rejects. Different stale requests reject. A successful transaction writes immutable snapshot/body/audit records and updates only the job snapshot pointer, preserving prior provenance. It changes no pricing, assignment, schedules or unrelated metadata.

Refresh resolves current checklist selection for current job service/location while retaining the job's already recorded property-condition requirement. It is not an implicit adoption of changed company/property condition settings. All eligibility checks, reads and writes run in the mutation transaction; execution initialization reads the same job pointer and form index. OCC serializes races: initialization materializes the refreshed capture, or refresh sees activity/form and rejects. No manual lock, automatic refresh, unbounded bulk update or evidence deletion.

`jobRequirements.get({sessionToken, userId?, jobId})` is a configuration-only own-job read of current frozen sections, source/time, condition flag, same-tenant revision provenance, snapshot and previous-snapshot IDs. Null means a legacy job. It accepts no arbitrary snapshot/body ID and cannot traverse another tenant. Workers use existing authorized forms/items.

## Security, storage and compatibility review

Public functions use existing verified staff session/delegated-manager conventions and validate every addressed property's/job's tenant. Definition/revision/binding/account scope is checked in resolution; revision/body ownership is checked again at materialization. There is no arbitrary public snapshot/body access. Claiming another user ID still fails session validation. Subscription and sharing gates remain. Snapshots/bodies are additive tables; fields on existing jobs/forms/definitions are optional; no backfill.

Existing content bounds remain 200 sections, 2,000 tasks and 512 KiB normalized content. System/transfer bodies reject JSON above 512 KiB; legacy form transfer reads at most 2,001 items and rejects above 2,000. Canonical materialization writes at most 2,000 items and one form, below Convex's document-count write bound; repeated item metadata adds storage overhead beyond body bytes. Snapshot creation writes small metadata/pointer plus at most one body. Content size leaves document headroom; total surrounding transaction read/write limits still apply. Commercial batch preparation avoids repeatedly loading a large revision/body per date. Existing unrelated generation/notification scans are not rewritten. No deployment-specific throughput claim is made from local tests.

All new lookup paths are indexed and bounded: property/service, company/context, tenant/body digest and job/retry key. Revision references avoid unnecessarily duplicating large immutable content across jobs; receiving-tenant transfer copies are deliberate isolation. History is linked rather than loaded as an unbounded list.

The [current official Convex limits](https://docs.convex.dev/production/state/limits), checked December 7, 2026, specify 1 MiB per document, 16 MiB transaction reads/writes, 32,000 scanned documents, 16,000 written documents, 4,096 index ranges and one second of query/mutation user-code CPU (database time excluded). Application caps are deliberately lower; surrounding transactions and actual production load still require monitoring. The pinned local SDK/test runtime is not proof of deployment throughput or schema acceptance.

Fast Mode retains eligibility, explicit confirmation and actor/time attribution. Custom same-tenant sections require keys as before. Transferred duplicate-label sections reject text-only confirmation; keyed requests affect one section. Existing unambiguous system/legacy label requests remain compatible. Confirmation never creates photos; independent required-photo submission enforcement, optional tasks, note policies, inventory, condition checks, red flags, maintenance and submission authority remain unchanged.

Legacy owner self-execution remains separate: `ownerStartJob` starts the timer without creating a form, and owner completion/inspection behavior is unchanged. New owner-started jobs still have captures, but this package does not impose worker checklist policy on that legacy path. A policy change needs separate review.

## Validation and SEV2-02B starting point

Local integration tests use `convex-test`, synthetic data, real handlers and verified sessions; they are not live deployed-backend tests. Coverage includes independent copies/provenance, precedence/fallback, authorization, invalid bindings, scoped visibility, actual creation paths, frozen revisions/system bodies, condition flags, idempotent/legacy forms and rework, refresh eligibility/history/retry/staleness/races, propertyless/commercial context and shared transfer/acceptance/Fast Mode/required photos. Relevant existing execution, sharing, assignment, subscription, calendar, scheduling, proposal, commercial and frontend checklist/worker suites are compatibility gates.

Run both typechecks, focused regressions, `npm run build:frontend` and diff checks. Root `npm run build` deploys and must not be used. Contracts are regenerated offline with installed official Convex tooling, including its component API templates for the verified empty component configuration; no generated file is manually authored. No UI changed, so no new property UI/browser flow is claimed.

Local validation for this package: 17 focused files / 368 tests passed (36 new snapshot/property tests), both frontend/backend typechecks passed, non-deploying frontend production build and 24-document prerender passed, and staged diff checks passed. The existing build chunk-size advisory remains. Remote CI results are recorded in the draft PR after publication; this record does not claim a live Convex deployment test.

SEV2-02B starts at `propertyStandards.effective/customize/reset`, existing reusable `ChecklistEditor`/expected-parent publication, and `jobRequirements.get/refresh`. Provide optional customization, accurate effective source, deliberate reset and future-job impact/refresh confirmation. Preserve draft recovery and English/Spanish conventions. Keep property copies outside the company library; handle eligibility/stale errors; do not offer recipient-shared or same-day refresh. No reference photos, add-on mini checklists, new recurrence, periodic tasks, exceptions, new collaboration, inspection redesign, payroll or billing is included.

## PR #368 focused Fast Mode investigation

Reviewed implementation commit `6fd28831e4c8a3336dfbca6f7ce65a14bd56cd1b`. No runtime fix is necessary. The actual worker frontend already supports keys regardless of checklist source:

- `CleaningFormPage.tsx:582` groups with `groupExecutionSections`; line 639 passes `group.sectionKey` to `FastModeSectionButton`. The grouping helper uses stable keys when present and the historical label only when absent.
- `FastModeSectionButton.tsx:23` includes `{ sectionKey }` whenever provided, without conditioning on definition/revision IDs. Line 31 disables the button only when that section is complete (the existing pending guard also prevents duplicate submission). Ordinary sections do not require a second dialog or another confirmation tap.
- `forms.confirmSection` uses the form/key index for keyed payloads, retaining existing execution authorization, Fast Mode eligibility and attribution. Legacy keyless payloads retain the label path. Custom forms reject missing keys; captured transferred duplicate labels also reject keyless confirmation, preventing multiple keyed groups from being confirmed together. Submission independently enforces required photos.
- A diff against pre-SEV2-02A main `bfe665b8bb438e8d90aa52e9337be7df7c4bf601` shows no changes in `CleaningFormPage`, `FastModeSectionButton` or `checklistTaskPolicies`. The client behavior was already present in SEV2-01B; no new client deployment/update is required by the snapshot key change.

Five new real-handler scenarios create/start system, company, property, shared and legacy jobs, then send the same frontend-shaped payload. They verify exact section isolation, worker attribution, unchanged snapshots, missing-key rejection for duplicate custom labels, and photo-required submission after Fast Mode. Five frontend scenarios render the actual worker page/button, assert exact keyed/keyless payloads and one enabled button tap without a dialog. Existing eligibility, rework, duplicate-label and evidence regressions remain validation gates.

The browser harness now also loads actual system fallback sections with deterministic snapshot keys and interacts with the actual worker UI. English/Spanish at 375px/1280px all passed: ordinary buttons enabled, first confirmation sends `system-section-0`, no extra dialog, other sections remain pending. Existing mixed-evidence/custom duplicate-label interaction also passes. Fixtures are synthetic local data, not live deployed-backend tests. Follow-up validation: 4 focused files / 106 tests, both typechecks, non-deploying frontend build/prerender and diff checks. This follow-up changes tests, browser fixtures/harness and documentation only; permissions, snapshots, form materialization and production UI are unchanged.

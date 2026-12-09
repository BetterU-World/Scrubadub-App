# SEV2-10 — Quality inspection checklists

Status: founder eligibility decision approved; implementation validated locally and prepared for dedicated draft publication. Final commit, PR and remote check results are recorded in the PR/release record. No merge or manual deployment is authorized or performed.

## Verified baseline and authority

- Fetched actual latest main: `59074bc7574ef57bbb9c2eb56857f14ec7496341`, the verified merge of PR #378. Confirmed SEV2-09 head `02804df17151ed25ecebfad03e35e4b203479737` is an ancestor.
- Existing isolated branch/worktree: `codex/sev2-10-quality-inspections` / `.worktrees/sev2-10-quality-inspections`. Investigation base is the merge commit above. All implementation continues in that original worktree.
- Product scope: December 1 Master PRD, latest SEV2-10 request and subsequent founder decisions retained in the implementation records through SEV2-09. The historical Master PRD progress ledger is not present-day implementation status.
- Read the November 8 SCRUB AI Engineering Workflow from the supplied Downloads directory. Its historical next-development boundary is superseded by the current request; its local preservation, founder merge/deployment authority and risk-proportionate process remain applicable.
- Root generated-contract edits, existing worktrees, stashes and local artifacts are preserved. No production data access/write was needed.

## Architecture at the investigation base

| Area | Actual current implementation |
| --- | --- |
| Canonical QA record | `convex/schema.ts:managerInspections` stores company/job/manager IDs, mandatory manually entered readinessScore (1–10), severity, optional notes/issues/photos and createdAt. Indexed by job and company/date. There is no captured standard/revision, criterion ID/result, draft assessment lifecycle, N/A policy, attributable amendment revision or immutable finding-change history. |
| Manager submission | `convex/mutations/inspections.ts:submit` requires verified manager role, same tenant, accepted shared job, existing-work admission and job visibility. It does **not** require canApproveForms or business-configuration capability. It does not restrict submission to a successfully submitted job or exclude exception_review. Closed inspection cycles reject another manager submission. Severity other than none creates a linked inspection red flag; submission closes the inspection cycle and notifies owners, without changing canonical execution or approval status. |
| Owner submission | `convex/mutations/jobs.ts:ownerSubmitInspection` uses the same managerInspections table, verified owner/tenant/shared/admission checks, and requires assignedManagerId to equal that owner. It has no manager-cycle-closed guard. Thus owner and manager submission are separate existing entry points with different cycle/assignment contracts. This is not permission for SEV2-10 to broaden owner authority or duplicate records on retries. |
| Reads and status | `convex/queries/inspections.ts:getByJob/getSummary` authorize owner or visible-job manager and load job-indexed inspection history; getByJob eagerly resolves historical image URLs. `convex/lib/jobInspectionStatus.ts` distinguishes none, submitted and reinspection_requested, not quality pass/fail. Approved/cancelled canonical states outrank intermediate inspection presentation. No inspection is not a pass. Existing unbounded history loads need bounded/paginated integration when the feature is implemented. |
| Reinspection | `mutations/inspections.reopenInspection` is owner-only, retains prior records and opens a new cycle. It does not request execution rework. The manager path then creates another assessment row. |
| Execution review | `convex/mutations/forms.ts:approve` requires owner/canApproveForms plus submitted canonical job/form, shared acceptance and admission; it does not consult inspection score/severity. `requestRework` uses the singular **canRequestRework** capability and requires a submitted job. A low-score critical finding currently neither blocks approval nor automatically requests rework. |
| Self-assessment | `convex/lib/__tests__/managerExecutionLifecycleHotfix.test.ts` explicitly has the same manager perform/submit work and then inspect it, with approval still separately delegated. The new characterization also proves this. Existing self-assessment is allowed; an independent assessment record is not proof of a different human inspector. |
| Versioned standards | `convex/lib/checklistDefinitionModel.ts` already represents purpose=inspection, stable keys, applicability, archive state and immutable revisions. Registered checklist create/publish APIs can persist such definitions. The ordinary library/builder currently filters to execution purpose; there is no operational inspection resolver/binding or criterion assessment UI. The execution default resolver explicitly rejects inspection purpose. Reuse the definition/revision infrastructure, not an execution checklist obligation. |
| Property/service context | managerInspections.jobId is required. No separate job-independent property inspection record/handler was found in the current schema or inspection modules. Existing property-condition checks are frozen execution requirements, and property-linked red flags remain separate. Do not invent or remove a standalone property inspection capability. Current property execution bindings are execution-specific and cannot silently be reused for simultaneous inspection defaults. |
| Evidence and references | `convex/lib/attachmentUploads.ts` authorizes inspectionPhoto by manager/job visibility, shared acceptance, admission and open cycle. The canonical inspection record retains storage IDs. These photos are not form-item execution photos. Existing reference-photo URLs have configuration/job/form contexts with validated membership; an inspector without business-configuration permission must not gain configuration-wide media access. Any new captured-inspection reference/evidence context must prove legitimate criterion/standard membership. |
| Worker contributions | SEV2-08 canonical form items, contribution ownership/corrections, CAS revisions, operation IDs and retained events remain authoritative. Inspection results must not call task completion/correction mutations to fabricate a pass. |
| SEV2-09 | `convex/taskExceptions.ts` has a distinct exception_review handoff, stopped canonical timer, protected reports, reviewer acknowledgment/follow-up, paused reopening and explicit assigned-worker resume. Normal approval remains impossible while the job/form are not submitted. Inspection must not supply missing completion/photos or bypass this remediation authority. |
| Analytics | `convex/queries/performance.ts:getWorkerSummary` averages **all** selected managerInspections.readinessScore values where the worker inspected or is assigned to the job, without standard-version or completed-job filtering. It can therefore include an in-progress/exception-review observation. This is an existing descriptive metric, not a pass threshold or approved new worker-performance formula. |
| Financial/client boundaries | Inspection insertion does not freeze approved performed-worker evidence or create obligations/settlements. Approval and client completion remain canonical-job contracts. SEV2-09 keeps exception-review client projections incomplete without private disclosure. No new inspection outcome may silently alter these boundaries. |

## What can be preserved without a new decision

Current contracts already answer several of the prompt's questions: assessment is separate from approval; a score/finding does not auto-approve or auto-request rework; explicit normal approval can follow a critical legacy finding; self-assessment is currently permitted; configuration capability is separate from manager inspection authority; ordinary execution evidence is not inspection evidence. Preserve these rather than introducing mandatory approval blocking, a new inspector role or financial penalties.

Independent quality standards are already the expressed product direction. Existing inspection-purpose definitions/revisions are a reusable foundation. Their evaluation semantics must be explicit: stable criterion keys, required assessment rather than worker completion, optional applicability/N/A rules and inspection-only photo requirements. Do not activate them as execution defaults, inherit changing worker templates automatically or recompose frozen base/add-on/periodic work.

The canonical managerInspections record should be extended additively after approval. Do not create a parallel inspection result system. Legacy rows lacking revision provenance remain honestly labeled legacy assessments; no inferred standards, pass/fail backfill or historical rewriting.

## Investigation gate — resolved by founder approval

### 1. When can a formal checklist result be finalized?

The existing 1–10 house-check observation has no formal all-criteria-passed outcome. Registered-handler evidence proves that a manager can currently store 10/10, severity none, after an actual SEV2-09 handoff while a required task remains incomplete. The job stays exception_review and cannot be approved. That proves legacy observation behavior, **not** authority for a new standard-backed result certifying successful job quality.

Choosing to allow or forbid formal checklist finalization during exception_review/in-progress work is a new material policy under SEV2-10 sections 10/19. Approved jobs introduce another boundary: existing execution rework only accepts submitted jobs. A post-approval failure cannot silently revoke approval, reopen approved work, alter earned evidence or invent a replacement job.

### Score/analytics integration constraint

The current schema requires a numeric readinessScore and the worker summary averages it without version distinctions. A new pass/fail/N/A checklist has no approved mapping to 1–10. Supplying a default or converting failures to a numeric score would invent a formula; blindly feeding new versioned assessments into the old average could misrepresent worker performance. The implementation should follow the prompt's existing prohibition on invented formulas and performance/financial penalties: categorical results remain separate from legacy score averages. No additional score formula is proposed or requested.

### V1 policy subsequently approved

1. Finalize **formal standard-backed checklist assessments only for ordinarily submitted or approved canonical jobs**. In-progress and exception_review jobs retain existing context and non-certifying observations; no new official passed-quality result there. Cancelled work is historical/read-only. An assessment of already-approved work does not retroactively change that approval or earned evidence; a failure remains an attributable follow-up finding. The existing requestRework action is offered only while its submitted-job precondition holds. Reopening approved work would require a separate lifecycle decision and is not proposed here.
2. Keep pass/fail/N/A criterion outcomes categorical, with a derived categorical assessment state such as passed/has failures only when required evaluations/evidence are present. No weighted score, percentage quality grade or pass-to-1–10 conversion. Preserve old manual readiness scores and their historical descriptive metric; do not automatically add the new versioned criterion results to that average or any financial/performance penalty calculation.
3. Preserve existing inspection authorities: visible-job managers and the existing self-assigned-owner boundary; preserve permitted self-assessment with honest actor/provenance labeling. Do not add a role or conflate inspection, canApproveForms, canRequestRework and canManageBusinessConfiguration. Broader independent owner inspection authority, or a separate delegated QA capability, would need an explicit additional choice rather than an inferred privilege expansion.
4. Preserve separate approval and rework authority. Findings are advisory to the reviewer under the existing contract; no automatic job approval, automatic rework request or new mandatory inspection gate on every job. Authorized reviewers may explicitly request existing canonical rework while the job is submitted. A reinspection is a distinct retained assessment after remediation; original cleaner contributions and the first finding remain intact.
5. Configure standards independently using inspection-purpose versions and explicit company/property/service applicability. Capture the chosen immutable revision at assessment start, recording selection time/provenance. For an older service, label that it was assessed against the standard selected at inspection time; never imply a newly written standard governed the earlier cleaning. No execution snapshot replacement or forced historical backfill.

Items 2–5 preserve existing authority/independence or follow the request's explicit score/financial constraints rather than reopening answered questions. The blocking choice is formal finalization eligibility, especially whether exception_review may receive an official standard-backed quality result.

### Alternative

Allow provisional checklist observations during in-progress or exception_review visits, but explicitly prohibit an overall passed-quality/certification result until ordinary submission and required execution/evidence are satisfied. Preserve the observations as a clearly provisional assessment and require deliberate authorized finalization after remediation. Keep canonical SEV2-09 reopening/resume authority, approval and finances unchanged. This adds a provisional lifecycle/UI state and needs founder approval; an all-pass subset must not imply the incomplete job passed inspection.

The recommended policy permits a distinct assessment of approved work, while retaining the existing limit on canonical rework. If automatic remediation or reopening of an approved job is desired, define that separately: the existing requestRework mutation cannot support it, and inspection must not silently expand that lifecycle or change earned financial evidence.

## Preserved investigation regression evidence

`convex/lib/__tests__/qualityInspectionPolicy.test.ts` adds 11 synthetic, actual-schema/registered-handler characterizations proving:

- Visible scheduling managers can inspect without review/configuration capabilities.
- Owner inspection requires self-assignment.
- A performing/submitting manager can assess their own work without thereby approving it.
- A critical, low-score finding creates its existing linked red flag but neither auto-requests rework nor prevents separate explicit approval.
- An actual required-task exception/handoff can coexist with a legacy 10/10 observation while execution remains incomplete, unapproved and financially unearned.
- Legacy inspection readiness enters the assigned worker's descriptive average even before normal submission.
- A real bound inspection upload cannot satisfy missing execution-photo requirements.
- Inspection-purpose versioned definitions already persist, but cannot become worker execution defaults.
- Manager cycle closure rejects another submission; explicit owner reopening creates a distinct retained assessment.
- Assigned cleaner and foreign-tenant worker cannot use manager inspection submission.

All 11 new cases passed. The eight-file targeted run passed **238 tests**: new policy characterization, inspection presentation, manager execution lifecycle, photo authorization, SEV2-09 exceptions, SEV2-08 contributions, shared acceptance and subscription operations. These are local synthetic registered-handler tests, not production testing or a completed inspection-checklist feature.

At the investigation gate, only this record and the characterization test had changed. Those findings and tests are preserved. The following sections describe the implementation after approval, rather than treating that historical stop as the current delivery state.

## Approved implementation

The founder approved formal checklists only for canonical **submitted or approved** jobs. `convex/qualityInspections.ts` enforces eligibility at begin, every criterion write/correction and finalization in the same Convex transaction as the write. An intervening state, service, property, execution-snapshot or submitted-execution-sequence change cannot silently certify another visit. A draft can be explicitly withdrawn with a reason when the job becomes ineligible; withdrawal retains findings/history. No provisional formal assessment is created for incomplete visits.

Implementation details and verified delivery results follow. SEV2-11 is not begun.

### Canonical assessment and independent standards

- Reuses `managerInspections`, distinguished by optional `kind: formal` and a validated `formal` payload. Existing rows remain unchanged without invented provenance. Legacy numeric readiness is optional at schema level so formal rows need not fabricate a score; legacy handlers still require integer 1–10 scores.
- Reuses inspection-purpose `checklistDefinitions`/immutable `checklistRevisions`, existing publication CAS, archive/restore and copy provenance. Inspection purpose cannot be silently changed to/from execution. Stable criterion keys and inspection-only `allowNotApplicable` preserve purpose separation. Execution defaults still reject inspection standards.
- `qualityInspectionBindings` supplies indexed company/property/service/property-type selection. An active applicable property binding wins, then an active applicable company binding. Archived/incompatible property selections fall back. Nothing invents a system quality standard. Missing configuration is shown honestly.
- Property customization creates independent definitions/revisions with fresh criterion keys and source provenance. Property publication checks the owned active property's type. Property configuration offers company preview/selection and explicit customization rather than accidentally editing the company's original through a property-specific action.
- Archived-property configuration/history reads retain verified configuration authority, company ownership and type checks. Only the read path skips the active-property write guard. Binding changes, property copies and publication still require an active property; the UI retains previews while disabling those property changes. Registered-handler tests explicitly reject foreign-tenant and worker reads of the archived resource.
- Begin captures the immutable revision ID, standard name, service/property/type, execution snapshot and execution sequence. Revision bodies are not copied again. History says the standard was selected **when inspection began**, including assessments of older jobs. Later publication/archive never rewrites captured criteria. No backfill or replacement of worker requirements occurs.

### Findings, evidence and concurrency

- Pass/fail/N/A remain categorical. N/A is allowed only by the captured criterion, with a meaningful explanation. Failure requires details. Required criteria must be assessed; an assessed criterion's photo requirement applies independently, including N/A. Optional unassessed criteria remain visible in the progress denominator.
- Final result is failed if any assessed criterion fails; otherwise passed if at least one passes, or explicitly not applicable when every assessed result is N/A. No score, percentage, weighting or performance/financial penalty is inferred.
- Each finding records actor ID/name, time, stable criterion key, notes and inspector evidence. The existing one-use upload-intent pipeline gains the exact `qualityInspectionPhoto:inspectionId:criterionKey` target. It cannot be consumed by execution tasks, exceptions, legacy inspection photos or another assessment/criterion. Original execution evidence is never patched.
- Reference reads use explicit `{kind: inspection, inspectionId}` context, authorized current job visibility and membership in the captured revision. This grants no generic configuration/media authority and does not copy origin-company private media into partner configuration. Existing job/form aliases and uploader-only staged previews retain their paths.
- Assessment-wide version CAS prevents concurrent lost updates. Durable actor-scoped operation identities make retries safe. Begin uses the active-assessment job pointer transactionally. Finalization retries do not insert duplicate assessments/events.
- Finalized corrections and replacement of another inspector's draft result require meaningful reasons. `qualityInspectionEvents` retains immutable before/after values, actor, time and reason. Original categorical outcome remains after correction. Corrections recheck eligibility and original execution context; a later resubmitted execution sequence needs a distinct assessment. Photos are append-only in retained findings.
- Stale-editor UI preserves the unsaved draft, exposes latest results separately and warns before deliberate replacement. It never silently advances the expected version. Switching criteria/history or finalizing while an editor is open is prevented.

### Authorization, review and financial boundaries

- Uses existing verified staff sessions. Managers need current visible-job scope: all-jobs, assigned manager or effective assignment. Owners retain the existing self-assigned inspector write boundary. Owners can review history and request reinspection under the existing owner-only contract. No new role or inferred configuration/review capability.
- Same-tenant, accepted shared-job and existing-work subscription checks apply at write/upload boundaries. Current assignment/session is rechecked. Workers, clients and foreign tenants cannot inspect. Recipients inspect only their accepted canonical copy against their own standards and saved operational property type; origin private standards are not inherited.
- No inspection handler changes canonical job/form status, timers, pauses, original tasks/evidence/contributions, execution history, approval sequence, compensation, invoices, outgoing obligations or payment eligibility. Pass does not approve; failure does not request rework. Approved failure remains a retained finding without reversal or post-approval reopening.
- Existing authorized `forms.requestRework` stays submitted-only and separate from inspection authority. Existing owner `reopenInspection` opens a new assessment cycle without deleting findings or reopening execution. No parallel rework/red-flag engine is added: criterion failures are attributable canonical inspection findings. Legacy severity-based red flags remain unchanged.
- Legacy readiness observations remain available, including during exception review, and are labelled separately. Formal rows do not appear in numeric history or descriptive averages. Indexed legacy analytics selection prevents formal rows displacing older readiness observations within the existing query cap. The owner detail does not misleadingly label formal findings as not inspected.
- Client-facing status/financial projections are unchanged. Formal identifiers/summaries are excluded from ordinary worker job DTOs. No private findings are added to client/partner completion packages.

### UI, performance and limits

`QualityInspectionPanel` is embedded in existing owner/manager job details alongside frozen worker requirements and existing approval/rework controls. It supplies progress, failure summary, scoped photo/reference viewing, attributable corrections, withdrawal, owner reinspection and paginated assessment/event history. `QualityStandardsPanel` lives in the existing checklist library/property standards page and reuses `ChecklistEditor`, immutable publication, stale recovery, preview and archive/copy behavior. EN/ES text distinguishes readiness, capture-time standards and independent quality verification.

Limits: 200 criteria/standard; 2,000 note characters/result; 1,000 correction-reason characters; five photos/criterion and 50/assessment; 512 KiB result payload; existing supported-image/10 MB upload constraints. Catalog pages are 1–50 and history/event pages 1–20. History lists return metadata, not full results/photos. Only the selected assessment loads its revision/results. Evidence URLs load deliberately per criterion. Indexed bindings/job pointers avoid reverse scans. Existing legacy-only history APIs retain their prior compatibility contract; new formal history never expands those reads.

### Validation and delivery

- Preserved policy characterization: 11 actual-handler tests.
- Formal assessment suite: 30 actual-handler tests, including archived-property read/write separation, state drift, immutable revisions, all-N/A, scoped media, concurrent starts/updates/retries, correction history, rework/reinspection, tenant/partner/subscription/session and revoked-assignment boundaries.
- Final resumed focused frontend/backend run: **303 tests passed in 11 files**. Final full suite: **3,687 passed, one skipped**, across **322 passing files and one skipped file**, exit 0 (499.78 seconds). These fresh results include both final fixes and the archived-resource tenant/worker regressions; earlier passing results are not substituted for them.
- Fresh frontend and Convex typechecks passed (`npm run typecheck`, exit 0). Fresh non-deploying production build passed (`npm run build:frontend`, exit 0), including 24 public HTML documents. `git diff --check` passed. The existing optional native-PDF integration skip and installed TypeScript source-map warning do not represent inspection failures; Linux native PDF policy is independently enforced by the repository CI workflow.
- `scripts/verify-quality-inspections.mjs` renders actual inspection/configuration/editor components with explicitly synthetic auth/Convex fixtures. Four final EN/ES 375/1280 journeys captured **40 screenshots**: preserved conflict drafts, explicit reload warnings, pass/fail, evidence, owner review, simulated rework status, retained reinspection, worker exclusion, unchanged execution evidence, configuration, translated property-type labels and archived-property read-only controls. Representative Spanish archived-property/conflict/mobile labels and English desktop finding history were visually inspected. No browser runtime errors, nonlocal requests or horizontal overflow. These are not live backend tests. Real requestRework, permissions, storage, concurrency and finalization are tested independently through registered handlers.
- Backend contracts were generated with the installed Convex SDK's local API template. Ordinary CLI codegen requires configured `CONVEX_DEPLOYMENT`; no environment provisioning, `convex dev`, backend push or deployment was performed to supply it. Both TypeScript projects and actual-schema tests verify the local contract.

### Deployment and remaining V1 boundaries

Merge and production rollout require founder authorization. Release must deploy compatible Convex schema/indexes/functions before enabling this frontend. No destructive migration, inferred historical standard or backfill is needed. Configuration managers must deliberately create/bind inspection standards. Jobs without standards keep their normal execution/readiness/review flows.

V1 has no automatic merge engine, arbitrary score conversion, penalties, post-approval reversal/remediation policy, mandatory different-human inspector or universal inspection-before-approval gate. Approved-job failures require authorized operational follow-up within existing boundaries. SEV2-11 may verify rollout/configured-standard coverage and these explicit policies after SEV2-10 review; it is not implemented here. #372, #377, payroll and financial formulas are untouched.

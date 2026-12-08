# SEV2-09 — Task exceptions and non-completion review

Status: founder-approved policy implemented and locally validated; delivery is a dedicated draft PR. No merge or manual deployment. The initial investigation and alternatives below are retained as decision history, not pending policy questions.

## Baseline and authority

- Repository: BetterU-World/Scrubadub-App.
- Branch/worktree: `codex/sev2-09-task-exceptions`, `.worktrees/sev2-09-task-exceptions`.
- Fetched main and current HEAD: `a48d327b1859fc4db52188ec4d6204d149ee00c1`, merge of PR #376. Verified SEV2-08 head `ec57c7199ddfdd9c9a3f6c29839c65d3cfc80e02` is an ancestor.
- Product authority: December 1 Master PRD supplied at `C:/Users/Kaleigh/Downloads/SCRUB-Service-Execution-V2-Master-PRD.md`, read in full; latest SEV2-09 prompt; subsequent founder decisions retained in the merged SEV2-01–08 implementation records. The PRD explicitly leaves unresolved whether exceptions block submission. Its original progress ledger is planning history, not current technical status.
- Unrelated root modifications, worktrees and artifacts preserved. The initial investigation added this record and a characterization test; implementation follows the approved decision recorded below.

## Existing contracts and actual handlers

| Area | Source and finding |
| --- | --- |
| Frozen requirements | `convex/lib/executionRequirements.ts`, canonical form/item snapshot and stable requirement identities established by SEV2-02/04/06. Base, add-on and periodic requirements remain one execution checklist. No keys or historical snapshots need conversion. |
| Completion rules | `convex/lib/checklistTaskPolicies.ts`: required completion is independent of required execution photos; legacy missing policy retains existing required behavior. |
| Submission | `convex/lib/jobSubmission.ts:submitJobExecution`, called by registered `mutations/forms.submit` and `mutations/jobs.completeJob`: verified assignment/submission authority, shared acceptance and subscription admission; rejects required incomplete items, then missing real task-photo storage and required inventory. A successful transaction freezes performed-worker evidence, sets submitted/completedAt, closes active pause and produces normal completion notifications. Retries are idempotent. |
| Approval | `convex/mutations/forms.ts:approve`: owner or delegated canApproveForms, tenant/shared/admission, submitted canonical form and job. It assumes submission checked requirements; it does not independently reinterpret red flags or revalidate task completion. Freezes approved execution sequence; owner approval can schedule client review invitations; recipient shared-job approval can mark transfer completed. |
| Rework | `forms.requestRework`: separate canRequestRework delegation, canonical submitted job required. In-progress blocked visits cannot use this transition. Rework must retain prior contributions and reports. |
| Collaboration | `convex/lib/taskCollaboration.ts` and contribution/event schema: verified current execution membership, own contributions, explicit reviewer correction with reason, optimistic revision and durable operation ID, retained actor/before/after events. Existing event state has no task-exception lifecycle. Reuse these protections rather than granting peers silent report-edit rights. |
| Red flags | `convex/mutations/redFlags.ts:create/updateStatus/managerResolveRedFlag/managerUpdateLifecycle`: assigned worker reports property/job category/severity/note/photo; owner or canResolveRedFlags reviewer handles lifecycle. Reporting/resolving does not complete or waive tasks. Optional formItemId is stored without loading and proving its canonical job/form membership. Actor is in audit rather than a dedicated report-owner snapshot; no create-request deduplication or protected own-amendment revision contract. These are gaps for the new task-scoped model, not evidence of cross-tenant reads. |
| Red-flag restrictions | Ordinary reports use existing-work admission; safety has an intentional different route. Do not turn that safety route into a general exception permission. canResolveRedFlags is not equivalent to canApproveForms or canonical job-review visibility. |
| Inspection/conditions | `convex/mutations/inspections.ts`: manager inspection and independent inspection cycle, photos/scores, optionally an inspection-derived red flag. Does not complete tasks or waive scope. Property-condition requirements use existing frozen execution requirements. No separate formal incident-management handler identified. Do not create duplicate automatic exception + red-flag + inspection records. |
| Evidence | `convex/attachmentUploads.ts`, `convex/lib/attachmentUploads.ts`: target-scoped intents. Red-flag evidence and task evidence are separate. Submission checks task primary/additional storage, not reference or red-flag photos. Supporting exception evidence must remain distinct. |
| Fast Mode | `forms.confirmSection`: current eligible cleaner, current canonical section identifier, unfinished-only items, retained contribution attribution/idempotency. It does not consult red-flag state. Current general red flags may accompany completed work; they must not all become exception blockers. New active exception state needs a narrow skip for affected tasks, preserving one-tap completion of unaffected work and independent photo enforcement. |
| Financial boundary | `convex/lib/performedWorkers.ts`, `convex/workerCompensation.ts`: submission freezes performed workers and approval selects approved execution. Compensation review requires approved work/evidence and separate explicit financial action. Submission creates no new automatic payment obligation; treating unfinished work as normally approved would nevertheless change eligible financial evidence. No financial changes authorized here. |
| Client visibility | `convex/queries/clientPortal.ts` categorizes jobs with completedAt or approved status as completed. `convex/lib/serviceReviewEligibility.ts` requires approved service. Existing completion notification says Job Completed. A normal submitted job with unresolved required work would therefore be misleading without explicit changes. No automatic client exception disclosure authorized. |

## Concrete scenario and gate finding

Two assigned cleaners finish the hallway but cannot clean a required locked bedroom. They record the locked-door explanation and optional supporting photo. The bedroom must remain incomplete. Even resolving the access report does not perform the cleaning. Existing submission rejects this visit, existing rework requires submission, and normal successful submission records completedAt and completion/performed-worker evidence. An exception photo is not the required execution photo.

Therefore the preferred operationally-finished-but-incomplete review flow cannot safely be implemented by adding `hasException` to the submission filter. It changes the lifecycle/approval/evidence boundary. The mandatory SEV2-09 section 4 gate is triggered. No such change has been made.

## Original gate recommendation — explicit non-completion review handoff

Approve a distinct staff-visible handoff for an operationally finished visit with unresolved required-task exceptions. It is not ordinary completed-work submission or approval. Exact additive storage/transition design follows approval; do not introduce a second canonical form or per-worker timer.

Proposed semantics to approve together:

1. Reporting alone never completes a task, supplies required execution evidence, ends a visit, or grants completion credit. An assigned worker may report while others continue.
2. Only existing final-submission authorities may deliberately hand off the visit for exception review. Preserve current team-lead/direct-worker rules. Close the one canonical work interval at explicit handoff, retain elapsed/pause history, and resume the same canonical job deliberately if remediation continues. No financial timer reconciliation or per-worker timers.
3. Show staff that the visit ended with incomplete work awaiting exception review. Do not set ordinary completedAt, freeze an approved/performed execution, emit Job Completed notifications, put it in client completed lists, invite client service reviews, or mark partner work completed through this handoff.
4. Owner or explicitly delegated reviewer with canonical job visibility may acknowledge/request remediation/resolve the report with reason and retained history. Respect the separate rework capability for a rework transition. Resolution or withdrawal never waives requirements. Acknowledgment is not approval. Normal approval remains unavailable while required work is incomplete.
5. Once required work and actual execution evidence are supplied, normal canonical submission and approval remain the certification boundary. No acceptance-with-incomplete-work or contractual waiver is included. Such a waiver would require a separate founder decision and is not scope-change management in this package.
6. Active unresolved exceptions are excluded narrowly from Fast Mode; unaffected eligible tasks retain one tap. Deliberate individual completion records real work without deleting the original report/history. Review state and completion state remain independent.
7. No automatic financial action, client disclosure, replacement job or incident creation. Client/financial views retain their existing completion criteria because this handoff does not qualify as completion.

This best supports the expressed product direction but requires an explicit new non-completion handoff and timer lifecycle policy. It is a proposal, not an approved decision.

## Alternative — strict submission blocking, smaller V1

Implement task reporting/review within the current in-progress lifecycle. Preserve all existing submission guards, completedAt, approval and financial evidence. Workers use the existing pause mechanism where appropriate while awaiting access/remediation. Reviewers may request action through the exception report; do not invoke submitted-job rework on an in-progress visit. Resume and finish required tasks/evidence before normal submission. No visit-ended review handoff in V1.

This is the smallest lifecycle change, but an operationally finished blocked visit remains in-progress/paused and has no honest ended-visit review queue. Neither policy allows a reviewer to silently waive required work. Founder must choose before runtime implementation.

## Implementation direction after approval (not shipped)

Use the smallest additive task-scoped report bound server-side to canonical company/job/form/item and frozen requirement identity. Retain reporter/reviewer identity, category/details, target-scoped supporting evidence, immutable meaningful history, CAS revision and durable request IDs. Reuse upload, attention/audit and contribution conventions. Do not blindly reuse a red-flag row with an unvalidated optional item link, or create duplicate reports automatically. Explicit optional red-flag relationships can be considered only where useful.

Suggested reasons: no access, missing supplies, unsafe condition, broken equipment, client restriction, other; concise meaningful details for Other. Own amendments/withdrawal, peer rejection, authorized reasoned reviewer corrections, historical attribution after removal, shared-recipient isolation, subscription restrictions and frozen historical forms remain required. No forced backfill. EN/ES mobile and desktop UI, indexed bounded loading, bounded evidence/notes and lazy paginated history follow the approved policy.

SEV2-10 can later use canonical task/report identity and attributable review history as inputs for independent inspection; it must not rewrite execution evidence. No SEV2-10 work begun.

## Investigation evidence (before founder approval)

`convex/lib/__tests__/taskExceptionPolicy.test.ts` uses the actual schema and registered mutations with synthetic seeded canonical jobs/forms and verified staff sessions. It is contract characterization, not end-to-end feature implementation or live production testing.

Seven tests prove:

- Required incomplete work plus a red flag blocks forms.submit and jobs.completeJob without completedAt/submitted execution evidence.
- Resolving the red flag does not complete/waive the task.
- In-progress work cannot enter ordinary submitted-job rework.
- Completed required work can submit/approve while an ordinary red flag remains open.
- Current Fast Mode completes a red-flagged task but still cannot bypass required execution-photo enforcement.
- Optional completion does not waive independently required photos.
- A real target-scoped red-flag supporting upload does not populate/satisfy execution-photo evidence.

Focused run: 323 tests passed across nine files (new policy characterization, collaborativeExecutionPolicy, cleanerCompletion, fastMode, attachmentAuthorization, jobReviewNotifications, jobInspectionStatus, sharedJobAcceptance, outgoingLedger); no failures. This is not a full-suite claim. Logs remain local in the isolated worktree. Additional validation results recorded below after completion.

At the investigation gate no exception UI existed, so no browser or remote CI/Vercel results were claimed. The gate was subsequently resolved by explicit founder approval. Implementation evidence follows below.

Final investigation validation: both frontend and Convex typechecks passed (`npm run typecheck`, exit 0); non-deploying `npm run build:frontend` passed (24 public HTML documents, exit 0); `git diff --check` and explicit no-index whitespace checks for both new untracked files passed. Git only reported normal LF-to-CRLF working-copy notices. All validation processes completed. Base and head remain `a48d327b1859fc4db52188ec4d6204d149ee00c1`; no runtime/schema edits, commit, push, PR or deployment performed at this mandatory gate.

## Approved founder decision and implemented contract

The founder explicitly approved the non-completion review handoff and authorized implementation, tests, commit, push and a dedicated draft PR. The later resume instruction prioritizes client compatibility, retained history, timer accounting and final validation. No further product-policy gate remains open.

### Lifecycle and timer boundaries

- `taskExceptions.report` creates an attributable report for one canonical incomplete form item, without changing completion, photo policy, frozen requirement identity or successful-work progress. Reasons are no access, missing supplies, unsafe condition, equipment, client restriction and Other; Other requires at least five meaningful characters. Notes/reasons for changes are bounded to 1,000 characters.
- `taskExceptions.handoff` requires current effective execution/submission authority, accepted shared work, subscription admission, an in-progress canonical form/job, a started live timer, a fresh state digest and an active report explaining unmet required work or execution evidence. It transitions the job to **exception_review**, preserves the same form and items, closes any current pause once, and stops the existing timer at visitEndedAt. No second form or worker timer is introduced.
- A retained handoff event records actor/name/time/reason and the original start, end, measured active/paused time and any prior completedAt from an earlier submitted cycle. Current completedAt is cleared on handoff so a later incomplete rework visit cannot inherit a successful-completion projection. Earlier executionHistory, submitted sequence, contribution events, reworkCount and evidence remain intact. Handoff creates no new performed-worker sequence.
- Acknowledgment/follow-up stays in exception_review with an explicit disposition. It does not approve the job, complete a task or waive any required evidence. Existing normal approval and submitted-job rework remain separate.
- `taskExceptions.review` can explicitly reopen the same job for remediation. Reopening requires owner authority or both canApproveForms and canRequestRework, plus current job visibility and admission. It returns to in_progress **paused**, keeping startedAt and adding an open pause at the prior visit end. An assigned worker must deliberately use the existing jobs.resumeJob action before work accrues again. The review/waiting gap remains excluded until that action closes it. UI wording makes this explicit. No reviewer clocks another worker in automatically.
- Actual task completion after a report uses an explicit reasoned resolve-and-complete contribution, checks the report and completion revisions, requires actual execution photos where configured and preserves the reporter's original account. Another assigned worker can record the real completion under their own attribution, without editing the reporter's notes/evidence. Other unresolved reports must first be addressed. Normal required-work submission remains blocked until required work/evidence and required-task reports are genuinely resolved.
- New post-handoff task completions are blocked while remediation remains paused. Existing ordinary jobs/pause behavior is unchanged. Cancellation after an ended visit does not extend the stopped interval through the review gap.

### Model, history, concurrency and evidence

`convex/lib/taskExceptionModel.ts` adds taskExceptions and immutable taskExceptionEvents. Reports have validated company/job/form/item membership, reporter identity/name, timestamps, reason/details, revision, active review state and supporting-photo uploader attribution. Events retain before/after report snapshots and actor/reason, or the visit handoff interval. No deletion endpoint exists. Request fingerprints exclude staff session tokens.

Reads use existing canonical job/item indexes plus by_jobId, by_itemId_active and actor/operation-ID event lookup. The context query is bounded to the existing maximum of 2,000 execution items and 500 reports; at most 20 retained reports per task and five supporting images per report. History is lazy and paginated to at most 25 events per call. Photo URLs are fetched only on deliberate evidence disclosure. There are no per-task eager history/photo queries or reverse scans.

Mutations validate CAS revisions and durable actor-scoped operation IDs. A state digest covers current canonical lifecycle, assignment revision, inventory/pause state, task completion revisions/evidence and report revisions. Convex transactional reads/writes serialize completion/report/handoff races. Duplicate handoff retries create neither another event nor another owner notification. Failed transactions do not partially resolve reports or consume a bound upload intent.

Supporting media uses a new taskExceptionPhoto item-scoped intent through the existing attachment security and size/MIME checks. It cannot be adopted as execution evidence, and reference/red-flag/inspection evidence is not silently substituted. Existing evidence is retained through corrections, withdrawal, review and remediation.

### Authorization and operational reuse

All endpoints resolve verified staff sessions. Current canonical assignment, compatible executor role, tenant, accepted partner bridge and subscription admission are checked at write time; former workers retain attribution but lose access. Final handoff preserves the existing direct-worker/team-lead submission distinction. Review requires canApproveForms and actual job visibility; reopening additionally respects the separate rework capability. Viewing a job alone grants no disposition authority.

General red flags and task-specific inability reports remain distinct. Red-flag resolution does not resolve a task exception, and ordinary red flags do not disable Fast Mode. Existing upload/audit-style retained events and the owner-attention notification type are reused. A handoff produces one deduplicated owner-attention notification, with incomplete-visit wording; it does not automatically create a second red flag, maintenance job, inspection or incident. Ordinary task reporting stays quiet until a deliberate handoff; owners/reviewers can inspect reports in the canonical job detail before then.

### Downstream status audit

| Consumer | Resulting treatment |
| --- | --- |
| Owner dashboard, job lists and calendar | Separate incomplete-visit review queue/filter/badge; amber calendar state; existing successful completion filters are not broadened. |
| Cleaner/worker home, job detail and form | New state remains visible as incomplete review. The ended form route shows reports/evidence and a back-to-job link; stale clients cannot write through the stopped execution guard. |
| Manager job review | Current visible-job permissions remain authoritative. Review and explicit paused reopening are separate from normal approval. |
| Client services and request detail/timeline | Safe in-progress/incomplete fallback, including past scheduled dates. Never included in completed/recent services solely because of handoff. Private reports, reasons, reviewer dispositions and evidence are not projected. No client exception disclosure, completion email or review invitation is added. |
| Analytics/performance | Existing approved/submitted-form success criteria remain unchanged. Handoff does not count as successful completed work. |
| Performed-worker evidence, compensation and settlements | No new execution confirmation, approved sequence, compensation eligibility, obligation, payout or settlement. Separate explicit financial review still requires approved work. Prior earned financial records are not rewritten. |
| Recipient/shared jobs | Recipient state remains distinct from the in-progress company-to-company bridge in staff displays. Handoff does not mark the partner transfer completed or alter the original company's job. Source companies cannot read or edit the recipient's canonical reports. |
| Recurrence, add-ons, periodic tasks and snapshots | Same canonical frozen items; no requirement reassembly, new occurrence, rotation, replacement visit, repricing or billing side effect. |

### Fast Mode and bilingual UI

Section confirmation excludes only active task exceptions, leaving unaffected eligible tasks one tap. It retains existing stable section-key targeting, attribution, request deduplication and independent required-photo enforcement. A section containing only unresolved exception work is labeled as having no eligible tasks, not completed.

The existing worker task cards expose unable-to-complete, concise reason/details and optional supporting upload inline. Saved reports show current review state, reporter and retained evidence. Peers cannot edit another worker's narrative; own amendments and reasoned reviewer corrections retain history. A stale action keeps its draft and revision rather than silently advancing; deliberately starting another action warns before discarding the draft. Owner/manager review lives in existing job detail, with lazy readable history. New strings are English/Spanish, touch targets are at least 44px, labels are associated, and long content wraps.

### Validation and recovery evidence

The usage-limited command was not executed: recovery verified the client service categories and two planned regression tests were absent. Those exact gaps were then addressed with narrow patches. Earlier artifacts and test logs remain preserved. An existing worker UI test mock was updated for the new bounded exception-context query; its original submission/Fast Mode/decline assertions remain intact.

- Recovered/final focused set: 389 passing tests across 12 backend/frontend files, covering task exceptions, the original seven policy characterizations, sharing, timing, client projections, subscriptions, collaboration, financial ledger, completion, upload and Fast Mode. Additional final race/subscription/client-request/status set: 62 tests passed across three files. These runs overlap and are not added together as a distinct-test count.
- Four final actual-component synthetic browser journeys: English/Spanish × 375px/1280px; report, supporting photo, peer protection, Fast Mode exclusion, retained stale draft, handoff, acknowledgment, reopening, explicit assigned-worker resume, retained history and completion attribution. No runtime failures, external requests or horizontal overflow. The final publication capture contains 36 screenshots under artifacts/sev2-09-browser-publication; earlier capture directories remain preserved and local browser outputs are excluded from Git. These are synthetic frontend fixtures; separate registered-handler tests prove backend authorization, storage, transactions and timer behavior.
- Full-suite, final typechecks/build, diff checks and fresh remote check results are recorded after they complete. No deployment-capable root build is used.

Visual review found that the legacy section-success caption still implied full completion after exception tasks were excluded. Section confirmation now returns an optional excluded count and the new client reports only eligible tasks confirmed; ordinary no-exception responses and one-tap behavior remain compatible. A browser assertion checks the corrected EN/ES caption. Review also found that retained pauses predating a later rework start could reduce that later visit's displayed work. Exception-era timing clips such pauses to the measured start/end interval while preserving the original records; the frontend uses the same pure accounting helper. Ordinary legacy timing is unchanged. The real-handler rework regression now retains an earlier 20-second pause and proves it is not subtracted from the later ended interval. These two refinements passed 87 focused backend/frontend tests before a clean full run was restarted; the interrupted earlier full run is not counted as a pass.

The clean local full suite passed **3,643 tests with one skipped**, across 320 passing files and one skipped file. Final authorization review then added a narrow canonical-form guard: a new regression first demonstrated that a task from a duplicate non-canonical form could be reported; reporting, changes and supporting upload issuance now enforce the current canonical form. No old form or history is converted. Two additional cases cover that membership boundary and delegated review without job visibility. Existing recipient/onward sharing tests now also exercise exception isolation, and the handoff test explicitly asserts no outgoing obligation, settlement or financial event. The final affected ten-file set passed **371 tests**, including all 35 new exception-handler cases and the seven initial policy characterizations. Final production frontend build and all four publication browser journeys passed again. Fresh remote full CI must cover the exact published head, including the two added cases; do not present the preceding local full-suite count as their execution.

Both final frontend and Convex typechecks passed, as did the non-deploying build (24 public HTML documents) and whitespace/diff checks. Final browser captures were visually inspected, including Spanish mobile ended-work/resume/Fast Mode states and desktop stale-draft/history views. The final PR link, published SHA and fresh GitHub/Vercel results are recorded in the delivery report and external release record, avoiding a self-referential commit hash in source documentation.

### Deployment and remaining boundaries

Normal release will require the additive Convex schema/index/functions and matching frontend; backend must be available before clients invoke the new endpoints. Existing job fields are optional, old statuses/records remain valid, and there is no forced backfill or destructive migration. Deployment and live smoke tests require founder authorization and were not performed as part of this work. Git-triggered preview checks are monitored separately from manual deployment.

No automatic task waiver, client acceptance, scope change, replacement job, payment eligibility, refund, repricing or settlement exists. Workers cannot amend a closed visit until an authorized reopening; history remains readable by currently authorized staff. Report/evidence/history limits fail explicitly rather than returning a misleading partial result. An optional exception must not be treated as a waiver of independently required photos. Commercial scheduling and policies remain unchanged.

SEV2-10 may later use stable canonical task/report IDs and attributable review history as inputs to independent quality inspection, without rewriting worker evidence. No SEV2-10, #372 scope-change or #377 financial-reconciliation implementation was started.

# SEV2-08 — Collaborative canonical job execution

Status: implemented under the approved SEV2-08 contribution-protection founder decision. Local and remote release validation is recorded below and in the PR. The original investigation and baseline evidence are retained here; the founder gate is resolved. No merge, manual deployment or SEV2-09 implementation.

## Verified baseline and preservation

Actual fetched remote main: `44c71294b8b7a269073783026a89ed9d53d4a7de`, merge of PR #375. Expected SEV2-07 head `6702bab4893fd6c0beea901d48b2b16682dc4ce8` is an ancestor. Dedicated branch/worktree: `codex/sev2-08-collaborative-execution` / `.worktrees/sev2-08-collaborative-execution`. Implementation continues on this existing branch from that verified base. Root generated-contract edits, artifacts, worktrees, untracked files and stashes are preserved.

Reviewed the Service Execution V2 records through SEV2-07 with particular attention to frozen capture/materialization, task policies, references versus execution evidence, financial-only add-ons, recurrence identity and prospective planning versus actual work. The relevant registered execution, form, upload, assignment, shared-job, submission, review and compensation handlers and actual worker components were traced before proposing changes.

## Baseline execution architecture

- `lib/jobExecutionForm.ensureJobExecutionForm` performs an indexed job-form lookup and returns the existing form, including rework reuse. New forms materialize the saved execution snapshot, including keyed base/property/company/system, add-on and periodic content. Existing materialized forms are not re-resolved when another executor opens them. Legacy uncaptured first-materialization fallback remains separate.
- `queries/forms.getByJob/getItems` and worker `useQuery` subscriptions expose that canonical progress to currently authorized assignees. `forms.cleanerId` identifies the initial materializer, not every contributor and not the performed-worker roster.
- `lib/jobExecutionAuth.requireAssignedJobExecutor/requireAdmittedJobExecutor` verify the staff session, optional claimed identity, tenant, role compatibility, accepted shared-job state, timer closure, effective direct/active-team assignment and existing-work subscription admission. Owner/all-job manager visibility alone is not arbitrary task-edit authority. Removal is checked again on each write; restricted subscription admission can also exclude a newly added worker.
- `lib/teams.isUserAssignedToJob` resolves direct workers and active team membership. `canSubmitFinalJob` deliberately distinguishes directly assigned workers from team-only members: direct assignment allows submission; team-only members require the existing lead/owner/authorized-manager policy. Execution entry points retain their own executor guards. Collaboration must not turn every ordinary team member into a submitter.
- `jobs.acceptJob/arriveJob/startJob/pauseJob/resumeJob` operate on one job-level lifecycle. Acceptance/arrival are not individual attendance records. A second start is rejected after the first transaction starts the job; it does not create another timer/form. Pause/resume is global and records the acting worker. Worker declines use the existing effective-worker/pending review paths for multi-worker work, not independent duplicated jobs. Assignment edits are independent of the canonical lifecycle.
- `lib/jobSubmission.submitJobExecution` is the shared final transaction for `forms.submit` and `jobs.completeJob`. It reads canonical items, checks required completion, actual task-photo storage and inventory, freezes explicitly confirmed performed workers, stops the canonical timer/pause, updates one form/job, and sends existing deduplicated owner notifications. Repeated submission is idempotent for canonical status/execution evidence. Submitted/approved forms reject task updates.
- `forms.approve/requestRework`, manager inspection contracts and current review-worker recipients remain authoritative. Rework reopens the same form/items and records a new job execution sequence on resubmission; it does not establish per-task historical revisions.
- Partner recipients execute their own company's copied canonical job/capture. `requireSharedJobAccepted` validates the recipient link and source tenant, and execution still requires recipient-company assignment. Onward shares transfer captured operational requirements and job-scoped reference aliases. There is no authorization for workers from two companies to edit one shared form.

## Baseline concurrency findings

`forms.updateItem` is a targeted patch, not a whole-form rewrite. Different-task updates survive, and changing completion alone preserves an existing photo. Convex transaction isolation serializes server reads/writes; it does not recognize the expected version of a stale client note or intent without an explicit precondition. `updateItem` has no item revision/request key and no task-level note/photo edit history. A stale request can therefore be a valid later transaction that overwrites a newer value.

`forms.confirmSection` is already careful: it selects only unfinished items, so another worker's completed task and its confirmation are retained; retries do no further completion writes. It independently enforces Fast Mode eligibility, stable section identity and current execution authorization. Submission still checks required execution evidence; reference assets are never evidence.

`attachmentUploads.begin` and `consumeAttachmentUpload` bind a new file to its exact target, company, uploader, nonce, MIME/size, expiry and one-use intent. Those guards prove ownership of the **new upload**, not authority to replace a different contributor's current task evidence. `TaskRequirementDetails` offers Replace photo to any authorized executor. The prior storage object and attached intent remain retained; the single current item photo pointer is replaced and the earlier image is no longer presented by the task UI. This is not a finding of cross-tenant access or physical deletion of stored bytes.

The worker checklist's progress is reactive, but toggles, note saves and task uploads send no expected item revision. A note draft remains local while another worker can update the canonical note; saving that draft silently wins. Repeating `completed: true` individually replaces the previous completion confirmation, unlike Fast Mode's unfinished-only behavior. Uncompletion clears that confirmation. No per-task undo actor/time or note/photo change history is recorded by `updateItem`.

## Concrete baseline evidence and retained regression scenarios

The investigation version of `convex/lib/__tests__/collaborativeExecutionPolicy.test.ts` exercises the actual registered handlers and actual schema with synthetic staff sessions, forms, storage and target-bound uploads. It characterizes current behavior; its permissive assertions are evidence for a decision, not the future desired regression contract.

1. Both assigned workers open the same existing form. Different-task completion preserves each worker's current attribution.
2. A completes a task; B sends `completed: false`. B succeeds, the task becomes incomplete and A's only individual completion confirmation disappears. No item-change audit is written.
3. A completes a task; B repeats `completed: true`. Its confirmation changes to B. A stale note draft can then overwrite B's newer note without a conflict. There is no retained note version.
4. A attaches an authorized upload; B attaches B's own authorized upload to the same item. B succeeds and becomes its current photo. A's stored bytes and upload intent remain; there is no task-visible evidence history/correction actor.
5. A photo survives a disjoint B completion update. Missing required evidence still blocks submission independently.
6. Concurrent direct-worker submit attempts produce one canonical submission/execution record. Performed workers must still be explicitly confirmed; no outgoing obligation is created automatically.
7. Actual assignment removal blocks the removed worker's next edit; foreign/unassigned workers and unassigned owner/manager viewers are denied. Session revocation is rechecked.
8. B's eligible Fast Mode confirmation preserves A's existing completion and attributes only newly finished items to B.
9. Team-only member B can edit, but cannot submit; team lead A can submit the same canonical work.
10. Concurrent start attempts yield one start and one safe rejection, with one form and unchanged global timer start. A's pause and B's resume operate on that same timer.
11. A completes Kitchen, B completes Bathroom, and an owner removes A through `jobs.update`. A's task attribution remains. The performed-worker picker now returns only B; submitting `[A,B]` rejects. B-only submission and owner approval succeed. Existing historical-worker confirmation cannot amend an approved job that already has execution evidence, and standard compensation review for A rejects for lack of approved performed-worker evidence.

Relevant evidence locations at the verified base:

- `convex/mutations/forms.ts:43–78`: unrestricted-in-job targeted patch, replacement and confirmation clearing/transfer; no expected revision.
- `convex/mutations/forms.ts:109–145`: unfinished-only Fast Mode.
- `convex/schema.ts:1267–1323`: initial form cleaner, one current note/photo, one current confirmation, no contribution version/history.
- `convex/lib/attachmentUploads.ts:50–93`: exact uploader-bound new attachment; no ownership check on the prior current photo.
- `packages/frontend/src/components/checklists/TaskRequirementDetails.tsx:23–40`: current photo replacement request/UI.
- `packages/frontend/src/pages/cleaner/CleaningFormPage.tsx:286–307`: task toggle and stale note save without a parent revision; maintenance uses the same mutation.
- `convex/lib/teams.ts:148–160`: existing direct-worker versus team-lead submission policy.
- `convex/lib/performedWorkers.ts:42–56`: current-assignee-only performed-worker candidates.
- `convex/workerCompensation.ts:28–55`, `60–88`, `131–134`: current roster, historical-only repair boundary, approved-evidence compensation eligibility.

## Original founder gate — resolved by approval

The user's §13 says: “Stop with repository evidence and recommended options if collaboration requires new product policy” including “Who can undo another cleaner's completed task,” “Who can remove another cleaner's evidence,” “How multi-worker participation affects settlements,” and “How an in-progress reassignment should affect edits.”

A generic assigned-executor patch permits peer changes today, but the repository does not establish an explicit contribution-ownership/correction policy with retained attribution. Turning that into deliberate collaborative correction, or restricting it to authors/reviewers, determines accountability and server authorization. The removed-contributor example also means that task contribution history cannot safely become a financial roster automatically. These are product choices, not defects to silently resolve by widening permissions or changing compensation eligibility.

### Recommended V1 decision

1. **Protect contributions with deliberate corrections.** Any current authorized executor may complete unfinished work and append their own notes/photos. Authors may undo/correct their own contributions. Changing another contributor's completion or current evidence requires an explicitly authorized owner/reviewer correction with a reason; retain prior contribution/evidence and actor/time, never hard-delete it. Approve which existing reviewer capability and job-visibility boundary should authorize that correction; owner plus delegated `canApproveForms` reviewer with existing job visibility is a concrete option. Legacy unattributed contributions must remain honestly unattributed rather than guessing the first form cleaner.
2. **Preserve financial and lifecycle policy.** Keep the existing direct-assignee/team-lead submission rule, one job-level timer, current assignment revocation and manual performed-worker confirmation/compensation review. Never derive compensation or time allocations from task count/history. Keep the current former-assignee financial limitation explicit and defer a separate reviewed correction workflow unless specifically authorized. Do not automatically add former collaborators to settlement eligibility or rewrite an approved roster.

Alternative for contribution corrections: explicitly retain current any-assigned-executor correction authority, but require a fresh item revision, deliberate peer-change warning/reason and immutable contribution/evidence history. This is simpler in permission terms but allows a peer to reopen or supersede another worker's work; approve that accountability policy explicitly. Both alternatives still need no silent lost notes/photos, safe retries and stale-draft recovery.

Alternative for removed contributors: authorize a narrowly reviewed former-assignee performed-worker correction workflow. That requires deciding who confirms actual participation, how removed/inactive workers and subscription admission are handled, and how approved evidence/obligation adjustments remain consistent. It is not implemented under SEV2-08 by inference.

## Investigation validation (before implementation)

Final investigation run: **338 tests passed across 10 suites**, including **11 new real-handler characterization cases** plus existing Fast Mode, target-bound attachments, pause/timer, independent assignment, team membership, shared acceptance, outgoing ledger, review notifications and checklist execution. These are local synthetic registered-handler tests, not production operations or a completed feature validation.

At that investigation stage no frontend behavior had changed and no completed-feature validation was claimed. The original characterization test source and logs are retained outside the repository in the session delivery evidence. The same scenarios remain in the test file, with permissive assertions strengthened to prove the approved protection; implementation and validation follow below.

The implementation below follows the approved item-level concurrency/attribution/correction boundary using canonical form/items and bounded indexed history, preserving frozen requirements, legacy forms, review/rework and sharing contracts. SEV2-09 has not begun; its starting point remains a validated collaborative canonical form with explicit attribution and unchanged financial authority, not a separate execution engine.

## Approved policy and implementation

The founder approved contribution protection: assigned workers can complete unfinished tasks, append their own notes/photos and correct their own contributions with retained history. They cannot undo, overwrite, remove, reattribute or invalidate a peer's contribution. Cross-contributor corrections require the owner or a manager with `canApproveForms`, current tenant/job visibility and a 5–1,000 character explicit reason. Ordinary independent contributions need no reviewer approval.

Submission authority, one canonical job timer, assignment revocation, manual performed-worker confirmation and compensation eligibility are unchanged. Historical attribution is distinct from current assignment/financial eligibility. No per-worker timer, pay split, inferred task-count pay, former-worker financial eligibility or cross-company shared-form editing was added.

## Additive storage and canonical authority

`lib/collaborationModel.ts` adds two tables:

- `taskContributions`: one attributed current note/photo contribution, bound to company/job/form/item, with original author ID/name/time, current revision and current note or execution-photo pointer. Corrections retain original authorship and increment its revision; reviewer identity belongs to the correction event, not a substituted author.
- `taskContributionEvents`: retained before/after state, actual actor ID/name/time, rework count, correction reason, contribution link where applicable, operation identity and request fingerprint. Events are never edited/deleted by these APIs. Item history is indexed/paginated; actor/operation lookup enforces idempotency. Authentication tokens are excluded from stored fingerprints and public history.

Optional fields on existing canonical `formItems` track completion revision, primary attributed note/photo IDs, contribution count, latest actor/time and the latest validated additional execution photo. The existing `completed`, `completionConfirmation`, `note` and `photoStorageId` fields remain compatible primary projections. There is no second checklist, per-worker form, job lifecycle, execution requirement snapshot or submission engine.

New forms still materialize the job's frozen captured base/property/company/system, catalog add-ons and periodic tasks through the existing helper. Collaboration never resolves current definitions or rewrites a capture. A newly authorized worker sees the same form and shared progress. Completed/submitted/approved/history and rework identity stay canonical; corrections add events rather than rewrite old evidence.

## Authorization, corrections and legacy data

`collaborativeExecution.add` verifies current staff session, same-tenant item→form→job membership, current effective assignment, accepted shared state, role compatibility, administrative timer closure and existing-work subscription admission. Supplied contribution IDs must belong to that exact item/form/job/company and match the requested note/photo kind. Only their author can use ordinary edit mode. New notes/photos append as separate contributions without overwriting another author.

`collaborativeExecution.correct` is an explicit reviewer-only path. Owner access or delegated manager `canApproveForms` is necessary but not sufficient: the reviewer also needs existing job visibility, matching tenant, accepted shared state, editable work and existing-work admission. Workers cannot gain this authority by supplying a reason or contribution ID. Completed or approved submissions must use the existing authorized rework lifecycle before edits; correction is not an approval bypass.

Legacy completed tasks retain any existing confirmation actor. Unattributed completions and historical notes/photos are honestly labeled as earlier/unrecorded authorship; the form's first cleaner is never guessed as author. Existing legacy note/photo fields are preserved. Workers can append their own new contributions; replacing an unattributed legacy field requires an explicit reviewer correction and its own expected revision. Before/after history retains the original text/photo pointer. Existing historical forms are not backfilled or rewritten.

Read APIs reuse current owner/manager visibility and direct/active-team assignment, enforce tenant and shared-job membership, and return operational contributor names rather than emails, payment information or private authoring metadata. Revocation removes the former worker's next read/write/upload-commit authority; authorized remaining workers/reviewers continue seeing established history and former authors' names. Existing shared recipients and onward recipients collaborate only inside their own tenant-owned canonical copy. No source/recipient worker gets cross-company form access.

## Conflict, retries and transaction boundary

Completion uses an item-level `completionRevision`; notes/photos use their contribution revision. New metadata is optional and historical absence means revision 0. Meaningful stale transitions reject with a localized conflict. Equivalent completion requests never transfer another worker's credit. A worker can undo their own current completion at the expected revision; undoing peer or unattributed completion requires the reviewer route. Prior confirmation is retained in history even when the current task becomes incomplete.

Independent note/photo append operations do not demand a shared task revision, so they can coexist with another contributor's completion or append. A corrected note/photo requires its exact parent revision. Durable actor/operation identities reject changed-payload reuse and make transport retries idempotent. Operation lookup, current authorization, target-bound upload consumption, event insertion, contribution update and canonical item projection changes commit in the same Convex transaction. Failed/conflicting requests do not partially consume uploads or attach evidence.

The worker UI pins an editing draft's expected revision. Reactive updates show newer saved content without changing that parent or replacing the draft. Conflicts retain text and staged photo state; retry reuses the same operation and staged upload. Deliberate discard/inspect-latest requires confirmation. Closing/reopening a task disclosure retains its draft, and browser unload warns while it exists. No automatic merge/rebase or whole-form replacement was introduced.

Submission still reads the canonical shared checklist, not a worker's local draft. An edit either commits before submission or is rejected after closure; unsaved local work is not implicitly booked into a submission. Existing concurrent submission idempotency, explicit performed-worker selection, approval/inspection/rework, notifications and global timer boundary remain unchanged.

## Evidence and Fast Mode

Upload issuance and attachment consumption retain exact uploader, tenant, target, nonce-bearing MIME, size, expiry and single-use validation. Ordinary task-photo uploads target `formItemPhoto`. Reviewer replacement uses a separate `formItemCorrectionPhoto` intent purpose with owner/delegated-reviewer and current visibility checks at issuance and commit; ordinary assignment does not grant that upload purpose.

Adding a peer's own new photo is additive. Replacing one's own photo or making a reviewer correction retains previous storage IDs and accessible before/after history. No ordinary contribution API hard-deletes storage or historical events. The original primary legacy pointer is not silently replaced by an additional upload. A canonical additional-photo pointer contains only an actual task-bound validated upload; required-photo enforcement checks real storage for primary or additional current evidence. This allows valid new evidence when an earlier legacy storage object is unavailable, without turning a reference example or historical event into current evidence. Existing reference assets and shared-job aliases remain separate and unchanged.

Fast Mode remains a single section action. It selects only unfinished keyed/legacy-compatible tasks, preserves existing peer confirmations/notes/photos, increments only new completions' revisions and records their actual actor/method/time. Existing eligibility and duplicate-label guards remain. A section operation identity prevents an automatic retry from replaying over a later intentional uncompletion. No image viewing, extra acknowledgment or reviewer step is added to ordinary eligible sections. Submission independently checks completion, actual photo evidence and inventory.

## UI, accessibility and performance

The existing cleaner/maintenance forms display current completion attribution and a subtle latest-actor summary. Notes/photos/history use a native task disclosure; queries mount lazily when opened. The common component also appears in the owner job's canonical checklist review. Current own contributions offer Edit my contribution; reviewer controls are capability-driven, require a reason and show retained history. Existing note actions append instead of populating a stale replacement draft. The quick task-photo action adds the worker's own photo rather than silently replacing a peer's evidence.

New UI strings are EN/ES. Task and correction controls have readable wrapped text and 44px-class targets. History dates use the current language. Native disclosures, labeled inputs and buttons retain keyboard behavior. No chat, cursor/presence system, artificial job locks or collaboration dashboard was added.

At most 100 note/photo contribution heads per task bound a current-detail read to 101 indexed rows (overflow rejects rather than truncates). Notes are 1–2,000 characters; correction reasons are 5–1,000. History pages are 1–20 events with indexed cursors; previous events are never scanned to discover current ownership. Operation lookup uses an exact indexed actor/key read. Closed task details do not load their contribution query until first opened; already-opened details retain state when collapsed. No full-form rewrite or per-item history read occurs during normal completion.

Fast Mode validates authorization once for its existing bounded section and reuses that transaction context, avoiding repeated per-task session/job lookups. It writes only unfinished item/event records plus the optional request anchor. The canonical full-form read/submission remains existing behavior; contribution collections are not joined across every task on page load. Two storage checks at most establish current required evidence; no history scan or reference lookup is used for submission.

## Former contributors and unchanged financial authority

The approved limitation is intentional: removing a contributor revokes their current execution access but preserves their past task confirmations, names, notes, photos and history. Current performed-worker confirmation still considers only current eligible assignees; approved compensation still requires existing approved performed-worker evidence. Contribution events do not grant compensation eligibility, establish an amount or entitlement, or amend a prior roster. Owners should understand this distinction before removing a worker who has performed work.

Repository searches found no suitable former-participation/compensation reconciliation issue; #372 concerns operational scope changes. A separate future issue draft is retained in the delivery evidence as `future-participation-reconciliation-issue.md`. A public issue link is pending publication approval; the separate draft is retained for the founder and is not a feature/runtime blocker. The draft calls for reviewed recognition of performed participation without assuming pay entitlement, amounts, splits or individual timer allocation.

## Validation, release and SEV2-09 boundary

Final focused run before full validation: **71 passed** — 24 real-handler collaboration cases, 8 new actual-component cases and 39 existing cleaner completion cases. The original 11 baseline scenarios are preserved with protection assertions; their original permissive source/logs remain in delivery evidence. Existing checklist/reference/add-on/periodic regression run also passed (135 tests before the additional Fast Mode replay case).

`scripts/verify-collaborative-execution.mjs` runs the actual `CleaningFormPage`, task evidence/contribution component and reviewer controls against clearly synthetic local auth/Convex fixtures. Four EN/ES × 375px/1280px journeys produce 44 screenshots. Two simulated authorized workers work on one shared canonical job; a reviewer performs explicit corrections. Checks cover independent notes/photos, shared live progress, no credit transfer in one-tap Fast Mode, required-photo submission blocking, pinned stale drafts, discard confirmation, reviewer reason/history, revocation, former attribution retention and canonical submission. Runtime exceptions, external requests and horizontal overflow are checked. These are synthetic UI journeys, not live backend testing or production writes; independent real registered-handler tests verify server policy and transactions. Representative mobile screenshots were manually inspected.

Full test/typecheck/build/diff and fresh remote CI/Vercel results are recorded in the final release evidence and PR. The root deployment-capable build is not used. Normal authorized backend release must deploy additive tables/indexes, optional fields, guarded mutations and new APIs together with the updated frontend. No destructive migration/backfill is needed. Older clients without current revision/operation contracts may need a reload for subsequent protected edits; missing historical revisions are treated as 0, never silently rebased onto newer work.

No merge, force push, manual deployment, financial policy change or SEV2-09 implementation occurs in this package. SEV2-09 can build on the same canonical form, explicit contributor ownership, retained event history and authoritative frozen requirements; it must not turn task participation into financial entitlement or per-worker time by inference.

Final review found an operator-inventory compatibility edge: reviewer-bound task photos use their own exact-item intent purpose. The existing internal attachment inventory now recognizes that matching purpose and includes the canonical validated additional-photo pointer; it still performs metadata-only reads and does not adopt ownership or enumerate private contribution history. A real-handler regression verifies reviewer photo provenance remains bound. Undelegated workers/managers and reviewers without visibility cannot issue correction-photo intents.

The first full suite identified two older submission tests exercising unversioned or peer undo. They now send the current revision for own undo and explicitly assert peer undo is rejected before a reasoned owner correction reopens the task. Their original completion, inventory, performer and canonical submission assertions remain. The final affected five-file run passed **106 tests** (25 collaboration, 8 new component, 39 existing cleaner UI, 15 existing backend submission, 19 attachment authorization). A clean full suite follows these updates.

### Final local release validation

The clean final local full suite passed: **317 files passed, 1 skipped (318 total); 3,589 tests passed, 1 skipped (3,590 total)** in 477.74 seconds. The affected five-file focused set passed 106 tests, including 25 collaboration handler cases and 8 new actual-component cases. Both backend/frontend typechecks passed. The non-deploying `npm run build:frontend` passed and generated 24 public HTML documents. All four final EN/ES mobile/desktop browser journeys passed (44 screenshots, zero runtime failures, external requests or horizontal overflow). Staged and unstaged diff checks passed. Existing error-boundary fixture logging and installed dependency warnings did not fail validation.

The final browser source is unchanged by the later backend inventory compatibility fix; that fix and the approved undo contract were revalidated in the focused set, full suite and typechecks. Frozen notes-disabled policies remain enforced even for historical text; preserving history does not turn collaboration into a policy override. No hard deletion, destructive historical rewrite or financial eligibility change occurred.

Fresh remote checks and final published SHA are recorded in the draft PR and external release record. Backend deployment remains a normal authorized release step; no manual deployment is performed here.

### Current-corrector attribution follow-up

Final review added optional current-head editor ID/name metadata and a localized current-correction caption. A corrected note/photo keeps its original contribution author while also identifying the actual reviewer responsible for its current state; changing one's own contribution again restores the ordinary author presentation. Full before/after history and reasons remain authoritative. This does not grant new authority, reassign credit or affect financial eligibility.

After this small metadata/display follow-up, all 106 affected focused tests, both typechecks, the non-deploying frontend build and all four browser journeys passed again. Final screenshots include the current-corrector caption. The preceding clean full local suite passed 3,589 tests with one skip; fresh remote full-suite validation covers the final published head.

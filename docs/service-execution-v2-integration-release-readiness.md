# SEV2-11 — Integration and release readiness

Evidence date: December 9, 2026. Engineering record, not founder acceptance or production certification.

## Baseline and authority

Fetched `origin/main` before work: `ced9e6706447272badb40a06c37434d780d16802`, PR #379. Its second-parent implementation is `d1e838a50cfc152dec2c0be94e69751abbc6969a`. Isolated branch: `codex/sev2-11-integration-release-readiness`; worktree: `.worktrees/sev2-11-integration-release-readiness`. Root generated API edits, untracked artifacts, other worktrees and stashes were preserved.

Read the December 1 Master PRD from `Downloads/SCRUB-Service-Execution-V2-Master-PRD.md` and its duplicate `(1).md`, November 8 AI Engineering Workflow, and the implementation records linked below. Neither authoritative document is tracked here. The PRD's pending ledger is historical. Proposed ledger/decision updates follow below rather than replacing the external original.

No deployment command, production write, migration, merge, force-push, customer notification or financial change is part of this package. Local tests use synthetic data and the real schema/registered handlers. Browser tests use actual components with synthetic auth/Convex responses; they do not establish deployed integration. Root `npm run build` deploys Convex and is prohibited here; `npm run build:frontend` is the non-deploying build.

## Package inventory and proposed Master PRD ledger

All SHAs below are actual merge commits from the fetched first-parent history. “Implemented” means source is present, not that every PRD planning example was adopted. For **every row**, backend deployment, production smoke and final founder release acceptance are **NOT VERIFIED**. Frontend source inclusion is established by merge ancestry; production alias/release identity is **NOT VERIFIED**. Individual implementation records contain founder policy approvals, which are distinct from final release acceptance.

| Package | Implemented scope / merged PR / merge SHA | Authoritative implementation record | Main surfaces and local test families | Backend deployment dependencies |
|---|---|---|---|---|
| 00 | Investigation findings incorporated in subsequent records; separate PR/commit not established | Definition foundation and property snapshot records | Creation-path and legacy/authorization inventory | No standalone deployment established |
| 01 | Versioned library, independent copies, editor, canonical execution; #366 `4e8a37c8bb33ff3d8bed72a74de69b04b1989c74`; #367 `bfe665b8bb438e8d90aa52e9337be7df7c4bf601` | [Foundation](service-execution-v2-definition-foundation.md) | checklistDefinitions, ChecklistEditor/library, forms; checklistDefinitions/checklistExecution | checklistDefinitions, checklistRevisions, checklistDefaults and indexes; configuration APIs/form policies |
| 02 | Property/service resolution and frozen capture/refresh UI; #368 `a3a8f24b1e4941418c802aeceb3c3c37726348e6`; #369 `ee16fab55d78492cf0277b29dda119cc7fbe2a86` | [Snapshots](service-execution-v2-property-standards-snapshots.md), [Experience](service-execution-v2-property-experience.md) | propertyStandards, jobRequirements, canonical creation/materialization, property/job panels; executionRequirements | propertyChecklistBindings, executionRequirementBodies, jobExecutionSnapshots/indexes, jobs property/service index; optional snapshot pointer |
| 03 | Immutable scoped references; #370 `9ef96f69884c86d5a9e4706e768361c222cb4efd` | [References](service-execution-v2-task-reference-photos.md) | referencePhotos, editor/viewer, target membership; referencePhotos/attachmentAuthorization | referencePhotoAssets and indexes, optional reference fields, reference queries/mutations |
| 04 | Catalog-linked mini checklists and operational quantities; #371 `1e7cb022cb479756bceaae52d3114340baae3728` | [Add-ons](service-execution-v2-addon-mini-checklists.md) | addOnChecklists, requirement composition, catalog/pricing notice; addOnChecklists/servicePricing/recurringScheduleAddOnPropagation | optional catalog binding/provenance, addOnChecklists API and composer/capture functions |
| 05 | Residential schedules/original-date ledger; #373 `2e4f1f89101c9e9286ea922e1c8de39027805f57` | [Recurrence](service-execution-v2-residential-recurrence.md) | residentialSchedules, residentialDates, recurring page; residentialRecurrence | residentialSchedules, residentialOccurrences, residentialOccurrenceChanges/indexes; optional job provenance; five-minute dispatch cron |
| 06 | Prospective epochs, every-Nth/rotation/monthly claims; #374 `60aa4e2c5281aab73febd97e247499e597363fd0` | [Periodic](service-execution-v2-periodic-task-rules.md) | periodicRules, recurrenceEpochs, composer/editor; periodicRules | residentialEpochs, periodicRules, periodicRuleRevisions, periodicMonthClaims/indexes; optional capture provenance |
| 07 | Read-only bounded saved/projected previews; #375 `44c71294b8b7a269073783026a89ed9d53d4a7de` | [Previews](service-execution-v2-upcoming-service-previews.md) | upcomingServices.preview, disclosure; upcomingServices | jobs.by_residentialScheduleId_scheduledDate, registered preview query |
| 08 | Shared canonical contributions, CAS/retries, corrections/history; #376 `a48d327b1859fc4db52188ec4d6204d149ee00c1` | [Collaboration](service-execution-v2-collaborative-execution.md) | collaborativeExecution, forms/Fast Mode, TaskContributions; collaborativeExecutionPolicy | taskContributions/taskContributionEvents and indexes; optional item revision/attribution pointers; correction upload purpose |
| 09 | Task reports, ended incomplete review, paused remediation; #378 `59074bc7574ef57bbb9c2eb56857f14ec7496341` | [Exceptions](service-execution-v2-task-exceptions.md) | taskExceptions, jobTiming, task/reviewer panels, client projection/status; taskExceptions/taskExceptionPolicy | taskExceptions/taskExceptionEvents indexes; optional visit fields; exception_review union; target upload and lifecycle APIs |
| 10 | Independent formal quality standards/results/history; #379 `ced9e6706447272badb40a06c37434d780d16802` | [Quality](service-execution-v2-quality-inspections.md) | qualityInspections, inspection auth, QualityInspectionPanel/QualityStandardsPanel; qualityInspections/qualityInspectionPolicy | qualityInspectionBindings/events/indexes; additive managerInspections formal/kind fields and job summary; formal media targets and APIs |

Shared schema inventories live in `convex/lib/{checklistDefinitionModel,executionRequirementsModel,referencePhotoModel,residentialRecurrenceModel,periodicModel,collaborationModel,taskExceptionModel,qualityInspectionModel}.ts`. Deploy their **complete indexes**, not just table names. Generated API declarations must match registered modules; the root's unrelated generated edit was not copied into this worktree. No SEV2-11 schema/function deployment is introduced.

### Independently observed remote status

GitHub's status API for base `ced9e67` reports frontend Vercel “Deployment has completed” at 2026-12-09 13:39:13 UTC; `scrub-dev` and `scrub-pdf-v2-isolated-345` report **Canceled by Ignored Build Step**, despite success status. This proves the status reports, not the production alias, backend version or runtime behavior. No production Convex release identifier/index-ready evidence was established. No earlier local/browser report is counted as a fresh run here. Final branch PR/check evidence is maintained in the PR and local release evidence, avoiding a self-referential commit SHA in this document.

## Approved decisions retained / proposed external decision-log addition

1. Property copies are independent; existing captured requirements remain frozen. Refresh is explicit, reviewed, future-only and rejects activity/forms/evidence/shared recipients.
2. Operational catalog selections are distinct from detached quote lines. Quote revisions remain financial-only, including after execution. Quantity yields one task set per selected line, not a billing multiplier.
3. Residential identity is schedule + original date; cancellation consumes it, rescheduling retains it. No replacement/make-up. Monthly dates skip nonexistent dates. Cadence/end eligibility changes create prospective immutable epochs beyond consumed dates. Missed planned slots retain ordinals; no completed-visit counting or carry-forward.
4. Workers may append their own evidence and complete unfinished tasks; peer correction requires reviewer authority and a reason. Revocation removes access while retaining attribution. #377 is unresolved future participation/financial reconciliation.
5. Incomplete handoff uses exception_review, never ordinary submission. Reopening is paused until explicit assigned-worker resume; required tasks are never waived.
6. Formal quality finalization is submitted/approved only; categorical results remain independent of readiness scores, approval, rework and compensation. Approved-job failure does not reverse approval. Existing owner self-assignment and manager inspection authorities remain.
7. Proposed SEV2-11 ledger state: local integration/release preparation, draft review; deployment/smoke/acceptance pending independent evidence. No new product semantics proposed.

## Risk-based service-origin coverage matrix

`H` = actual registered-handler regression; `S` = source tracing only; `N/A` = intentionally unsupported. These paths join at the canonical form boundary, so every origin is not multiplied by every execution scenario. H does not mean a single live UI-to-production journey.

| Origin | Identity and capture / add-ons / references | Periodic and assignment | Downstream completion, exceptions, inspection and history | Evidence / unsupported boundary |
|---|---|---|---|---|
| Manual one-time / quick | Owned property/service → frozen property/company/system body; quick detached quote supplies no mini tasks | Periodic N/A; current direct/team execution | Canonical form, required evidence, review; shared downstream handlers | executionRequirements, checklistExecution, cleanerCompletion, taskExceptions, qualityInspections (H); full joined manual browser/backend journey NOT VERIFIED |
| Residential recurring | Per-original-date canonical job; base + selected catalog lines captured | Residential epoch/ordinal/month claim; active assignment validation | Same form/lifecycle; future edits do not recapture existing jobs | residentialRecurrence, periodicRules, upcomingServices (H) |
| Commercial recurring | Commercial account/property context; first_job/every_job proposal selections before capture | Residential periodic N/A; commercial assignment contract | Same canonical form; financial agreement/invoice links retained | recurringScheduleAddOnPropagation, commercialInvoiceWorkflow, executionRequirements (H); mutable-date dedup limitation below |
| iCal/import turnover | Classified/eligible calendar event → canonical insertion/capture, property service/condition | Residential periodic N/A; feed import does not assign a cleaner automatically | Canonical execution after assignment | calendar classification/session/identity suites + executionRequirements (H); no invented catalog add-on input |
| Client-request confirmed | Scheduling helper copies exact operational catalog identity or accepted proposal selections; no label matching | Periodic N/A; normal scheduling authorization | Canonical submission; safe incomplete client projection | authenticatedClientRequests, clientPortalProjections, addOnChecklists/servicePricing (H) |
| Proposal/agreement linked | Accepted proposal selection copied before capture; acceptance alone does not book | Residential periodic N/A; commercial schedule path where supported | Existing agreement/invoice identity preserved | proposalAddOnLineItems, recurringScheduleAddOnPropagation, servicePricing/commercialInvoiceWorkflow (H); agreement alone is not an execution engine |
| Accepted partner | Recipient-owned frozen operational copy; scoped reference aliases, no source catalog/revision/price leakage | Recipient assignment; no source epoch/ordinal transfer | Recipient canonical form/review, own reports/contributions/quality | executionRequirements, referencePhotos, sharedJobAcceptance, taskExceptions, qualityInspections (H) |
| Onward partner | Transfers captured recipient body/aliases without re-resolution | Recipient owns execution; periodic source configuration N/A | Own tenant lifecycle; source evidence not copied as new work | referencePhotos, addOnChecklists, periodicRules, sharedJobAcceptance (H) |
| Legacy missing provenance | Existing materialized form authoritative; no guessed modern snapshot/ordinal/actor | Periodic N/A without authoritative epoch | Historical notes/photos/readiness/rework remain; new event systems do not invent history | executionRequirements, collaborativeExecutionPolicy, qualityInspections (H); missing capture/form preview honestly unavailable |

### Representative operator journeys

| Journey | Executed local evidence | Remaining boundary |
|---|---|---|
| A Residential standard | Property/company configuration and frozen capture handlers; actual property/editor/saved-current component browser flow; downstream submission/inspection/approval tests | One combined real backend browser journey and production execution not verified |
| B STR turnover | Calendar classification/capture, property references, catalog add-on handler suites; existing red flag/evidence regression | Imported production booking + real worker/evidence journey not run |
| C Recurring residential | Real save/generate/periodic/preview comparisons; no-write preview snapshots; frozen-rule edits; actual recurring preview components in EN/ES | Production scheduler dispatch/index readiness unverified |
| D Team collaboration | Actual registered contribution/Fast Mode/concurrency/authorization tests and integrated A/B worker attribution | No two live account browser sessions; fixture does not prove network concurrency |
| E Incomplete remediation | New SEV2-11 real-handler journey: A reports, B completes other task, handoff, reviewer acknowledges/reopens paused, A resumes/resolves/submits | Production notifications/timer observation pending |
| F Failed quality / rework | Same integrated journey continues: failed formal assessment leaves submitted, owner requests rework, worker starts and unchecks/recompletes real task, resubmits, reinspection passes, owner separately approves; original failure retained | Approved-job reopening intentionally unsupported; no automatic rework |
| G Commercial/proposal | Existing real proposal/client scheduling/commercial generation/add-on/invoice handlers in regression suite | Residential periodic support intentionally absent; mutable-date recurrence limitation deferred |
| H Partner | Existing share/accept/onward handlers prove tenant-owned capture/media and execution isolation | Full cross-company deployed UI journey not run |

The added integration test is in `convex/lib/__tests__/taskExceptions.test.ts`, describe “SEV2-11 integrated remediation and independent quality review”. It uses actual schema and registered functions, seeds synthetic canonical job/form/worker sessions, configures a real inspection standard, and performs lifecycle transitions through handlers. It does not claim that seeded job creation itself exercised an origin handler. Existing origin regressions supply that separate evidence.

## High-risk contract checks

### Requirements, media and money

`executionRequirements` covers property → company → system fallback, independent copies/reset, different services, immutable archive/revision reads, 2,000-task body reuse, legacy materialization, refresh permission/eligibility/CAS, capture/materialization race and transferred duplicate section identities. Add-on tests cover stable line/task namespaces, identical labels, distinct selections, quantities, selected versus detached/unconfigured lines, first/every-job capture and aggregate rollback. Required completion and required photos remain independent. Reference tests bind access to exact revision/job/form/inspection context; example/exception/inspection media cannot satisfy execution-photo requirements. Partner aliases omit private configuration provenance.

No code in this package changes financial scope. Periodic composition and previews do not create charges; add-on quantities do not clone billable lines; form creation does not pay a worker; handoff freezes no successful performed-worker sequence. Formal outcomes do not generate penalties or eligibility. Existing approved performed-worker confirmation/outgoing ledger remain authoritative. The integrated journey explicitly checks no outgoing obligation was created.

### Recurrence and projections

Existing residential/periodic/upcoming suites exercise weekly/biweekly/multiple weekdays/monthly 29–31/leap years, company-local dates/DST nominal time, 14-day automatic preparation/14-date batches/90-day manual horizon, retries, original cancellation/reschedule identity, parent status/assignment validation, prospective epochs and missed ordinals, every-Nth/rotation, monthly first-eligible planned slots and cross-epoch claims. Preview compares with generated captures and snapshots all tables/scheduled functions to prove no writes. Claims suppress projections; moved/cancelled consumed rows are not replacements. Paused/ended/needs-review/overflow states stay explicit.

Ambiguous/nonexistent DST wall-clock times remain nominal local time; no UTC instant or per-worker attendance is inferred. Automatic dispatch is bounded to ten due schedules per five-minute pass; large queues can wait several passes. No commercial rewrite or completed-visit rotation was introduced.

### Collaboration, exceptions and quality

Existing actual-handler tests cover same-item CAS conflicts, durable request IDs, independent appends, attribution, protected peer corrections/before-after events, Fast Mode credit, revoked assignments, direct versus team submission, canonical timer/submission, rework and source/recipient isolation. Exception tests cover meaningful reasons, protected reports, incomplete work, separate evidence, blocked submission, deduplicated handoff notification, no successful completion notification/evidence, acknowledgment/follow-up, paused reopening, explicit resume and excluded gap, prior rework retention, client privacy and cancellation timer boundary.

Formal tests cover company/property/service/purpose selection, captured immutable revision, required criterion/N/A/photo rules, correction/event attribution, concurrent draft/CAS/retries, stale execution sequence, submitted and approved eligibility, archive-history reads versus write restrictions, revoked/expired/foreign/restricted access, numeric score separation and retained prior inspections. A pass never approves; failure never auto-requests rework; approved inspection never reverses approval.

## Lifecycle/status and role audit

| Consumer | Evidence / safe behavior / disposition |
|---|---|
| Owner dashboard | `queries/dashboard.getStats` keeps exception queue separate from submitted approval count; no completed projection. Existing full-company reads are a scale limitation (P2 below). |
| Owner list/detail/calendar | Explicit exception filter/badge/amber calendar; saved requirement panel and independent quality panel. Review actions remain server-gated. |
| Manager home/list/detail | Explicit exception queue/filter, visibility/capability-gated review; inspection permission is not approval/rework/configuration authority. |
| Worker home/list/cleaning | exception_review remains active/incomplete; ended route exposes reports read-only; server rejects stale writes. Peer credit and stale drafts preserved. |
| Maintenance | Reuses canonical item contributions/reports and frozen requirements; same evidence/assignment guards. A dedicated maintenance browser journey was not run. |
| Client services/requests | `queries/clientPortal` maps exception_review to in_progress, excludes completion and private details; actual-handler regression. Request timeline tests remain part of suite. |
| Partners | Accepted tenant-owned copy uses its own lifecycle; shared bridge state is separate. Pending/unaccepted and foreign access denied in shared tests. |
| Analytics/quality performance | Approved/submitted execution criteria retained; formal rows excluded from numeric readiness average. Existing 5,000-row cap can make large-history reports incomplete; see P2 limitation. |
| Compensation/outgoing ledger | Approved performed-worker evidence governs financial review; no task/inspection/handoff-derived entitlement. #377 deferred. |
| Notifications/email | Handoff sends owner attention, not job completed; retry notification tests and jobReviewNotifications protect canonical submission/rework dedup. No customer sends executed here. |
| Recurrence history/previews | Saved status/capture retained; projected rows qualified, cancelled/monthly consumption explicit. |
| StatusBadge | Unknown status uses neutral gray and literal status text, not a successful default. Inspection cycle “submitted” is distinct from formal pass and canonical job approval. |
| Showcase/help | Fictional personas retained. Entry disclosure now identifies SEV2 flows not demonstrated; six actual bundled EN/ES guides updated. No fixture expansion or customer success claims. |

Authorization coverage is server-side through current session/capability helpers: owner; configuring/scheduling/visible-job managers; canApproveForms/canRequestRework and insufficient delegates; direct/active-team/revoked cleaners; compatible maintenance execution; clients; accepted/pending/onward partners; foreign tenants; expired/revoked sessions; restricted subscription. No component rendering is treated as authorization. Tested families: checklistDefinitions, executionRequirements, referencePhotos, residentialRecurrence, periodicRules, upcomingServices, collaborativeExecutionPolicy, taskExceptions, qualityInspections, sharedJobAcceptance, subscriptionOperations, highRiskSessionEnforcement and attachmentAuthorization. This is representative risk coverage, not every endpoint × role permutation.

## Findings, severity and limitations

No confirmed new P0/P1 integration defect was reproduced by the added journey. This does not certify production. No runtime repair was manufactured.

| Finding | Severity / exact evidence | Disposition / regression |
|---|---|---|
| User education predates SEV2 | P2: bundled owner/manager/cleaner guides ended October 30, omitting frozen standards, periodic plans, collaboration, exception handoff and categorical quality; Showcase lacked explicit SEV2 demo limits | Fixed targeted EN/ES sections in six guides; entry disclosure names unrepresented flows. Existing ManualViewer/Showcase tests and production build validate inclusion; no new fixture engine. |
| Partial execution localization | P2: Spanish 375px exception-remediation capture still shows legacy “Resume from where you left off?”, “Checklist”, “Attach Photos (Optional)” and percentage text in English; synthetic task names are intentionally English | New exception/quality controls are translated, but complete integrated Spanish localization is not established. Existing legacy controls require a separate bounded localization follow-up; mobile/EN/ES gate remains NOT VERIFIED in full. No false fully translated claim. |
| Commercial original-date identity | Existing documented limitation: generator deduplicates current scheduledDate, so moving a commercial occurrence can permit recreation of the original slot | Explicitly deferred by scope/founder policy in SEV2-05. Avoid using reschedule+regenerate as a replacement workflow. Commercial safety remains qualified, not a claim of fixed original-slot dedup. |
| Owner dashboard scale | P2: `convex/queries/dashboard.ts:getStats` uses indexed but unbounded company `.collect()` for jobs/properties/users/redFlags, then slices exception queue to 20 | Existing path, no added scan. Not load-tested; aggregate/indexed pagination needs separate focused hardening. No complete exception backlog claim from first 20 cards. Regression covers status contract, not scale capacity. |
| Large-history performance reports | P2: `queries/performance.ts` takes 5,000 rows without overflow metadata, so historical counts/averages can omit older work | Existing report limitation, not execution/history deletion. Do not use report totals for payroll or certify completeness at scale. Separate reporting hardening; no new cap/truncation introduced. |
| Media URL lifecycle | References retain existing bearer URL and metadata-validation limitations documented in SEV2-03; authorized URL retrieval is tested, no claim of revoking an already issued URL | Retained scope; no permission broadening or media deletion. |
| Formal QA policy limits | Self-assessment allowed; owner inspection retains self-assignment; no automatic rework, no approved-job reversal, no mandatory inspection gate | Intentional founder-approved V1 boundaries, not defects. |
| Former worker finance | Attribution retained after removal but performed-worker eligibility uses current assignment | #377 deferred; no inferred pay or historical roster rewrite. |
| Production verification | Backend version/index readiness, actual production alias, real-account joined journeys, smoke and founder acceptance unavailable | Release gates NOT VERIFIED. Requires explicit authorized rollout/smoke; no production writes executed. |

No destructive backfill, guessed ordinal, inferred legacy actor, historical readiness conversion, snapshot reassembly, new payroll/PMS/room-generation/financial scope-change feature was added. #372 remains outside scope.

## Browser, regression and build evidence

Fresh local results and remote PR results are recorded in the validation addendum below. Logs/screenshots are retained in this worktree's `artifacts/sev2-11`, `artifacts/sev2-02b-browser` and `artifacts/sev2-07-browser`; they are local artifacts, not automatically committed customer evidence.

Browser commands use the existing `scripts/verify-{property-standards,upcoming-services,task-exceptions,quality-inspections}.mjs` harnesses. Each runs English/Spanish at 375/1280 with actual components and synthetic responses, blocks external requests, and checks runtime failures/overflow. Property flow covers configuration/save/current-vs-frozen; upcoming covers projected/saved/claims/pause/attention; exceptions covers worker/reviewer/stale draft/evidence/paused resume; quality covers formal outcomes/history/corrections/configuration/archive controls. These do not cover complete production owner/manager/client navigation, simultaneous real browser accounts, or an exhaustive accessibility audit. Client privacy is established separately by registered handlers; a client-safe production browser journey remains pending.

Initial sandbox test/build startup failed loading Vite/esbuild due filesystem access; authorized local retries used no deployment. Two-worker full runners produced no results and were stopped; a single thread worker was used for the complete rerun. Initial exception-browser loading failed with an empty page; the unchanged harness passed on retry after dependency preparation. Initial new integrated test used an invalid operation ID derived from a synthetic document ID; replacing it with a UUID corrected the fixture. These failed/interrupted attempts are not passing evidence.

## Deployment dependency checklist

The repository uses Vite/React frontend in `packages/frontend`, Convex backend at root, Vercel routes/config in `packages/frontend/vercel.json`, and CI in `.github/workflows/ci.yml`. Root build invokes `convex deploy --cmd ...`; frontend workspace build invokes Vite and local prerender only. Remote project/environment build settings were not inferred from this file. Environment values/secrets were not printed.

1. [ ] Founder selects intended production frontend project/domain and Convex deployment, recording source SHA and environment identity without credentials.
2. [ ] Verify merged source includes SEV2-01–10 (and approved SEV2-11 help/test changes); record generated API/schema compatibility. Do not copy an unrelated local generated edit.
3. [ ] Explicitly authorize backend release. Deploy compatible complete schema/functions/indexes before frontend invocation. Confirm every model table/index listed in the inventory and optional existing fields/status union. No historical migration/backfill is required.
4. [ ] Confirm registered configuration/requirement/reference/recurrence/periodic/preview/contribution/exception/quality functions and target-scoped uploads are available. Verify indexes ready, not merely deployment started.
5. [ ] Verify residential dispatch registration and scheduler backlog/error indicators. Preview isolation requires both SCRUB_PREVIEW_DISABLE_RECURRING_JOBS=true and SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS=true together; production settings need deliberate review, never assume preview flags belong in production.
6. [ ] Confirm matching frontend deployment/production alias and its Convex URL target. A green Vercel status or ignored build is insufficient for backend verification.
7. [ ] Run safe read-only production smoke first, then explicitly authorized synthetic test writes below. Record actors, SHA, date, actual outcomes and failure links without tenant-sensitive data.
8. [ ] Inspect client/runtime errors, unknown function/schema failures, generationFailed/needs-review states, scheduler delivery, stale conflicts, denied media and deduped notification behavior. Do not log session tokens/private photos.
9. [ ] Rollback plan: frontend can return to a previously verified compatible Vercel deployment. Additive backend data/history must remain; rolling back to code unable to understand exception_review/formal records is unsafe. Prefer a compatible corrective release. Never drop tables/indexes/evidence or restore an old snapshot over new history.
10. [ ] Founder records release acceptance or explicit disposition of every open gate. Engineering recommendation is not approval.

## Founder production smoke checklist

Record each result as PASS/FAIL/NOT VERIFIED, with time, frontend SHA/deployment, backend identifier and test actor role. A failed smoke remains visible until resolved or explicitly dispositioned. Use a clearly labeled `SEV2-11 TEST — DO NOT BILL` property/service and consenting test accounts; this label itself does not suppress notifications/billing, so inspect configured recipients and existing automation before creating records.

### Read-only checks (no test-record creation)

- [ ] Confirm production domain/frontend version and Convex target/version/index readiness independently; inspect known historical jobs/forms/readiness/inspection/rework without editing.
- [ ] Owner/configuration manager sees permitted company/property/service standards; worker/client/foreign/revoked actors cannot retrieve private definitions or unassigned media. Use test accounts, not borrowed credentials.
- [ ] Open saved requirement preview and upcoming projections; compare saved versus projected labels, dates/timezone/claims/paused/needs-review state. Verify viewing caused no job/claim/scheduled-write creation.
- [ ] Confirm internal incomplete-review status is not client Completed/Approved and contains no internal reason/photo/reviewer detail. Check approved history remains approved after later standard publication.
- [ ] Confirm current EN/ES guides, phone navigation, keyboard dialogs, evidence disclosure and error messages at 375/1280; long task/property text does not overflow.

### Persistent writes — require explicit founder authorization before execution

1. [ ] Create test company execution standard and property-specific copy for the selected service, with one required task/photo and reference. Bind a catalog add-on mini checklist with quantity >1; save. Create/assign one test job. Verify property precedence, one task set, correct quantity and separate reference/evidence.
2. [ ] Publish a changed standard after capture. Confirm saved requirements unchanged. On a separate eligible future/unstarted test job, review and explicitly refresh; confirm history retained. Confirm same-day/prepared/shared refresh is denied.
3. [ ] Create a bounded residential recurring test service and periodic rotation/monthly rule. Inspect projection first, generate one eligible occurrence, compare captured requirements. Retry generation without duplicate job/claim. Pause/end after testing to prevent future dispatch, preserving occurrences/history.
4. [ ] If two test worker accounts exist, open the same canonical job/form. Complete different tasks and verify actor credit, notes/photos and retry/conflict handling. Confirm team-only submission boundary and removed assignment revocation without erasing prior credit. Do not remove a real worker to test this.
5. [ ] Report a required task inaccessible with reason and optional supporting photo. Confirm incomplete state, Fast Mode exclusion and ordinary submission block. Perform authorized handoff. Verify timer stopped, exception review, no successful completion notification/performed-worker evidence, and client-safe in-progress display.
6. [ ] Reviewer acknowledges, then explicitly reopens paused. Confirm worker must resume and waiting gap is excluded. Worker resolves by actual completion with required execution photos; then ordinary submit with truthful performed workers. Verify no automatic payment/obligation.
7. [ ] Configure a separate formal quality standard with required evaluation/evidence. Inspect submitted job with categorical failure. Confirm no automatic rework/approval/financial change. If remediation is desired, use existing authorized request rework, worker actual remediation/resubmission and a distinct retained follow-up inspection. Approve separately.
8. [ ] Inspect approved test work under existing authority. Confirm prior approval, performed-worker evidence and inspection history remain intact. Try in-progress/exception-review formal finalization with a separate test job and expect rejection.
9. [ ] Verify denied-role/subscription/shared-recipient boundaries using scoped test accounts and accepted/pending test shares only if specifically authorized. Confirm recipient owns its operational copy and cannot alter source standards/finances.
10. [ ] Record created record IDs privately, notifications emitted, any scheduler side effects and every failed check. Stop/end test recurrence; archive test configuration/property when eligible, cancel only genuinely unperformed test jobs using normal workflow. Retain submissions, inspection findings, evidence, audit and financial history. Do not delete evidence to hide test data or fabricate refunds/settlement adjustments.

## Payroll-readiness handoff — documentation only

| Evidence | Reliable use / boundary |
|---|---|
| Canonical job ID and source occurrence identity | Join execution records within authorized tenant; original recurrence identity survives reschedule/cancel. Not attendance or payment authority. |
| Effective assignments | Establish access at action time; team/direct submission remain distinct. Current roster cannot reconstruct all former compensable participation. |
| Completion confirmations/contributions/events | Attributable task actions with actor/time/method/revisions and retained corrections. Task counts do not measure hours, effort or wage entitlement. Legacy actors are not invented. |
| Performed-worker confirmation | Explicit submitter statement preserved in execution sequence, with existing approval evidence. Still subject to current eligibility and financial review; not automatic payroll authorization. |
| Job timer/pause/handoff | One job-level interval and retained pauses; review gap excluded after paused reopen. Not per-worker clock-in/out, attendance, breaks, overtime or concurrent individual work duration. |
| Rework/execution/inspection history | Distinguishes submissions, corrections, failed/passed assessments and final approval without rewriting prior sequence. Findings are not financial penalties. |
| Missing evidence | No verified per-worker time allocation/attendance; removed-worker reconciliation #377 pending; no task-to-pay formula, approved rates/splits, employment/tax/payroll policy or automatic settlement authority. |

These records can support a future human financial review with existing approved performed-worker evidence. They are **not enough to calculate or authorize pay**. Source/recipient work cannot change another company's compensation. No payroll implementation, inferred participation hours, new billing or removed-worker historical rewrite was performed.

## Release gates and disposition

PASS below means the stated **local synthetic contract** is validated, not deployed release certification. Production-specific gates remain separate.

| Gate | Decision | Evidence / qualification |
|---|---|---|
| Canonical requirements | PASS (local) | executionRequirements/checklistExecution; captured/legacy distinction |
| Property/service standards | PASS (local) | handler resolution/archive/refresh + property browser |
| Add-on inclusion | PASS (local) | real catalog/commercial selection handlers + add-on browser |
| Reference media | PASS (local) | scoped revision/job/form/media handlers + reference browser |
| Residential recurrence | PASS (local) | weekly/monthly/local-date/original-identity/generation bounds |
| Periodic eligibility/monthly claims | PASS (local) | epochs/ordinals/claims/rollback and frozen capture handlers |
| Upcoming projections | PASS (local) | no-write comparison tests + preview browser |
| Multi-worker collaboration | PASS (local) | actual contribution/CAS/retry/revocation handlers + browser |
| Task exceptions | PASS (local) | real report/evidence/completion guards + browser |
| Non-completion lifecycle | PASS (local) | joined handoff/paused reopen/resume/submission/rework journey |
| Formal quality inspections | PASS (local) | actual handlers + quality browser; independent approval/rework |
| Existing commercial execution | PASS (local, qualified) | capture/add-on/invoice regressions; original-date dedup explicitly deferred |
| Shared job isolation | PASS (local) | accepted/pending/onward/source-recipient handler regressions |
| Client projections | PASS (local) | clientPortal/taskExceptions privacy and incomplete-status tests; production browser pending |
| Role/subscription authorization | PASS (local) | actual session/capability/subscription regressions |
| Historical compatibility | PASS (local) | snapshots/legacy forms/readiness/rework/contribution retention |
| Execution/financial separation | PASS (local) | joined no-obligation assertion and pricing/outgoing/inspection regressions |
| Mobile/EN/ES accessibility | NOT VERIFIED in full | Representative component flows pass; complete integrated navigation/client/maintenance and comprehensive accessibility audit not established |
| Showcase/onboarding alignment | PASS (local) | six EN/ES guides and truthful Showcase limitation notice |
| Backend/frontend deployed compatibility | NOT VERIFIED | Local build/types do not prove production backend/index/alias |
| Production smoke; founder acceptance | NOT VERIFIED | Checklist provided; no authorized production writes or founder release decision |

**Engineering recommendation: READY WITH DOCUMENTED LIMITATIONS.** The package is ready for founder review and a supervised, explicitly authorized release process. This is not production certification or founder acceptance. Production release must not be represented as accepted while the production gates remain unverified. Commercial reschedule/dedup is explicitly deferred by this work package; dashboard/report scale and partial legacy localization remain visible P2 limitations.

## Validation addendum

- Focused registered-handler cross-feature suite: **462 passed / 11 files**, no skips, 15.76 seconds. Includes the final integrated journey with actual task uncheck/recompletion during rework.
- Help/route/Showcase regression: **54 passed / 3 files**, no skips, 10.22 seconds. Updated section-count/date assertions preserve all original permission and chapter-link checks. A prior full attempt exposed outdated manager-section expectations; it was superseded after these corrections and is not a passing full-suite claim.
- Seven synthetic component browser harnesses: **28 cases**, EN/ES × 375/1280 each; **256 screenshots** total (property 24, upcoming 56, add-ons 32, collaboration 44, exceptions 36, quality 40, references 24). All final harnesses report no failures/blocked external requests. Final collaboration evidence uses `browser-collaboration-publication`; an intermediate recapture was invalidated by Vite hot reload after a test edit and rerun. JSON results and four representative screenshots are versioned in [evidence/sev2-11](evidence/sev2-11/). Full captures/logs remain local. Spanish mobile exception/archived-quality and English desktop saved-requirement screenshots were visually inspected; legacy English controls remain explicitly documented.
- Complete corrected-source local suite: **3,688 passed, one skipped / 322 passing files, one skipped file**, exit 0, **471.17 seconds**. Command: npm test -- --maxWorkers=2 --pool=threads --reporter=verbose. The one skipped local case is packages/frontend/src/micrositePdfPolicy.test.ts, “checks real QPDF 12.4.2 and the guest policy against synthetic business PDFs”; required Linux native policy/integration is independently enforced by CI. The earlier single-worker run containing outdated guide assertions was stopped and is not counted as a successful full suite.
- Both final frontend/backend typechecks passed, exit 0. Final non-deploying npm run build:frontend passed, exit 0, **24 public HTML documents**. git diff --check and staged checks passed. Existing Vite large-chunk advisories, missing installed TypeScript source-map warning, expected negative-path/error-boundary logs and TimeoutNegativeWarning did not fail checks.
- Implementation/test source validated at f156b5c7bc4296f0226e848f5a740200f9f66e69; the final follow-up changes only this release record and its validation summary. Draft PR: [#380](https://github.com/BetterU-World/Scrubadub-App/pull/380). Both Vercel checks on that source passed; required Linux native PDF CI passed and the general check continued. Exact final-head CI/Vercel status is recorded in the PR/delivery report after monitoring; no production result is inferred. The PR remains draft; no merge/deployment/production writes.
- Local logs: artifacts/sev2-11/{full-tests-publication,cross-feature,help-regressions-final,typecheck-publication,build-publication}.log. Versioned machine-readable summary: [validation-summary.json](evidence/sev2-11/validation-summary.json).

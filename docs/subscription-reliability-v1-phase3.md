# SCRUB Subscription Reliability V1 — Phase 3

Status: implementation for a **stacked draft**, based on Phase 2 `e783b966abf27f41230537b6fc40fd6634ac3e19`. No merge, deployment, production mutation or enforcement activation is authorized by this report. Phase 1 #347 and Phase 2 #348 remain separate drafts.

## Policy and authoritative enforcement

Phase 1 canonical eligibility is the only subscription authority. Full access and verified grace permit otherwise-authorized operations. Grace expires at exactly verified first failure + 72 hours; retries do not reset it. Active, trial/promotion and complimentary rules are unchanged. Strict unresolved/conflicting states cannot initiate work. Subscription-related business records are retained indefinitely.

| Operation | Strict restriction | Evidence and boundary |
| --- | --- | --- |
| Historical reads/downloads | Allowed | Existing session, role, tenant and document visibility controls |
| Authentication/security | Allowed | Existing security controls; revoke/disable/remove access remains possible |
| Owner billing recovery | Allowed | Phase 2 verified owner boundary, before operation/onboarding routing |
| Existing financial settlement | Allowed narrowly | Existing invoice/immutable obligation, or verified owned admitted/previously approved job source |
| Existing job completion | Allowed narrowly | Positive server admission before trustworthy canonical restriction boundary; same job and assignment snapshot |
| New operational work | Blocked | Authoritative mutation/shared insertion helper |
| Operational configuration | Blocked | Authoritative edit, upload finalization or activation transaction |
| Public operational intake | Blocked neutrally | Tenant resolved from server-owned token/slug/relationship, not caller company ID |

`lib/subscriptionOperations.ts` contains the explicit operation contract. Its generic guard does not accept a caller-supplied exception boolean. Completion and financial-source exceptions have separate evidence-specific helpers. The new policy returns immediately when `SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1` is not exactly `true`. Existing legacy `requireActiveSubscription` behavior remains intact in shadow mode. No independent Phase 3 enforcement flag is introduced.

All protected writes compose with existing verified-session, tenant, assignment, manager capability, partner consent, upload intent and financial authorization. A subscription exception never grants another role capability. Policy reads use existing direct IDs/indexes; no new routine full-database scan was added. Existing calendar cron enumeration and other existing batch behavior are not redesigned.

The [registered entry-point inventory](subscription-reliability-v1-phase3-entrypoints.md) classifies **488 existing registered action/write entry points**, including alternate/internal/background paths and platform functions reviewed for exclusion. This is a code inventory, not a claim that 488 independent strict-mode integration tests exist. The new diagnostic queries are listed separately. Existing authorized read APIs remain unchanged except the public effective-publication/intake projections and neutral authenticated action availability described below.

## Existing-work evidence and atomicity

New optional `jobs.subscriptionExecutionAdmission` records server `startedAt`, assignment revision, scheduled date, job type, property, assigned manager/team, original eligible executor IDs and origin execution sequence. Only actual authorized start/resume transactions create it while eligible (including shadow mode). No mutation accepts these fields from the client. Creation time is compared at server clock millisecond precision because Convex creation timestamps may include fractional milliseconds.

On strict restriction, continuation requires a trustworthy canonical `restrictionAt`, a proof predating it, job creation no later than admission, unchanged date/type/property/manager/team/assignment revision, and an in-progress/submitted/rework/approved lifecycle state. Executor writes additionally require original admitted membership and the existing current assignment/session authorization. Final submission rejects added performed-worker IDs. New start at the exact deadline is denied; eligible pause/resume, checklist, evidence commit, submission, review, inspection and same-job quality rework remain possible. Rework retains the original proof and does not authorize another job, assignment, reschedule or unrelated execution. Existing lifecycle transitions still prevent restarting finalized work arbitrarily.

Guards run in the same mutation as job/form/inspection writes. The common final submission helper and upload target authorization recheck, so a delayed request or URL issued before expiry cannot create an exception. Signed upload intent ownership, target binding, MIME/size and reuse controls remain intact. Safety reports, denial/cancellation and administrative stale-timer safety closure remain available under existing authorization; a safety report cannot create an unrestricted maintenance follow-up.

The owner-only `subscriptionOperationChecks.reviewExistingWork` query reports eligibility reason, proof presence and whether the boundary is known. The UI exposes a neutral verification notice. It cannot grant admission, backdate work or alter eligibility. Unproven legacy work is contained pending explicit verification policy; see release decisions below.

## Financial obligations

Existing issued invoice payment, merchant/Connect authorization, exact payment reconciliation, historical financial viewing, outside settlement, audited principal correction and settlement reversal remain available. Ledger semantics and recipient verification are unchanged. Existing financial records are not forgiven, canceled or rewritten because of SCRUB subscription status.

New worker terms/compensation and new invoice sources must use an owned eligible execution or an approved job whose server approval and creation predate the trustworthy restriction boundary. Existing finalized-execution/worker-confirmation and customer pricing/consent requirements still apply. This allows legitimate newly recorded settlement of prior work; it does not authorize an arbitrary new invoice. An unknown legacy boundary cannot establish a new source obligation through a fabricated timestamp. Existing immutable obligations still settle even when the canonical restriction boundary is unknown.

Partner compensation proposal/positive acceptance is a new bilateral commitment and checks both companies. Approval/materialization of an already governing accepted obligation retains the original accepted-terms and approved-copy fulfillment checks. The general outgoing draft API continues rejecting partner sources in favor of that consent workflow. Pricing acceptance for an existing job must pass the financial-source proof; a quote with no eligible job is new work and blocked. Existing invoice notes/due-date correction and financial dispute/reversal controls retain their original authorization.

## Calendar and recurring automation

Calendar subscription suspension is separate from `enabled`, URL/credentials, provider errors and saved owner preference. Admission, queued claim, cron iteration, processing of fetched results and final reservation-to-job insertion recheck canonical eligibility. Restricted pending work is canceled/refunded using the existing lease containment helper; fetched results cannot update/create operational snapshots after a failed recheck. Connections, mappings and historical reservations remain retained. Owner classification reaches the same final-insertion policy.

On observed recovery, clear only subscription suspension and set `subscriptionGenerationNotBefore` to the next UTC date. Final insertion also limits checkout to a rolling 90-day lookahead and preserves initial cutoff, past-checkout containment, classification evidence and existing reservation/job linkage. This deliberately excludes missed same-day/historical turnover catch-up. Previously disabled connections stay disabled. Existing linked jobs are neither recreated nor deleted. Reservations outside the current window can be reevaluated later without replacing their historical linkage. Assignment mail rechecks eligibility immediately before provider dispatch; partner shared assignment mail rechecks both participants. External dispatch already in flight cannot be retroactively recalled.

Commercial generation rechecks inside the insertion transaction, retains the existing maximum 90-day requested range and schedule/date deduplication, and in strict mode clamps the start to today. Schedules, preferences and generated jobs remain retained. Recovery permits explicit eligible current/future generation, not historical backfill. Planned but unstarted jobs remain unstartable until entitlement returns. No new cron is registered.

## Public microsites, clients and partners

Effective publication is saved `isPublished` plus current eligibility, never an irreversible subscription-driven toggle. Public site data, reviewed feedback, add-ons, request-token discovery, applications and public media/PDF delivery enforce effective availability independently. Saved slug, theme, content, assets and publication preference remain untouched. Recovery restores only previously published content; intentionally unpublished content stays unpublished.

Server HTML and sitemap reads supply a fresh nonce and preserve `no-store` headers. Public UI queries refresh every 30 seconds and on visibility. Site projections carry only a generic `refreshAt` cache lease, capped by the server-derived eligibility deadline; the current UI hides an expired positive projection until it receives a fresh result. Browser time/nonce cannot grant server permission. Public delivery HTTP endpoints retain no-store behavior; service-worker navigation remains network-first. Previously downloaded bytes cannot be recalled. New intake always rechecks transactionally and is not authorized by a cached public projection. Public/client responses expose neutral temporary unavailability, not billing status or another company's payment details.

Public token requests, authenticated client requests, owner-assisted intake and schedule confirmations check at their final write/shared job-creation helper. Existing idempotent authenticated request replay returns the existing request rather than collecting another submission. Client proposal/agreement acceptance cannot create new work during restriction. Existing client authentication, history, authorized documents and invoice collection remain functional.

New shared jobs and positive acceptance validate both tenants when they create a two-company commitment. Already accepted copies use the executing copy's responsible company for work continuation; an original payer's restriction does not automatically freeze the active recipient's unrelated work. Independent tenant copies, rejection/disconnect cleanup, historical access and accepted financial obligations remain intact. Neutral errors and fresh notification admission avoid disclosing another tenant's billing facts.

## Role-specific experience

Strict restricted owners, managers and workers retain existing role-authorized history routes; the shell no longer redirects every route to subscription recovery. Owner-only billing recovery remains prominently linked and retains Phase 2's early route boundary. Manager capabilities, worker assignment visibility and client principal isolation remain unchanged. A shared responsive EN/ES notice explains available history, settlement, security and verified completion. Direct new/quick/edit-job, property-edit/create and availability routes show neutral unavailability. Other existing screens preserve history while backend writes enforce their operation policy.

Job detail/start/timer controls use neutral server-derived start/continuation decisions. Cleaner historical job details remain visible when execution is unavailable; current-job/form queries refresh with the authenticated eligibility deadline. Eligible completion and financial routes remain reachable. Client new-service forms show temporary unavailability and cannot submit for an unavailable provider. Managers/workers receive no owner billing controls or detailed employer billing state. Responsive existing layouts and minimum touch targets are reused; no deployed-device certification is claimed.

## Additive schema and migration

- Optional `jobs.subscriptionExecutionAdmission`: bounded original job/executor snapshot, written prospectively by actual server execution paths.
- Optional `calendarConnections.subscriptionSuspendedAt`: separate operational pause marker.
- Optional `calendarConnections.subscriptionGenerationNotBefore`: future generation floor after observed recovery.
- No new table or index; generated API declaration adds the diagnostic module.
- No production migration, job backfill, credential modification or data deletion was executed.

Deploy additive backend/schema before compatible frontend only in a separately approved release. Existing jobs without proof are not silently migrated from editable status, owner claims or client timestamps. Shadow-mode starts can accumulate prospective proof without changing current access. A separate authorized verification/migration decision is required before enabling strict enforcement for legacy in-flight work.

## Decisions and release dependencies

1. Founder approval is required for how ambiguous legacy in-flight work or missing restriction boundaries can be independently verified. This draft offers diagnosis and containment, not an owner override or backdating API. Existing immutable financial obligations remain payable.
2. Walkthrough completion has no equivalent admitted execution proof and is blocked during strict restriction (already completed retries remain harmless). A broader walkthrough continuation exception requires explicit policy/evidence design; ordinary job continuation does not imply it.
3. Confirm the conservative UTC next-day calendar recovery floor and 90-day lookahead against actual operator expectations before activation. Missed historical/same-day turnovers require explicit ordinary owner action after valid recovery, not silent batch generation.
4. Phase 1 isolated Stripe lifecycle/webhook/Test Clock verification, production legacy-account classification and Phase 2 deployed recovery/Checkout verification remain prerequisites. These synthetic tests are not real provider certification.
5. Verify deployed queue races, Convex cache invalidation, protected/public media, actual Stripe collection/Connect authorization, mobile EN/ES role journeys and reactivation in a separately authorized isolated environment. No actual provider settings, payments or mail were exercised here.
6. Coordinated backend/frontend release, reviewed migration/verification decisions and explicit founder activation approval remain required. Passing CI is not activation permission.

Both `SCRUB_ENABLE_SUBSCRIPTION_RECONCILIATION_V1` and `SCRUB_ENABLE_SUBSCRIPTION_RELIABILITY_V1` remain default off. No environment file or remote setting changed. Phase 3 adds the exact Phase 2 base to CI triggers and excludes its branch from automatic Vercel deployment. No root build script was run.

Rollback: disable the existing strict gate through a separately approved coordinated release, retain all proof/pause/configuration/business records, and revert compatible frontend/backend enforcement together if needed. Do not delete evidence, reset trials, disconnect calendars, overwrite publication preference or run historical job generation as a rollback. Keep Phase 1/2 identity, Checkout and financial safeguards in place.

Recommended Phase 4: owner-focused grace/deadline/restriction/recovery messages with canonical deadlines, neutral worker/client/partner copy, suspended-automation and missed-turnover guidance, ambiguous-work review instructions, localization, consent/preferences, deduplication and fresh eligibility checks. Avoid claiming restoration before authoritative entitlement returns or treating provider acceptance as inbox delivery.

## Validation

- New Phase 3 integration suite: 17 passing tests, using actual Convex mutation/query boundaries and central policy in synthetic in-memory fixtures.
- Additional strict existing-invoice collection and outgoing-ledger settlement/correction/reversal tests pass.
- Actual App restricted-role/history/direct-route tests cover owner, manager, cleaner, maintenance and EN/ES.
- Final focused Phase 1/2/3 and affected operations: 52 files passed, one existing skipped file; 827 tests passed, one existing skip.
- Both Convex and frontend TypeScript checks passed.
- Safe `build:frontend` passed using only a process-local synthetic Convex URL; existing large-bundle warning remains.
- Final full local regression: 273 files passed, one existing skipped file; **2,882 tests passed, one existing skip**.
- Diff whitespace validation passed. Full GitHub CI results are recorded in the draft PR delivery after completion. No deployed/provider certification is implied.

## Exact changed-file inventory

- `.github/workflows/ci.yml`
- `convex/_generated/api.d.ts`
- `convex/actions/emailNotifications.ts`
- `convex/attachmentUploads.ts`
- `convex/authInternal.ts`
- `convex/lib/__tests__/invoicePaymentAttempts.test.ts`
- `convex/lib/__tests__/outgoingLedger.test.ts`
- `convex/lib/__tests__/subscriptionOperations.test.ts`
- `convex/lib/applicationAvailability.ts`
- `convex/lib/attachmentUploads.ts`
- `convex/lib/clientRelationships.ts`
- `convex/lib/clientRequestScheduling.ts`
- `convex/lib/jobAssignments.ts`
- `convex/lib/jobExecutionAuth.ts`
- `convex/lib/jobSubmission.ts`
- `convex/lib/outgoingLedger.ts`
- `convex/lib/performedWorkers.ts`
- `convex/lib/platformEntitlements.ts`
- `convex/lib/subscriptionGating.ts`
- `convex/lib/subscriptionOperationModel.ts`
- `convex/lib/subscriptionOperations.ts`
- `convex/micrositeMedia.ts`
- `convex/micrositeResources.ts`
- `convex/mutations/availability.ts`
- `convex/mutations/calendarConnections.ts`
- `convex/mutations/calendarSync.ts`
- `convex/mutations/cleanerLeads.ts`
- `convex/mutations/clientRelationships.ts`
- `convex/mutations/clientRequestScheduleProposals.ts`
- `convex/mutations/clientRequests.ts`
- `convex/mutations/clientResourceAssignments.ts`
- `convex/mutations/commercialAccounts.ts`
- `convex/mutations/commercialSchedules.ts`
- `convex/mutations/companies.ts`
- `convex/mutations/companyAddOns.ts`
- `convex/mutations/companyOnboardingDocuments.ts`
- `convex/mutations/companyResources.ts`
- `convex/mutations/companySites.ts`
- `convex/mutations/documentTemplates.ts`
- `convex/mutations/employees.ts`
- `convex/mutations/forms.ts`
- `convex/mutations/inspections.ts`
- `convex/mutations/inventoryTemplates.ts`
- `convex/mutations/invoices.ts`
- `convex/mutations/jobs.ts`
- `convex/mutations/partners.ts`
- `convex/mutations/properties.ts`
- `convex/mutations/proposals.ts`
- `convex/mutations/redFlags.ts`
- `convex/mutations/resourceUploadIntents.ts`
- `convex/mutations/serviceAgreements.ts`
- `convex/mutations/servicePriceOffers.ts`
- `convex/mutations/smartEstimates.ts`
- `convex/mutations/smartPricingProfiles.ts`
- `convex/mutations/teams.ts`
- `convex/mutations/walkthroughs.ts`
- `convex/mutations/workers.ts`
- `convex/operationalEmailDelivery.ts`
- `convex/partnerCompensation.ts`
- `convex/proposalDeliveryInternal.ts`
- `convex/queries/clientPortal.ts`
- `convex/queries/clientRequests.ts`
- `convex/queries/companyAddOns.ts`
- `convex/queries/companySites.ts`
- `convex/queries/jobs.ts`
- `convex/schema.ts`
- `convex/serviceAgreementDeliveryInternal.ts`
- `convex/subscriptionOperationChecks.ts`
- `convex/workerCompensation.ts`
- `docs/subscription-reliability-v1-phase3-entrypoints.md`
- `docs/subscription-release-readiness.md`
- `docs/subscription-reliability-v1-phase3.md`
- `packages/frontend/api/mini-site.ts`
- `packages/frontend/api/sitemap.ts`
- `packages/frontend/src/App.tsx`
- `packages/frontend/src/StaffAuthApp.test.ts`
- `packages/frontend/src/components/JobTimingPanel.tsx`
- `packages/frontend/src/components/layout/AppLayout.tsx`
- `packages/frontend/src/components/shared/RestrictedWorkspace.tsx`
- `packages/frontend/src/hooks/usePublicRefresh.ts`
- `packages/frontend/src/i18n/en/common.json`
- `packages/frontend/src/i18n/es/common.json`
- `packages/frontend/src/pages/cleaner/CleanerJobDetailPage.tsx`
- `packages/frontend/src/pages/cleaner/CleaningFormPage.tsx`
- `packages/frontend/src/pages/client/ClientRequestNewPage.tsx`
- `packages/frontend/src/pages/maintenance/MaintenanceFormPage.tsx`
- `packages/frontend/src/pages/maintenance/MaintenanceJobDetailPage.tsx`
- `packages/frontend/src/pages/owner/JobDetailPage.tsx`
- `packages/frontend/src/pages/public/CleanerStubPage.tsx`
- `packages/frontend/src/pages/public/PublicRequestPage.tsx`
- `packages/frontend/src/pages/public/PublicSitePage.tsx`
- `packages/frontend/vercel.json`

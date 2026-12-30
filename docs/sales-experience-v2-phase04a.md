# Phase 04A — accepted proposal activation foundation

Status: implementation candidate; draft review only. No deployment or merge is authorized.
Baseline: `d9131b207b2b5ec3244fc9327be9c5a104736a43`.
Branch: `codex/sales-phase04a`. Exact candidate/PR/CI evidence is recorded in the local
`artifacts/phase04a/REPORT.md` checkpoint after commit.

## Implemented journeys

- Accepted one-time residential, vacation-rental, move-in/out and post-construction proposals:
  plan → review inherited terms → choose compatible property or explicitly create one →
  choose compatible cleaning type/date/time/duration → confirm → canonical unassigned job.
  No request is synthesized. A genuine compatible request is retained and marked converted;
  a conflicting current price offer requires review instead of being overwritten.
- Accepted commercial proposals with existing fixed monthly pricing only:
  explicitly create a canonical account and/or draft commercial agreement. No signed
  agreement is universally required; the two actions are independent and safely link
  their verified results. No schedule is silently created.
- Existing verified activation results reopen the job, account or existing agreement card.
  Unverified preexisting jobs/accounts/agreements stop duplicate creation and require review.
- Public accepted scope is deliberately snapshotted on jobs/accounts/agreements and shown
  separately from internal notes. Later commercial job generation carries that public scope.
  Existing one-time invoicing accepts the request-free job's verified price/consent and
  freezes its accepted service address. Activation itself never creates an invoice.

## Customer/location improvement

Before: association followed contact/address inputs at the bottom of a collapsed section.
After: the existing association control comes first; collapsed summaries show selected
customer/service address and missing-for-issuance badges. Draft preparation remains
customer-optional. Existing AssociationDialog selection, explicit creation, permissions
and conflict acknowledgment are reused.

Delivery blockers for customer/location/email are actionable beside the primary action.
They close the real dialog, release its focus trap, expand the section, scroll and focus
the correct control. Inputs survive. Save/review revision synchronization, channel-specific
readiness, explicit issuance confirmation and rapid-click protection remain intact.
EN/ES labels and wrapping/touch-friendly controls are included. Email entry does not
create or associate a customer.

## Supported pricing and billing intention

The immutable `responseIssueId` content, verified consent and current active relationship
are authoritative. New paths never reconstruct agreed prices, public scope or extras from
the editable proposal, current catalog, private walkthrough data or operational notes.

One-time activation requires one-time-only pricing and nonrecurring frequency, positive
supported totals, at most 20 priced extras and the existing job-pricing ceiling. The screen
states this is one-time service pricing and does not invent unrecorded invoice timing.

Commercial activation preserves existing fixed-monthly account billing, independently of
weekly/monthly service frequency. The account stores the accepted base monthly amount;
existing invoice add-on composition adds accepted monthly extras once using stable
issue/position IDs. Agreement totals include the extras. Missing historical invoice
timing/partial-period policies are expressly not inferred.

Mixed periods, per-service recurring quotes, initial-service arrangements and unsupported
classifications remain unavailable. No recurring issuance gate is enabled. Account/agreement
edits cannot silently replace the new accepted-derived customer/location/scope/pricing terms;
a consent-backed amendment remains a later workflow.

## Canonical reuse and exact additive data/API changes

- Existing `createCanonicalJobForActor`, property model, job checklist capture,
  account field/ownership validation, approved agreement templates and structured renderer.
- Existing job accepted-price/consent fields, invoice creation, commercial add-on and schedule
  selection helpers, subscription checks, session authentication and audit logging.
- New table `proposalActivations`: companyId, proposalId, issueId, intent
  (`one_time|commercial|agreement`), actorId, createdAt, result references
  (jobId/accountId/agreementId/propertyId as applicable).
- New index `by_companyId_issueId_intent`; new jobs index `by_sourceProposalId`.
- Optional `acceptedServiceSnapshot` on jobs, commercialAccounts and serviceAgreements:
  proposalIssueId, customerName, propertyAddress, publicScope,
  pricingBasis (`one_time|fixed_monthly`). No existing rows are backfilled.
- Public `proposalActivation.plan` query returns validated inherited terms, compatible
  property choices, allowed intents, disabled reasons, digest and existing results.
  It also serves recoverable status; missing historical evidence returns review-required.
- Public `proposalActivation.commit` mutation requires real auth, intent, expectedDigest,
  confirmation and action-specific operational inputs. Both functions have args/returns
  validators. Generated API types include the new modules; no deploy/codegen push was run.
- Existing request-origin price helper retains request validation but now supports a verified
  request-free accepted issue. Invoice eligibility additionally checks new jobs against
  their semantic activation claim, issue, property identity and public scope.
- Only new issue-bound commercial accounts use the immutable add-on projection in account
  query choices, schedule selection and invoice composition. Legacy rows retain established
  semantics; no historical source IDs or invoices are rewritten.
- `DialogShell.onCloseFocus` adds an optional controlled focus handoff; existing callers keep
  their original opener restoration.
- Vercel Git deployment is disabled specifically for this candidate branch to prevent
  automatic preview deployment. No environment or production routing/header changes.

## Permissions, semantic idempotency and recovery

Sales access is required to inspect the source proposal. It is insufficient for activation:
one-time work additionally requires schedule AND job creation permission; property creation
requires customer management; account activation additionally requires business-configuration
permission; agreement creation additionally requires documents permission. Owners retain their
existing capabilities. Assignment, invoices and payments are not performed or granted here.

Commit rechecks real session, tenant, accepted issue/consent, customer/property/classification,
capabilities, subscription eligibility, competing operational records and review digest.
Indexed semantic lookup and record creation occur within one Convex transaction. Cross-actor
concurrent creation conflicts/retries against the same company/issue/intent and returns one result.
No caller-selected retry key creates a second service. Existing results remain recoverable
after a lost response, with current authorization rechecked. Invalid scheduling rolls back even
an explicitly requested property insertion. No deferred activation work, reset or cleanup is used.

The actor-keyed workspace receipt table remains unchanged: its save/import retry semantics
cannot enforce this company-scoped identity. A small separate claim/result table is used instead.

## Validation and evidence boundary

Focused foundations: proposalActivation, proposalWorkspace, proposalDeliveryV2,
recurringScheduleAddOnPropagation, residentialInvoiceWorkflow, commercialInvoiceWorkflow,
ProposalActivationPanel, ProposalCustomerDiscoverability, ProposalDeliveryNavigation,
ProposalDeliveryPanel and ProposalEditorV2 tests. Required typechecks and frontend-only build
are run; repository CI runs separately on the candidate. See the checkpoint for final counts.

Coverage includes real issuance/token acceptance in an in-memory backend; no creation on
acceptance/review; exact request-free job/draft-invoice price and service address; live catalog/
proposal changes; request reuse; monthly account/agreement/schedule projection; cross-tenant
and capability denial; inactive/incompatible relationships; missing/withdrawn source evidence;
concurrent actors; lost response; stale review; explicit confirmation; transaction rollback;
revoked session/subscription; unsupported recurring terms; existing-result reopening; EN/ES
labels; and real Radix dialog focus navigation without incidental issuance.

A local browser harness uses actual editor, delivery, activation and dialog components with
mutation-blocking synthetic adapters. Browser-reported iframe viewports: 390×844 and 1280×844
in EN/ES. Narrow client/scroll widths both 375; desktop both 1265 (scrollbar accounted for).
No horizontal overflow was observed. Narrow issue/activation actions and customer trigger
measure at least 44px high; the narrow issue action sits at y716–760 within height844.
Customer blocker closes review, expands the section and focuses the selection control.
The agreement card/document content and backend are substituted in that layout harness;
it is not authenticated application, physical-phone, actual print or provider certification.

## Remaining request/manual-entry limitations

Legacy request-origin workflows remain supported unchanged. New request-free activation does
not require using their request-coupled public create endpoints. Unverified legacy operational
records are not silently adopted or repriced; users must review them in existing workflows.

Manual-origin account/agreement creation is explicitly deferred. Agreements currently require
`proposalId` in schema and downstream queries, delivery/portal authoring and source navigation;
manual commercial creation also needs an explicit manually agreed billing contract rather than
the accepted-proposal-backed legacy account API. Safely relaxing those assumptions requires
a dedicated manual-origin consent/authoring and compatibility pass. No fake request/proposal,
optional-schema relaxation or financial inference is used to disguise this gap.

Inline property creation is intentionally bounded to customers with ≤100 existing property
records and no matching active property. For larger/ambiguous inventories use existing property
management and review; no broad scan or destructive dedup is added. Worker assignment remains
the existing separately authorized job/schedule workflow.

## Independent release and rollback

Phase 04A is independently reviewable for the supported journeys; it does not depend on enabling
the recurring financial contract. Release still needs separate founder approval and authorized
authenticated runtime checks. No QA/production deployment, environment edit, production mutation,
provider send, payment, restore or merge occurred.

A later release requires additive backend schema/functions before the matching frontend.
Rollback should disable the new entry point while retaining compatible schema and request-free
pricing/provenance readers for already-created jobs. Do not redeploy an old schema that rejects
new rows/fields, or an old billing helper that requires fabricated requests. Existing commitments
and financial settlement must remain accessible.

## Carry-forward to 04B/04C

Founder financial direction is approved but deliberately unimplemented here: first successfully
approved billable service consumes initial surcharge once; concurrent/late approvals cannot move
or duplicate the claim; reschedule/skip/cancel/cadence changes never reset it. Independent monthly
obligations may survive zero-service active months, pause suspends future obligations by default,
company-timezone calendar months, completion-date attribution, arrears V1, explicit partial-period
treatment, initially separate service/monthly invoices, stable void/rebill obligation identity,
existing paid-correction restrictions, supported taxes/rounding, explicit cancellation terms and
prospective consent-backed amendments.

04B must author/review/issue/accept versioned billing intention separately from service frequency;
propagate per-service/initial/monthly terms and durable occurrence/charge/period identities across
agreements, generation, pricing and invoices. 04C must validate correction, recovery, history,
privacy and payment compatibility together before enabling previously unsupported issuance.
No entitlement ledger, period-only invoice origin, proration, consolidation, refunds, replacement
recurrence engine or dashboard redesign is included in this candidate.

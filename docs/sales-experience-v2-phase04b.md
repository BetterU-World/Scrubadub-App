# Phase 04B — recurring financial continuity

Draft review checkpoint only. Baseline remote `main` was verified as
`a53607ac8eb3c9d6d49ed965b95e804e7c0e039d`. Branch: `codex/sales-phase04b`.
Exact candidate, draft PR and final CI evidence are in the local
`artifacts/phase04b/REPORT.md` checkpoint. No merge or deployment is authorized.

## Supported preparation and mechanics

Per approved service, with optional first-approved-service extras, independently
agreed monthly extras, or both. Weekly, every-two-weeks and monthly service
frequencies are supported by the reused scheduling engines. Frequency never sets
invoice timing or converts a service price into a monthly price.

The reference contract preserves four source lines: $150/service base,
$15/service extra, $50 initial surcharge, $25/month independent obligation.
The first successfully approved billable service earns $215; subsequent services
earn $165. Four services plus the monthly charge earn $735 in the initial month
and $685 in a later month. Monthly claims do not inspect job count.

Existing fixed-monthly commercial workflows retain their existing behavior.
Fixed-monthly residential pricing remains restricted: it needs an approved
service-independent invoice origin, allocation/eligibility rules, customer/payment
projection certification and explicit agreed monthly policies. Multiplying visit
counts or using a zero-valued/artificial job cannot establish that contract.
No arbitrary invoice schedules, weekly aggregation, consolidation or proration
are introduced. No cancellation fees are inferred.

## Authoring and customer documents

The independent workspace reuses the proposal editor, existing line price controls,
service-frequency selector, saved estimate quote/selections and immutable document
renderer. Explicitly choosing a retained per-service quote copies its frozen prices
and extras into private preparation; it does not read the current catalog.

An optional `billingIntention` captures base/service price, each extra's period,
company billing timezone, service invoice timing and relevant monthly policies.
Draft answers may remain incomplete. Existing once/monthly line storage retains
its historical meaning; the new period classification is explicit and validated.
Per-service preparation labels those existing controls as service/monthly groups
instead of describing every per-service extra as a once-only customer charge.

New recurring terms use one invoice per completed, approved billable service.
Independent monthly obligations use local calendar months in arrears, represented
as half-open local-date ranges. An active zero-service month can be charged.
Owners explicitly choose full amount or omission for partial first and final months;
there is no automatic proration. Pauses suspend future monthly obligations.
An in-month pause/resume or ambiguous same-day history requires review.

EN/ES summaries show frequency, first/subsequent service amounts, each source line,
independent monthly amount, timing, timezone, pause and partial-period policies.
Private preview and eventual issued/print content use the same summary from
`financialContract`. Incomplete preparation suppresses misleading legacy totals
and shows an incomplete-terms message. No private walkthrough/media/access data
enters that projection. Historical issues without these fields stay unchanged;
missing historical billing intentions remain unknown.

## Canonical ownership and exact additive schema

The immutable accepted proposal issue owns the customer promise and acceptance
evidence. Financial contract schema version 1 pins USD, pricing basis, service
frequency, timezone, period definition, timing/policies and stable source line
identities, names, integer-cent amounts and periods. Readers validate supported
versions, totals, bounds and identity. The current proposal/catalog cannot reprice
accepted terms. Future versions require a different verified accepted issue and a
prospective effective date. Overlaps, initial-line changes and period changes need
review; existing jobs retain their captured version.

New tables and indexes:

| Table | Purpose | Indexes |
| --- | --- | --- |
| `recurringServiceContexts` | Company/customer/property/schedule identity, original accepted issue, optional commercial account/agreement, billing timezone, lifecycle dates/transitions, initial claimant and review hold | `by_companyId_acceptedIssueId` |
| `recurringContractVersions` | Immutable issue-linked accepted contract/scope/acceptance evidence and prospective effective date | `by_contextId_effectiveDate` |
| `recurringObligations` | Stable line/occurrence or monthly-period claim, accepted version/source, frozen cents, actual completion date, allocation/review state | `by_companyId_contextId_key`, `by_companyId_jobId` |
| `recurringInvoiceAllocations` | Durable invoice/obligation allocation history, active/released state and timestamps | `by_invoiceId`, `by_obligationId` |
| `commercialOccurrences` | Original schedule/date identity independent of later job moves | `by_scheduleId_originalDate` |

Optional fields on existing tables:

- `proposals.billingIntention`.
- `proposalIssues.content.financialContract` and optional incomplete-private-preparation
  projection marker. Incomplete drafts cannot be issued.
- `residentialSchedules.recurringServiceContextId` and
  `commercialSchedules.recurringServiceContextId`.
- `jobs.recurringFinancialSource` (context, version, issue, full contract, public
  scope and stable occurrence key); `jobs.commercialOccurrenceId`.
- `invoices.recurringSource` (context, obligation/line identities, issue/version
  provenance, timezone, public scope, accepted address and applicable period/date).
  `invoiceType` additionally permits the strictly gated `recurring` origin.
- Existing `proposalActivations.intent` additionally permits `recurring`;
  its result can reference the recurring context and residential/commercial schedule.
  Existing `by_companyId_issueId_intent` provides the semantic activation receipt.
- Existing accepted-service snapshots additionally understand `per_service` so
  generated jobs can display frozen public scope separately from private instructions.

No historical migration/backfill or production data write is required/performed.
No payment-attempt origin or provider schema is widened.

## APIs, activation and occurrence propagation

No new registered public or internal Convex endpoint admits the recurring lifecycle.
Existing workspace save/get/preview support optional private billing preparation.
Existing publication readiness/delivery and activation commits retain server gates.
Generated API declarations include the new helper modules; ordinary helper exports
do not become callable Convex endpoints.

`planRecurringActivation`/`commitRecurringActivation` are server-only implementation
primitives exercised through isolated `convex-test` transactions. They review a
genuine existing canonical schedule, accepted customer/property/scope/frequency,
contract and billing intent, start date/time/duration/timezone and applicable
commercial account/agreement. They associate that schedule and create a financial
context/version plus the existing company/issue/intent activation receipt atomically.
Use existing operational schedule creation before association; no request, agreement
or account is manufactured to satisfy a helper. Ambiguous historical adoption,
incompatible fixed-monthly account billing or inconsistent receipts fail closed.
Residential association retains the current recurrence engine's residential-property
restriction; other property classes require review rather than an unsupported schedule.

Activation requires a real session, tenant, subscription, sales access AND schedule
and job-creation capabilities; commercial association also needs business configuration.
Current permissions are rechecked on replay. It sends no communications and creates
no jobs, invoices or payments automatically. Integrated production activation UI and
admission remain a release-gate dependency.

Residential generation reuses original `residentialOccurrences` identities.
Context-bound commercial generation creates an indexed durable original occurrence
before the job; replay after rescheduling cannot create another original occurrence.
Both existing engines capture the applicable accepted contract/scope on generated
jobs. Legacy schedules retain their existing generation behavior. Neither generation
nor skipped/canceled unperformed services consume first-service entitlement.

Successful form approval and owner completion call the charge-claim primitive in
their transaction. One context read/write serializes initial entitlement under
Convex OCC. Earliest successful billable approval wins; approving an earlier-dated
service later cannot move the surcharge. Service-period attribution uses actual
completion in the agreed timezone. Cross-version moved jobs require review.

Schedule lifecycle hooks preserve the context and initial claimant. Material
frequency/property/timezone/term changes place financial activity on explicit
review hold, while preserving operational edits and history. A future consent-backed
version never silently rewrites already generated/priced jobs. Reconciliation of
such holds is intentionally part of 04C.
An independently paused/ended or incompatible commercial account also blocks
financial claims until its lifecycle facts are reconciled with the service context;
the monthly primitive never assumes that an unsynchronized account pause is active service.

## Invoice allocation, corrections and release boundary

Isolated server primitives compose canonical draft invoices using existing invoice
totals and numbering helpers. Service invoices claim all approved service/initial
lines together. Independent monthly invoices contain no jobs, commercial account
or fake visit. Mixed service/monthly or cross-job/period consolidation is rejected.
Frozen invoice source lines retain the exact obligation, accepted issue and version.
Claim/allocation replay returns the same active invoice; conflicting allocations
require review.

Unpaid void/rebill releases allocations, preserving obligation IDs and the initial
claim, and records released history. Paid/settled invoices or payment attempts require
reconciliation; no automatic refund, credit, write-off or transfer occurs. Initial
service corrections put claims/context into explicit review-required state.

`recurringAdmission` has no environment override. Publication rejects saved recurring
quotes/intention; activation rejects unsupported financial contracts and direct
`recurring` intent calls. Existing job invoice eligibility and commercial composition
reject context-bound recurring jobs. Existing invoice models, public mutations,
customer/secure-link projections and payment eligibility reject the new recurring
origin through central invoice admission. These are explicit restrictions, not a
relaxation of job/commercial invoice invariants. New-origin customer/payment projection
approval is a 04C dependency. Stripe parameters, routing, fees, attempts, webhooks
and settlement behavior are unchanged.

## Validation and 04C dependencies

Focused tests cover the exact reference contract/month totals, incomplete private
preparation, shared EN/ES documents, immutable sources, request-free semantic
activation, both real recurrence engines, moved/canceled occurrences, concurrent/late
initial approvals, pause/resume, zero-service months, local month boundaries,
partial-period treatment, prospective accepted versions, duplicate allocation,
unpaid void/rebill, paid restrictions, tenant/capability denial and direct server gates.
Affected existing proposal, discovery, issuance, recurrence, one-time residential and
commercial invoice regressions are reused. See the checkpoint for final test counts,
typechecks, build and CI results.

Local browser layout evidence uses real editor/billing components and built CSS with
synthetic, mutation-free adapters. EN/ES iframe viewports 390×844 and 1280×844 had
no internal horizontal overflow; the six measured billing selects were 44px high.
This does not certify authenticated runtime, physical devices, printing or providers.
Automation logged unlocalized MutationObserver errors during iframe navigation;
no clean-console claim or application-source attribution is made.

04C must complete integrated activation admission/UI, reconciliation/recovery controls,
historical adoption decisions, new-origin customer/invoice/payment certification and
consolidated authenticated/runtime release QA. Fixed-monthly residential allocation
policy remains out of scope. Midmonth pause/amendment ambiguity stays in review;
there is no invented proration or cancellation policy.

Rollback must keep additive tables/fields, accepted-version/provenance readers and
financial claims/allocation history. Disable admission/entry first; do not redeploy
an older schema rejecting these fields or delete charge history. The branch-specific
Vercel Git deployment opt-out is retained for `codex/sales-phase04b`.

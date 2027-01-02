# Service Request Experience V2 — Phase 02

Baseline: `ee7dfea59d4a3a2969e1bec5a8d3e64a9d14bf88`.
Branch: `codex/service-request-v2-phase02`.

This implements the founder's guided-intake and Sales V2 authorization, using the
Phase 00 investigation report from the founder chat and the existing
[Phase 01 notes](service-request-experience-v2-phase01.md). No broad reinvestigation,
shared-development writes, deployment, merge, or real-company activation occurred.

## Company Services discoverability

The released `/owner/settings/services` route and backend authorization existed,
but `OwnerSettingsPage` and the shared role navigation omitted its entry. The
correction adds the localized card under Services & Pricing and a shared sidebar /
mobile More destination. Owners see it; managers need
`canManageBusinessConfiguration`. Neither publication nor request activation is
involved. The existing demo registry explicitly keeps this operational destination
hidden; no new demo screen is introduced.

Independent draft hotfix: [PR #399](https://github.com/BetterU-World/Scrubadub-App/pull/399),
head `c4e0106edf231dbeae6f1cb750c898fe83a4c3e4`. Its 35 focused navigation/demo tests
and CI passed. The same correction is carried as separate commits here. If #399
merges first, rebase this branch and drop equivalent cherry-picked commits before
considering the Phase 02 merge.

## Public journey and publication boundaries

Activated companies receive one four-step experience at the existing `/r/:token`:

1. Eligible canonical service cards and applicable property questions.
2. Date flexibility, optional time window, requested frequency, catalog add-ons,
   and informational interests.
3. Name/email, city/postal code, optional full street address, phone/contact method,
   and notes with sensitive-information guidance.
4. Review, direct section editing, and replay-safe submission/confirmation.

The existing server-only `SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS` allowlist is reused;
no additional rollout variable, public toggle, or query-parameter activation was
introduced. Unset/empty admits nobody. Non-activated companies keep the legacy
form, choices, add-ons, and validation. General links, stable `serviceId`, legacy
`service` hints, microsite CTAs, Connect Your Site, and external website links all
reach the same route. No embedding or replacement link is needed.

Branding still uses the existing public projection. A draft microsite is not
published, and unpublished marketing content is not exposed. A company with no
eligible service receives a custom-scope fallback, not an invented service catalog.
Company-authored names/descriptions retain their authored language; interface,
curated questions/options, errors, review and confirmation support English/Spanish.

Answers and frozen submissions remain in component memory only. No contact or
property answers are written to browser storage, telemetry, or third-party systems.
Browser language preference continues to use the existing non-PII preference.
Back/edit navigation preserves compatible answers. Service and conditional-answer
changes remove incompatible answers; the server independently rejects them.

## Curated default question configuration (version 1)

| Category | Supported qualification |
| --- | --- |
| Residential | Property type, bedrooms, bathrooms, approximate square feet, condition, scope |
| Deep clean | Property type independent of service category, size, applicable rooms, condition, scope |
| STR | Bedrooms separately from beds, bathrooms, area, turnover needs, laundry/linen requirement and conditional arrangements |
| Move in/out | Property type/size, applicable rooms, occupancy, condition, scope |
| Commercial | Facility type, approximate area, cleaning scope; frequency in preferences |
| Carpet | Approximate area and scope |
| Organizing / restocking | Scope plus relevant informational interests |
| Custom | Required scope; no forced residential questions |

A deep-clean service does not classify a property as residential. Selecting a
commercial property excludes bedroom/bathroom/bed questions from home-category
questions. Unknown numeric values are absent/null, distinct from zero. Bathroom
halves become integer `bathHalves`; square feet become `areaHundredths`. Bed count
never becomes bedroom count. All property facts are customer-reported and
approximate, not verified property measurements.

Scheduling uses the Phase 01 company-local calendar/date safeguards. Frequency
supports one time, weekly, every two weeks, every four weeks, monthly, applicable
quarterly, other, and unknown. Four-week and monthly preferences remain distinct.
Frequency never creates recurrence or changes billing cadence.

Name/email and city/postal code are required for guided input. Phone is required
only for phone-call contact. Street address and notes are optional. No SMS is
offered. Canonical add-on eligibility, pricing, versions, quantities and historical
snapshots are reused. Informational laundry/linen/restocking requirements do not
become priced lines, charges, inventory transactions, or purchases.

## Additive model, validation and history

No new table or index is added. Optional fields only:

- `clientRequests.guidedIntake`: normalized version-1 answers/contact/preferences,
  immutable bilingual question/option snapshots, category and reported quantities.
- `smartEstimates.customerFactUse`.
- `smartEstimateRevisions.customerFactUse`.
- `walkthroughs.customerFactUse`.

Provenance contains the source request and explicitly applied quantity fields.
Legacy rows render their existing fields without backfill. Stored snapshots, not
current question wording, render historical answers. The server derives labels,
requiredness, applicability, options, service identity, and add-on prices. It
accepts no client-supplied labels, eligibility, prices or arbitrary JSON.

Bounds include 20 answers, 1,000 characters per free answer, 20 KB normalized guided
input, and the existing 40 KB total submission identity. Quantities are finite,
nonnegative, step-constrained and bounded: 50 bedrooms, 50 bathrooms in halves,
200 beds, and 10 million square feet in hundredths. Contact/city/postal/address/
notes and frequency detail strings are independently bounded. Hidden conditional
answers, hidden frequency explanations, unavailable interests, invalid options,
missing required values, and incompatible date flexibility are rejected.

Public submission still creates only one `clientRequests` record and the existing
active-owner in-app notifications. It does not create clients, properties,
estimates, walkthroughs, proposals, jobs, assignments, agreements, schedules,
invoices, payments or inventory movements. No customer email is sent.

## Versioned identity and safe recovery

The exact Phase 01 version-1 identity remains unchanged when guided input is absent.
Guided requests use identity version 2, with normalized, sorted meaningful answers
and preferences. Labels and mutable catalog/configuration snapshots are excluded.
The default question configuration and guided payload themselves are version 1;
these are separate version domains. Future configurations must retain the old
normalization/parser contract for committed retries.

Company/key lookup still occurs before current configuration, date, subscription,
rate-limit and catalog checks. Identical normalized retries return only the same
request ID. Meaningful changes conflict. Recovery neither consumes counters nor
creates notifications. Concurrent identical calls commit once.

The UI freezes the original key, payload, services and add-ons in memory during an
uncertain response; it can recover after catalog removal, rollout removal or later
subscription restriction. Confirmed rollback errors permit correction. No success
appears before a committed/recovered backend response. Reload/tab closure loses
memory-only recovery. Starting another request after uncertainty requires the
existing explicit duplicate-risk warning.

## Existing Sales V2 integration

The active `RequestDetailPage` renders structured customer details alongside
existing request/add-on fields. The active `EstimatingWorkspace` uses existing
`getWork` / `saveWork`, property-fact resolution, optimistic revisions and pricing.
No second request pipeline or calculator was created.

Users compare reported quantities against estimate inputs and saved property /
walkthrough facts, select fields, and explicitly apply them to an estimate or
walkthrough draft. Other inputs, rates, notes, scope and property records stay
unchanged. Existing Save persists the reviewed work through current sales
permissions and tenant checks. Stale revisions remain conflicts.

The backend validates every claimed provenance field against the authoritative
source request. Ordinary quantity edits remove provenance for changed values;
approved estimate revisions retain it. The shared fact resolver preserves
`customer_reported` separately from `property` / `walkthrough`, including conflicting
alternatives, so copying a value into a walkthrough does not mark it verified.
Existing estimate fact controls also preserve the source when explicitly selected.

Requested add-on snapshots continue through the existing estimate suggestions and
proposal reconciliation/deduplication. Informational interests do not create lines.
Requested frequency is visible for qualification; recurrence still needs the
established explicit sales review/acceptance workflow.

## Validation and release boundaries

Local full-suite result: **4,157 passed, 1 skipped; 359 passing files, 1 skipped file**.
Both frontend/backend typechecks, the non-deploying frontend build, and
`git diff --check` are required before delivery. No separate lint script exists.
Never run the root build: it invokes `convex deploy`.

`node scripts/verifyServiceRequestV2.mjs` uses isolated in-memory modules, blocks
external requests, and validates 216 journey/presentation checks across English /
Spanish and 320/390/768/1440 pixels. It covers residential, deep, STR, commercial,
custom, stable preselection, empty fallback, back/edit preservation, recovery,
legacy links, owner details and explicit handoff. `SCRUB_QA_SCOPE=accessibility`
adds 18 targeted checks for long copy, named browser accessibility-tree radios,
keyboard focus, review layout, owner presentation and company-branded dark cards. These are simulated Chromium
checks, not native mobile or screen-reader certification. Temporary browser
profiles are cleaned; synthetic records exist only in memory.

Screenshots/results are local artifacts outside the repository under the founder
chat's visualization directory. Unit/integration coverage includes curated rules,
unknown/zero values, normalized identities, archived catalogs, stale dates and
subscriptions, authorization/isolation, explicit application/conflicts,
provenance, legacy/authenticated flows, add-on deduplication and localization.

No deployment, shared-data test, company activation, environment change, merge or
Phase 03 implementation is authorized by this change. After separate founder
approval: deploy compatible additive backend support first, then the frontend,
with the allowlist unset. Only separately approved synthetic/deployed validation
may precede pilot activation. Native iOS/Safari, Android, screen-reader checks and
actual pilot configuration review remain necessary before real activation.

Rollback removes the approved company ID from the allowlist (or unsets it). New
loads use the legacy form. Keep all request records, snapshots, provenance and
tokens. In-memory committed retries can still recover. Do not reverse accepted
sales records or run destructive migrations.

Owner question configuration, draft/publish management, configurable emails,
customer acknowledgments, SMS, public price-visibility controls, booking,
reservations, payments, automated quotes, embedding and real activation remain
outside Phase 02.

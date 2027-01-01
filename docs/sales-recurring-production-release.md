# Recurring combined release candidate and lean rollout

This checkpoint prepares production admission; it does not authorize a merge,
deployment, backup execution, environment edit, customer communication or payment.
The exact final SHA and CI are recorded in the release PR and local
`artifacts/phase04bc-release/REPORT.md` after this document is committed.

## Source and accepted evidence

Branch `codex/sales-recurring-release` descends directly from corrected 04C
`ada51322ec80b039989971940ca592b6488033fd`, which includes 04B
`0266a048d06a3c2f0f12e3f011ba7e3025ee28ba`, based on production main
`a53607ac8eb3c9d6d49ed965b95e804e7c0e039d`. Draft #395 targets main;
draft #396 targets #395's exact branch. This combined candidate does not merge
either PR and does not contain any QA admission or clock commit.

Founder accepted the consolidated authenticated evidence, including real canonical
$25 monthly and active zero-service invoices under isolated simulated business time.
No further simulated or real elapsed month is required. Prior genuine residential
and supported commercial $215/$165 service invoices, immutable terms, permissions,
replay, recovery, unpaid void/rebill and EN/ES narrow/desktop evidence are reused.
$735/$685 four-service totals and difficult concurrency/calendar cases remain
established automated evidence. No external-provider certification is claimed.

Media current integrity passed; unavailable historical field-level comparison
remains an accepted limitation. The preserved synthetic $0.01 offer stays on its
isolated financial review HOLD; admission approval does not clear it.

The provider suffix was traced through `clientPortal.clientContext` and
`providerName` to the marked QA company's stored `companies.name`. Focused read-only
production checks found no such name in its company profiles/settings/environment.
No shared profile is renamed. The former guarded fixture provisioner and persona
constants are relocated outside `convex/` into `test-support/qa`, reachable only
through the isolated test registry. Its deployable API declarations and runner
scripts are removed. Existing optional fixture markers remain for data compatibility
and discovery exclusions; they do not grant authentication or financial access.

## Intended admission change and retained restrictions

`recurringReleaseApproved()` becomes the source-controlled constant `true`.
It has no environment flag, tenant flag, client override, clock, deployment-identity
exception or new API. Existing publication, explicit activation and canonical
financial writers share this decision. Normal server checks remain unchanged.
Test-only rollback closure is exercised through isolated mocks; positive canonical
tests delegate to the real production admission function.

Supported: explicit per-service residential and compatible commercial recurrence;
initial charges on the original first approved service; independent explicitly
accepted calendar-month arrears obligations, including active zero-service months;
existing reviewed recovery and unpaid replacement operations. Existing fixed-monthly
commercial workflows retain their prior path. Fixed-monthly residential, invented
proration, ambiguous midmonth/same-day lifecycle corrections, missing historical
consent, paid/provider-attempt corrections, conflicting initial claims and bounded
review overflow remain restricted or HOLD. No automated credits/refunds are added.

Tenant/capability/subscription checks, immutable accepted versions, explicit intention,
confirmation/digests, original occurrences, initial entitlement, real local-calendar
closure, unique claims/allocations, replay, legacy-price exclusions and invoice/payment
provenance/settlement rules are unchanged. The release adds no financial algorithm.

## Additive schema and compatibility

The approved B/C schema is unchanged by this checkpoint. New tables:
`recurringServiceContexts`, `recurringContractVersions`, `recurringObligations`,
`recurringInvoiceAllocations`, `recurringFinancialReviews`, `commercialOccurrences`.
Their company/context/period/operation/occurrence indexes are documented in the
committed B/C implementation reports. Residential/commercial schedules additionally
have company/property lookup indexes.

Existing documents gain optional billing intention, issued financial contract,
context/schedule/activation links, frozen job/occurrence source, invoice recurring
source and admission version 1. Invoice/payment-attempt origin permits recurring.
There is no required-field migration, historical backfill or repricing. One-time,
legacy fixed-monthly, historical accepted issues, invoice readers and settlement
remain compatible. Preserve fixture markers/indexes already present in historical
schema even though provisioner functions are excluded.

## Lean production sequence — execute only after separate founder approval

1. Verify remote main has not moved; verify the exact reviewed combined tree, final
   successful CI and clean checkout. If integration changes the tree, revalidate it.
   Confirm production backend **`canny-spider-91`** and production Vercel project
   **`scrubadub-app-frontend`** / `prj_eFMn7HtJv6BizeXXa8ETsPvIjZIm`, team
   `team_5zobiOCzAnQJ9veonPyBlcA4`. Do not confuse either with the QA/dev project.
2. Take a **fresh storage-inclusive restorable production backup before any merge or
   rollout**. With the target independently verified, the pinned CLI supports
   `npx convex export --deployment-name canny-spider-91 --include-file-storage --path <backup.zip>`.
   Do not run the command during preparation. Record target, UTC time, SHA-256, size,
   record inventory and ZIP readability; confirm stored file bytes and storage ID
   mappings are included. Retain a protected copy and prior compatible source/frontend
   revisions. Establish restore readiness using an isolated destination or existing
   verified restore procedure; never test `import --replace` on production. A readable
   data-only ZIP is insufficient. Backup/restore readiness is a release prerequisite,
   not a completed action here.
3. Preserve the branch-specific Vercel deployment opt-out until the authorized
   rollout. Both original opt-outs and `codex/sales-recurring-release:false` remain.
   Ensure automatic main deployment cannot race ahead of the backend. If it cannot
   be sequenced safely, stop before merging. No Vercel/Convex environment changes
   are required by this feature.
4. Deploy the **backend first**, using an exact checked-out reviewed candidate and
   the project-local native dependency guard. Use an explicit verified production
   target/credential scope. Admission opens only when this reviewed backend is
   deployed; no separate runtime flag is toggled. Existing frontend traffic may
   reach supported APIs during the backend/frontend interval, with all server
   invariants active. Record deployed schema/function manifest, target, source SHA
   and times. This document is not permission to execute `convex deploy`.
5. Release the matching frontend only after backend success. Use the pinned
   **frontend-only** build; the root `npm run build` also deploys Convex and must
   not be used as an accidental second backend rollout. Verify the Vercel artifact's
   Git SHA (or documented identical reviewed tree), production environment, intended
   `canny-spider-91` backend binding, build success and absence of fixture/clock
   modules, persona constants and internal testing labels. A matching branch name
   alone is insufficient. Do not promote a QA/preview artifact under production
   credentials. Record deployment ID and domain assignment.
6. Founder minimal smoke checks: normal owner/customer login; existing ordinary job
   and invoice visibility; explicit recurring billing summary and confirmation;
   supported activation and finance controls only for permitted staff; customer
   scope/privacy and clean provider presentation in EN/ES at narrow width; existing
   issued invoice/read/payment-state compatibility; no unexpected errors. Avoid
   creating billable production obligations, sending documents or initiating charges
   merely for a smoke test. Any intended production business write needs its real
   accepted terms and separate authorization. Monthly financial behavior already
   has accepted QA evidence; no month wait or repeat campaign is needed.

## Compatible rollback

Close new admission by reverting only `recurringReleaseApproved()` to `false`
on the **compatible final source**, retaining the fixture exclusions and complete
additive schema/readers/settlement. Run the focused closure and certified-invoice
compatibility regressions, deploy that reviewed backend first, then a matching
compatible frontend. Do not revert to pre-B/C main or a schema rejecting new fields.

Closing admission blocks new recurring issuance, activation/replay and financial
commands. It does not erase accepted contracts, initial claims, original occurrences,
obligations, allocation history, reviews, invoices, provider attempts or settlement.
Existing valid version-1 admitted invoices retain compatible read/payment/settlement
paths under full provenance checks. Existing operational schedules may continue;
if necessary, separately pause affected future schedules using audited normal
workflows. Do not imply that closing admission cancels jobs, stops settlement,
refunds payments or resolves existing HOLDs. Never delete/reprice history or blindly
restore a pre-release snapshot over subsequent financial/provider facts. Retain
histories and reconcile any pending provider evidence through existing support.

# Service Request Experience V2 — Phase 01

Implementation baseline: `ab4f3b7323d211c7ad995d116a10a6de2fdc837a`.
Branch: `codex/service-request-v2-phase01`.

## Delivered boundaries

Company services have one canonical structured representation on `companySites`.
This is a storage location, not a publication dependency: `/owner/settings/services`
works without building or publishing a microsite. A missing configuration creates
an unpublished record with no marketing content. Owners and managers with
`canManageBusinessConfiguration` may manage services through existing staff sessions.
My Site remains owner-authorized.

Definitions have server-generated UUIDs, bounded descriptions/inclusions/exclusions,
curated categories/icons, request eligibility, archive state, and display order.
The existing eight-active-service limit remains; total active/archived definitions
are bounded at 64. Removed identities are archived and never reassigned. Restoring
an archived definition retains its identity.

Existing service names and index-based presentation details are written as
compatibility projections of the canonical definitions. Both editors synchronize
those projections. Revision checks protect concurrent saves, including legacy
editor changes before initial structured-service creation. Old callers cannot
rename/reorder an already canonical service list without explicit identities.
No bulk initialization or historical request migration runs.

## Public compatibility and publication

`SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS` is a temporary server-side comma-separated
allowlist of exact Convex company IDs. Unset/empty enables no company. No browser
parameter, UI control, or public mutation activates a company.

Non-activated companies retain the original public service choices and name-based
preselection. Activated companies receive only explicitly request-enabled,
unarchived definitions. An empty list offers a custom-request fallback, rather
than inventing offered services. Names, descriptions, and category/icon metadata
are the only new public service projection; unpublished marketing content is not
used as a fallback. Service text is rendered as text and escaped in server HTML.

`/r/:token`, tokens, general microsite links, and external website links remain
unchanged. `serviceId` adds stable preselection; `service` remains a legacy hint.
Only one unambiguous eligible name may resolve to a configured reference. Invalid,
archived, or foreign explicit IDs are rejected. Ambiguous/unknown hints remain
untrusted text. Both browser service CTAs and static HTML can carry stable IDs.

Public submission still creates only `clientRequests` and in-app active-owner
notifications. Classification, authenticated requests, canonical add-on snapshot
validation, sales handoffs, and downstream activation boundaries remain intact.
There is no request embedding, email, booking, payment, or automatic activation.

## Additive schema and index

- `companySites.serviceDefinitions` (optional bounded collection).
- `companySites.serviceRevision` (optional numeric optimistic revision).
- `clientRequests.requestedServiceSnapshot` (optional authoritative ID/name/category
  and relevant copy).
- `clientRequests.publicSubmissionKey` and `publicSubmissionIdentity` (optional).
- `clientRequests.by_companyId_publicSubmissionKey` (company/key lookup).

The old `requestedService` string is still populated. Old rows render without
backfill. Generated Convex files are not manually edited.

## Submission identity, recovery, and validation

The browser creates a UUID submission key and freezes the submitted payload in
memory. A synchronous guard prevents double-submit before React rerenders.

The server resolves the company from its public token, normalizes bounded original
input, and creates a version-1 deterministic JSON identity with fixed fields and
sorted add-on references. Identity does not use mutable catalog snapshots. It is
bounded at 40,000 UTF-8 bytes and stored privately on the request. The key is bounded
to 16–128 URL-safe characters. No new identity or request contents are returned.

For an existing company/key, matching identity returns the original request ID
before rate limits, current eligibility, date checks, or catalog validation. A
changed identity returns a conflict. Service changes, add-on changes, elapsed
dates, activation changes, and later subscription restrictions do not invalidate
committed-result recovery. Recovery is an indexed, read-only operation; it neither
creates records nor consumes new-submission counters.

New submissions validate current subscription/operational eligibility, services,
add-ons, text, email, real calendar dates, company-local past dates, a two-year
future bound, allowed windows, and optional HH:mm start/end ordering. Invalid
legacy timezone configuration falls back to UTC. Date/address API fields remain
optional for older callers; the current browser form retains its required fields.
Only the future guided phase changes address requirements.

A returned `PUBLIC_REQUEST_REJECTED` means the mutation rolled back and answers
remain editable. A transport failure has an uncertain outcome: the original
payload/key remain available for retry even after public configuration changes.
A different submission after uncertainty requires an explicit warning. Inputs
reset when navigating to another company token.

The key and draft do not survive a page reload or closed tab. Legacy API callers
that omit the optional key remain compatible but do not gain replay protection.

## Rate limits

New committed submissions use the existing fixed-window limiter:

- Sender: **3 per 10 minutes**, normalized email, retaining the existing global
  sender boundary.
- Tenant: **60 per 10 minutes**, company ID.

The tenant limit permits a meaningful burst of distinct visitors sharing a link,
while retaining a finite company-wide spam/notification cap. The sender cap limits
repeat submissions. Tests cover concurrent distinct visitors, the 61st tenant
submission, the fourth sender submission, and replay after saturation. Failed
transactions roll back counter writes with the rest of the transaction.

## Activation and rollback — instructions only

No company is activated and no environment variable is changed by implementation.
The branch is explicitly excluded from automatic Vercel Git deployment.

After founder-approved merge/deployment and isolated release validation:

Release the additive backend schema/functions before the frontend. Leave the
allowlist unset until both are deployed and verified.

1. Review the intended company's services and explicit request-visibility choices.
2. Set `SCRUB_SERVICE_REQUEST_V2_COMPANY_IDS` only in the intended deployment to
   the approved company ID(s). Do not enable it through a query parameter.
3. Verify existing general and service-specific links, submission, owner discovery,
   and sales handoff with approved data before wider activation.

Rollback removes the company from the allowlist (or unsets it). Legacy service
choices return. Keep additive fields and historical snapshots; do not rotate
tokens, delete requests, or reverse accepted sales records. Existing committed
retries still resolve. An unsubmitted stable-ID selection after rollback must be
reviewed through the legacy form rather than accepted as a configured reference.

## Validation and remaining manual QA

Run logs are local, ignored `.log` files. Browser evidence is stored outside the
repository in the task's visualization directory. `scripts/verifyServiceRequestV2.mjs`
is reproducible against in-memory modules, blocks external requests, and covers 20
English/Spanish, 390/1440px scenarios. It verifies legacy/configured/empty choices,
stable preselection, lost-response retry payload equality, confirmation, owner
editing, overflow, and runtime exceptions. Screenshots contain ordinary product
copy without internal testing labels.

Backend tests run through `convex-test`, not a live deployment. They cover staff
authorization, tenant isolation, revision conflicts, legacy initialization,
concurrent submissions, all-active-owner notification recipients, stale catalogs,
date changes, restrictions, payload conflicts, and rate limits.

Final local results: **4,124 tests passed, 1 skipped**, across **358 passing test
files and 1 skipped file** (`vitest run --maxWorkers=4`). Both frontend and backend
typechecks passed; `git diff --check` and the non-deploying frontend production
build passed. The final browser run passed **20 scenarios with zero runtime
exceptions**. Focused service/subscription/add-on/authenticated-request regressions
also passed. CI results are recorded in the draft PR and delivery report.

Required commands are the focused suites, full `vitest run`, frontend and backend
typechecks, `git diff --check`, and `npm run build -w packages/frontend`.
There is no configured separate lint script. Never use the root `build` script for
this validation because it invokes `convex deploy`.

Still required before real activation: authenticated browser journeys with real
owner/manager sessions in an approved environment, deployed schema/runtime checks,
native iOS/Safari and Android behavior, screen-reader testing, and the pilot
company's actual catalog/publication/subscription combination. Local browser tests
do not establish those deployment facts.

## Approved future direction — not implemented here

Phase 02: curated service-specific questions, bounded customization, optional full
address with required city/ZIP by default, memory-only form state, distinct
customer-reported facts, and explicit owner application to sales inputs. No booking,
binding pricing, or automatic operational activation.

Phase 03: configurable owner emails, optional designated sales-manager emails,
branded customer acknowledgments, preserved in-app owner notifications, delivery
failure/recovery visibility, replay-safe email events, persistence independent of
email delivery, optional public add-on price visibility, and independent request
configuration/preview/publication.

SMS, direct booking, payments, iframe embedding, unrestricted form builders, and
Phase 02/03 implementation remain outside this change.

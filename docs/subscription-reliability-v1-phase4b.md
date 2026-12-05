# SCRUB Subscription Reliability V1 — Phase 4B

Stacked draft based on Phase 4A #350, verified head `889656065329024e313432984890d21c47150ad0`. Phase 1–4A remain separate unmerged drafts. This phase adds focused in-app guidance; it does not authorize deployment, production changes or activation.

## UI state matrix

The existing authenticated company billing query composes `companySubscriptionEligibility` into a presentation-only owner projection. It does not grant access, select subscriptions, start grace, change entitlement, query Stripe or mutate records. Existing canonical `full`, `grace`, `restricted`, `unresolved`, complimentary and shadow/effective rules remain authoritative.

| Server-derived state | Owner experience | Timing / effective-policy behavior |
| --- | --- | --- |
| Verified grace | Payment-attention notice, verified date/timezone, billing recovery action | Uses canonical grace deadline; no independent 72-hour calculation |
| Approaching grace expiration | Final-24-hour notice and recovery action | Server chooses the presentation threshold from the canonical deadline and supplies the next evaluation time |
| Actual strict restriction | Explains new-work unavailability, retained authorized history, eligible work/financial obligations and preserved microsite configuration | Shown as actual restriction only when canonical strict enforcement denies operations |
| Scheduled cancellation | Explains future end, not immediate termination; existing recovery action | Uses the existing normalized cancellation/period-end date; complimentary access is explicitly distinguished |
| Verified operational access end | Current access-ended guidance with known end date | Requires canonical restriction and a known cancellation/end boundary; unknown timing is not invented |
| Unresolved/conflicting evidence | Verification/support guidance; current strict restrictions explained where enabled | Does not infer another grace period, purchase eligibility or access restoration |
| Shadow compatibility / otherwise unavailable | Current access review guidance without claiming Phase 3 suspension | Existing compatibility flags and route behavior remain unchanged |
| Verified availability after recovery | Records/configuration and restoration checklist, with review links | Existing Phase 2 verified `restored` action result, or an observed current server transition to verified full availability |
| Normal verified full access | No routine owner status banner | Does not label every active account as recently reactivated |

Owner dates use server timestamps and validated company IANA timezones, with explicit UTC fallback. A semantic `<time>` element exposes the ISO date. English and Spanish use the existing translation dictionaries. Notices use polite status regions, responsive shared styling, keyboard-focusable links and minimum 44px touch-target classes. No popup, notification center, dismiss-forever setting or automatic focus interruption is added.

## Projection and privacy boundary

`getCompanySubscription` retains verified staff-session and company ownership checks and now has an explicit return validator. Owners receive the existing billing facts plus presentation guidance. Managers/workers receive only neutral operation/workspace availability and generic refresh metadata. Raw Stripe status, customer identity, delinquency evidence, grace/cancellation dates, plan/price metadata, complimentary status and owner guidance are not returned to those roles. Client principals cannot use the staff endpoint; another tenant's owner cannot request its billing projection.

The existing single `useSubscriptionDeadline` hook continues to request fresh server evaluation using its nonce. Owners reuse the earliest canonical/presentation boundary, including the final-24-hour threshold. Nonowners receive a generic 60-second refresh lease while workspace access is available, not the employer's private billing deadline. This is a refresh request through the existing hook, not a second subscription timer or another grace calculation. Clock-only presentation for nonowners can lag by one lease or sleeping/network delay; backend operation checks still evaluate exact eligibility in every authoritative write. Database updates and normal query reactivity continue to apply.

The query does not elevate manager capabilities, worker assignments, document/financial permissions, client principals or partner ownership. A partner who owns a company can see that company's owner guidance, never another company's billing. No public/client/partner billing projection is added. Existing neutral Phase 3 notices and intake/operation availability remain the stakeholder-facing contract. The legacy staff unavailable page now uses the same neutral localized component instead of disclosing an inactive company subscription.

## Routes, recovery and restoration

Phase 2's owner-only `/billing/recovery`, `/subscribe`, `/billing/success` and `/billing/cancel` boundary remains ahead of operational/onboarding guards. It is not made dependent on the optional new presentation projection. Existing verified actions and principal/tenant checks remain authoritative.

Recovery now leaves a verified return on the recovery screen with restoration guidance and the existing explicit workspace link; it no longer immediately navigates away after the verified action. A success URL still proves nothing. Existing bounded provider verification/polling, purchase/resume/portal authorization, retries and cancellation behavior are unchanged. Current server guidance overrides stale access wording from an earlier recovery result; an old `restored` action result cannot keep displaying restoration guidance after current eligibility becomes restricted.

In the workspace, restoration guidance appears after an observed server transition from grace/restriction/end/unresolved/unavailable to verified full availability. Observation is component-local and keyed to authenticated owner/company identity. It is not persisted as a billing event, used for authorization, inferred from a query string, or stored as a notification/dismissal. A first ordinary active page load does not invent a historical reactivation. Owners returning after an unobserved transition can always verify access through the existing recovery screen. These are deliberately current-access statements, not a new durable lifecycle-history feature.

Restoration copy confirms that existing records, relationships and saved configuration remain associated with the account. It explains eligible future calendar generation and current/future recurring generation, asks the owner to review upcoming reservations/schedules/jobs and previously verification-required work, and warns that missed historical or same-day turnovers are not automatically backfilled. It does not promise permanent storage, payment settlement or automatic creation of every missed job. Phase 3 calendar suspension/restoration, future floor, lookahead, preferences and deduplication are unchanged.

History, eligible work completion and financial settlement routes remain reachable under the existing Phase 3 role/capability guards. No general dashboard or mobile navigation redesign is included.

## Existing-work review

The existing owner-only `subscriptionOperationChecks.reviewExistingWork` query is reused without changing its authorization, evidence rules or mutation surface. On restricted owner job details, the notice now distinguishes:

- `admitted_execution`: verified continuation, subject to existing assignment/review/completion rules.
- `execution_review`: available records do not establish the required earlier-work eligibility; support review is needed.
- `boundary_review`: access-change timing cannot be independently verified; support review is needed.
- `eligible`: current access permits otherwise-authorized work, without certifying missing historical evidence.

Owner copy is expressed in ordinary work/access terms rather than internal fields or implementation details. Nonowners see only neutral verification guidance and do not request owner diagnostics. No override, backdating, manual proof grant, work unlock, new operational restriction or walkthrough exception is introduced.

## Validation

- Final focused guidance, actual Convex projections, owner/neutral-role authorization, tenant/client isolation, existing-work diagnostics, EN/ES, keyboard/touch semantics, actual backend-driven deadline transitions and Phase 2–4A compatibility: **207 tests passed across nine files**.
- New server guidance suite has 14 tests. New shared UI suite has 23 tests; existing staff route tests add four cases and recovery tests add one case. The existing verified-return expectation is intentionally updated for the explicit workspace action.
- Both Convex and frontend TypeScript checks passed.
- Final full local regression: **2,940 passed, one existing skip** (275 passing files, one skipped).
- Safe frontend-only build and whitespace validation passed; the existing bundle-size and development source-map warnings remain non-failing.
- Full GitHub CI outcome is recorded after completion in the draft PR delivery.
- Tests use synthetic/in-memory fixtures and actual production projections where applicable. The deadline UI test exercises the real billing query and existing refresh hook. Mobile checks cover responsive classes, status semantics, touch-target conventions and keyboard focus in jsdom; they are not deployed-device or visual-browser certification.
- No root deployment build, provider request, real email, production fixture, event replay, environment change or strict activation occurred.

## Release dependencies and consequential limits

All previous Phase 1–4A release gates and blockers remain: isolated Stripe/provider verification, production account classification, deployed recovery/operation/public-delivery verification, ambiguous legacy-work/walkthrough decisions, calendar restoration policy approval where required, communication configuration verification and explicit coordinated activation approval. This phase does not resolve them or silently enable anything.

Before an approved release, verify actual mobile EN/ES journeys, sleeping-tab/network transitions, recipient/tenant isolation, history/settlement/completion routes and real provider recovery in an authorized isolated environment. Backend/projection must deploy before the consuming frontend. Both canonical gates and notice ownership/delivery safeguards remain default off. Automatic Vercel deployment is disabled for this draft branch; CI adds only the exact Phase 4A target branch.

No new schema, index, table, migration, outbox, lifecycle email, marketing setting, backend mutation, access policy, calendar restoration rule or Super Admin redesign is introduced. Rollback can revert the presentation layer while preserving owner-only billing authority, neutral staff projections and all earlier canonical/financial/evidence safeguards. Do not delete billing or work evidence to change a message.

## Exact changed-file inventory

- `.github/workflows/ci.yml`
- `convex/lib/__tests__/subscriptionGuidance.test.ts`
- `convex/lib/subscriptionGuidance.ts`
- `convex/queries/billing.ts`
- `docs/subscription-release-readiness.md`
- `docs/subscription-reliability-v1-phase4b.md`
- `packages/frontend/src/App.tsx`
- `packages/frontend/src/StaffAuthApp.test.ts`
- `packages/frontend/src/components/layout/AppLayout.tsx`
- `packages/frontend/src/components/shared/RestrictedWorkspace.tsx`
- `packages/frontend/src/components/shared/SubscriptionGuidance.test.ts`
- `packages/frontend/src/components/shared/SubscriptionGuidance.tsx`
- `packages/frontend/src/i18n/en/common.json`
- `packages/frontend/src/i18n/es/common.json`
- `packages/frontend/src/pages/owner/SubscriptionRecoveryPage.test.ts`
- `packages/frontend/src/pages/owner/SubscriptionRecoveryPage.tsx`
- `packages/frontend/vercel.json`

# Subscription Reliability V1 — Phase 2

## Scope and dependency

Based on Phase 1 PR #347, verified head `4f604e9652b8d45b4d84706af2886dc9aa75f3e8`; remote main was `24b2580a71f9160bc7251085af025896a389941a` at implementation start. Review this as a stacked draft targeting `codex/subscription-reliability-v1-phase1`. Neither phase is merged or deployed by this work.

Phase 2 implements owner recovery and subscription creation integrity. Companies remain canonical; recovery is an action projection over Phase 1 eligibility and freshly retrieved Stripe facts, not a second entitlement store. The 72-hour invoice-specific grace policy, complimentary exemption, canonical identity protections, reconciliation gates, lifecycle history and notice gates remain intact. No production mutation, migration, environment change, Stripe setting/resource creation, event replay, payment, email, merge or deployment is authorized or performed. Test providers are synthetic.

## Recovery matrix

| Verified facts | Owner actions | New Checkout |
| --- | --- | --- |
| Active | Existing portal management | Blocked |
| Valid trial / approved promotion | Existing management; award portal restrictions preserved | Blocked |
| Scheduled cancellation, active/trialing | Management and resume renewal; preserve trial, price and discounts | Blocked |
| Past due | Existing invoices/payment management and manual verification; show exact verified grace deadline and canonical restricted message after expiry | Blocked |
| Unpaid | Existing invoices/payment management where portal supports it, otherwise support; never cancel/write off to manufacture eligibility | Blocked |
| Initial incomplete | Continue a strongly matched open Checkout if available; management/support otherwise; no invented grace | Blocked alongside existing subscription |
| Canceled / incomplete-expired, no nonterminal subscription, no unresolved payable invoice, complete identity/history inventory | Select a compatible plan; reactivate same company/customer | Allowed, with verified-unused trial only |
| Own compatible open Checkout | Reuse URL, manually verify or explicitly close that exact session | No independent attempt |
| Unknown provider outcome / truncated history / missing current canonical subscription / multiple nonterminal subscriptions / foreign legacy open Checkout | Retry verification or support; no automatic selection, forgiveness or cancellation | Blocked |
| Paused or other unsupported state | Management/support | Blocked |
| Complimentary | Continue existing workspace; existing management if applicable | Blocked |
| No valid customer identity and no verified-new marker | Support verification | Blocked |

Payment-method updates and success URLs do not establish payment or entitlement. `restored` requires canonical Phase 1 `full` eligibility after provider verification. Recovery displays canonical restriction separately from raw provider status, without changing shadow compatibility policy.

## Accessibility and authorization

`App.tsx` routes authenticated owners directly to the narrow recovery screen for `/billing/recovery`, `/subscribe`, `/billing/success` and `/billing/cancel` before operational subscription-loading/access guards and owner onboarding. This screen does not mount operational pages or onboarding. Restricted operational navigation redirects there. Direct visits and refresh use the verified session, not historical stored user IDs. Unauthenticated recovery visits go to sign-in with an allowlisted billing continuation. An owner already using public signup cannot create another company through this boundary.

Every public billing action requires the existing verified owner session and claimed-user match. Company and customer are resolved from that owner, not supplied as purchase authority. Private attempt queries additionally validate company and originating owner. Client sessions, staff workers/managers/affiliates, and another company's owner cannot manage an attempt. A partner who owns another business has authority only over that business. Existing session rejection/invalidation remains in use. English/Spanish copy, status/error messaging, disabled repeat submissions, keyboard controls, price/capacity disclosure and responsive cards use existing design conventions.

Public acquisition is deliberately account-first: `/get-started` retains plan selection and offers signup or existing-account sign-in, without an email lookup or public Stripe POST. The legacy `createPublicCheckoutSession` API returns the same neutral signup URL for all email inputs; email existence cannot be inferred. Signup creates one company/owner before its authenticated Checkout. Existing issued public sessions retain signature/session-verified `completePublicSetup`; these are not canceled or linked to a new company by email. An email match during new customer preparation is only an ambiguity signal requiring support, never authority to adopt another customer's Stripe identity.

## Checkout reservations and provider boundary

One company pointer selects a durable `subscriptionCheckoutAttempts` row. A Convex transaction reserves it and grants a two-minute fenced lease. Separate tabs/devices cannot independently reserve live attempts. The row binds company, originating owner, frozen owner email, customer, plan, configured price and price/terms fingerprint, frozen actual disclosure, first request timestamps, provider expiry, session and resulting subscription. Customer creation is recorded before its POST and uses `scrub-subscription-customer:<attemptId>`; Checkout uses `scrub-subscription-checkout:<attemptId>`. No transaction spans Stripe calls.

Before subscription creation the action retrieves the customer, complete bounded subscription inventory, open Checkout inventory and invoice history; it blocks active, recoverable, conflicting or outstanding obligations. Before POST a transactional billing revision/pointer/complimentary check fences stale reads. A completed reservation cannot be replaced without fresh terminal-subscription proof bound to that exact attempt and company revision; a completion arriving between GET and reservation invalidates that proof. Missing completed-subscription inventory fails closed even before canonical synchronization. Compatible known sessions are retrieved and verified; fresh prior-payment/trial history that invalidates a reserved trial blocks reuse and retry, and unrelated outstanding debt blocks continuation. These sessions require explicit safe closure or support, never silent term changes. Lost-response sessions are recovered by customer plus reservation metadata. A changed plan, price or billing terms requires explicit close/verified expiry first. Frozen request parameters and keys support a timeout before or after provider commit.

An unknown outcome is retryable with the same key only within 23 hours from the first POST marker, shorter than [Stripe’s minimum API v1 key retention](https://docs.stripe.com/api/idempotent_requests). After that, no fresh key is invented: support verification is required unless a matching provider session establishes its actual terminal outcome. Unknown customer creation has the same bound. A process interrupted before Checkout begins can release an expired lease; an ambiguous customer POST cannot be discarded. Provider session expiry is explicit and frozen at initial preparation plus 24 hours. If creation did not reach Stripe and that expiry is no longer valid, fail safely and investigate rather than create an independent attempt.

Closing requires the verified originating owner, no live creation lease and exact session/customer/reservation/fingerprint/consent match. It expires only that open Checkout; it never cancels a subscription. Completed/expired races are observed. Opening the cancel page performs no expiration. A newer attempt is permitted only after the old session is verified expired or completed and authoritative subscription checks permit purchase. [Stripe specifies that expired sessions cannot be completed](https://docs.stripe.com/api/checkout/sessions/expire); this provider invariant still requires isolated integration verification. Legacy/foreign open subscription sessions block purchase instead of being silently expired.

External Dashboard/API writers and provider state changes between a final GET and POST cannot be locked by Convex. Application-created attempts are serialized; externally introduced conflicts are detected and routed to support, never silently canceled. Listings are bounded: 100 subscriptions, 100 Checkout sessions, up to 300 invoices. Truncation fails closed for purchase. Metadata is a consistency check alongside authenticated local identity and provider customer linkage, never an account-transfer instruction.

## Standard trial and historical compatibility

Optional company fields are `standardTrialUnusedVerifiedAt`, `standardTrialUsedAt`, `subscriptionPriorPaidAt`, and the current attempt pointer. Only genuinely new company creation initializes the verified-unused marker. Absence is **unknown**, not unused. No production backfill runs. Known trial-start and positive paid-invoice evidence are persisted monotonically on the company and survive canonical subscription ID, owner email and plan changes. Historical subscription events can add trial history without replacing the current canonical subscription. Trial history discovered during recovery also persists. Prior subscriptions without reliable trial evidence remain conservative: a returning customer with verified billing identity can buy a paid subscription, never receive an inferred standard trial.

A pending row freezes `trialDays` (14 or 0) without consuming an unused trial. Abandonment/expiry preserves unused eligibility. A verified-new company can retain unused eligibility when its complete provider history contains only initial `incomplete`/`incomplete_expired` attempts with no trial start and no positive paid evidence; these attempts are not prior entitled subscriptions. An in-progress incomplete subscription still blocks an independent purchase. Legacy companies without the positive verified-unused marker remain unknown. Actual started trial evidence consumes it, even after early cancellation. A previously paid company gets no new standard trial. Promotions remain Stripe-validated manual code entry; callers supply no arbitrary discount/trial flag. Approved giveaway awards and complimentary authorization remain independent, unchanged and protected by existing award/portal validation.

Before release, classify legacy histories with authorized read-only Stripe/consent/provisioning review. Never infer unused from absent local fields, email changes, missing current subscription or a void/zero invoice. A separate approved migration can persist reviewed positive evidence or verified-unused classification with provenance; it must not reset used/paid evidence. Unknown customer linkage requires support. This phase introduces no device fingerprinting or cross-company identity system.

## Verified return, reactivation and retained data

Return `session_id` is untrusted. The server retrieves the session and verifies mode, originating owner/company attempt, customer, fingerprint, price and exact frozen consent/disclosure. Completed sessions require accepted terms and a matching retrieved subscription. The signed platform webhook can persist the matched attempt completion before any browser return. Recovery can repair the existing consent table only using an actual matching platform Event ID, never a fabricated event. If the bounded Event history lacks it, accepted terms remain durably recorded on the verified attempt while normal webhook delivery repairs the historical consent table.

Authoritative provider snapshots use Phase 1's revision-fenced canonical reconciliation, including delayed webhooks and legitimate replacement identity. A concurrent completion invalidates a stale recovery snapshot. No browser-return path emits lifecycle/founder reactivation events or sends notices. Periodic Phase 1 reconciliation remains the eventual canonical recovery mechanism when explicitly enabled. Incomplete or unresolved canonical eligibility grants no access or invented grace. [Stripe can mark delayed-payment subscriptions active while payment is processing](https://docs.stripe.com/billing/subscriptions/overview#delayed-payment-confirmation). Such verified active subscriptions retain Phase 1 canonical eligibility; `restored` means access eligibility, not confirmed settlement. No paid-invoice or failure/grace evidence is invented. The recovery UI does not claim successful payment. Isolated verification must include delayed payment success and failure; a different settlement-before-access policy would require a separate founder decision rather than a competing Phase 2 entitlement rule. Repeated returns deduplicate existing consent records and do not provision a company or owner.

The frontend polls GET-based verification at most four extra times (3, 6, 9, 12 seconds), then leaves manual verification/support. It never polls subscription creation. Only server-verified full eligibility on a return navigates to the existing workspace. Standard recovery shows an explicit workspace link when available. Reactivation changes billing identity/facts on the original company only: business records, onboarding, Connect relationships, calendars, documents and microsites are not recreated, reset or deleted.

## Plan limits

Current plan capacity is active cleaners: Solo 1, Team 5, Pro unlimited. An indexed query takes at most seven active cleaners to choose allowed plans. The server rejects a reactivation below current capacity before provider creation and rechecks before preparation. The UI explains unavailable plans and displays actual configured Stripe monthly USD prices. No worker or retained record is deleted, deactivated or archived. Existing portal plan-change behavior remains; broader downgrade policy and resource enforcement are deferred. A concurrent worker-count change after verification is still subject to existing operational plan rules; this PR does not introduce broad resource locking.

## Schema, deployment and rollback

The new private attempt table has company and session indexes; company fields are optional for schema compatibility. Generated API declarations include the new modules; no Convex deployment/codegen command was run. No new cron is registered: the Phase 1 registry remains nine and its four-hour reconciliation is unchanged.

After separately approved provider verification, deploy compatible backend/schema before its frontend. Both existing Phase 1 gates remain default off; no environment values change. This draft branch is excluded from automatic frontend deployment in the existing Vercel branch map. CI adds only the exact Phase 1 PR target to its pull-request branch trigger so the stacked draft receives the full native-PDF/typecheck/test/frontend-build workflow; no deployment step is added.

Rollback should disable newly exposed purchase entry and retain/review outstanding attempt records and provider URLs before reverting creation logic. Do not roll back to the former unconditional-trial/unserialized Checkout path while pending sessions exist. Additive history/attempt records should remain; never erase them to unblock purchase. A frontend rollback can retain the safe recovery backend. Disabling strict enforcement does not authorize destructive cleanup or trial reset.

## Remaining release gates and provider verification

No actual Stripe lifecycle, payment, Checkout, portal or Test Clock transaction was executed. Synthetic integration tests cannot establish Dashboard configuration, Checkout session-expiration atomicity, idempotency behavior, async payment timing, portal invoice payment support or giveaway semantics in the configured Stripe environment. Verify these in a separately authorized isolated test environment, including lost provider response, old URL after explicit expiry, signed webhook replay, portal return, actual price/consent display and trial/promotion boundaries. If unpaid recovery is unavailable in that portal, support must resolve the existing obligation; this implementation does not authorize replacement or forgiveness.

Strict production eligibility remains blocked on isolated Stripe lifecycle verification, unresolved production-account classification, verified deployed billing recovery, Phase 3 coordinated operation-specific enforcement and explicit release approval. Phase 2 passing tests is not activation permission. Customer lifecycle communications are Phase 4. Phase 3 should cover restricted mutations/read policy, in-progress job completion exceptions, calendar/recurring-job suspension/resumption, inactive public microsite suspension while retaining configuration, client/partner paths and coordinated recovery. Indefinite subscription-related retention remains approved; no deletion/export/backup expansion is included.

## Validation

Validation results and the final CI run are recorded in the PR/report delivery. Focused tests use actual Convex actions/mutations with an in-memory synthetic Stripe provider and actual React/App route boundaries; no external test resources or mail transport are used. Full regression, both typechecks, safe frontend-only build and whitespace checks are required before review. Existing cron and authenticated-shell security expectations remain covered.

## Exact changed-file inventory

- `.github/workflows/ci.yml`: enable full CI for the exact stacked PR base.
- `convex/_generated/api.d.ts`: declare the two new endpoint modules.
- `convex/actions/billing.ts`: delegate authenticated Checkout to reservations; portal returns to accessible recovery.
- `convex/actions/publicBilling.ts`: neutral account-first public continuation; preserve existing issued-session setup.
- `convex/actions/subscriptionRecovery.ts`: provider verification, recovery projection, durable Checkout, explicit close and resume actions.
- `convex/subscriptionRecovery.ts`: private transactional reservations, ownership, revision fences, session/history persistence.
- `convex/lib/subscriptionRecoveryModel.ts`: additive schema/validators and recovery projection types.
- `convex/schema.ts`: attach optional history fields and private attempt table.
- `convex/authInternal.ts`: verified-unused trial marker only on new company creation.
- `convex/http.ts`: bind signed Checkout completions to their existing attempt.
- `convex/mutations/billing.ts`: persist historical standard-trial evidence without replacing canonical identity.
- `convex/lib/subscriptionReliabilityState.ts`: persist prior positive paid evidence across subscription replacement.
- `convex/lib/subscriptionDisclosure.ts`: actual 14-day or no-new-trial hosted terms.
- `convex/lib/__tests__/subscriptionRecovery.test.ts`: actual-action synthetic billing, concurrency, auth, history, return and webhook tests.
- `convex/lib/__tests__/securityHardeningV1Pr3.test.ts`: retain legacy provisioning/signature/retry checks and assert the new authenticated durable-key and neutral-public-entry contract.
- `convex/lib/__tests__/checkoutPromotionEntry.test.ts`: uniform public privacy contract; authenticated promotion protection now covered in recovery integration tests.
- `packages/frontend/src/App.tsx`: narrow owner billing boundary before operation/onboarding guards.
- `packages/frontend/src/StaffAuthApp.test.ts`: direct/return/restricted owner route and role/session integration coverage.
- `packages/frontend/src/components/settings/BillingSection.tsx`: existing billing link to recovery.
- `packages/frontend/src/pages/owner/SubscriptionRecoveryPage.tsx`: localized server-driven recovery UI, bounded refresh, safe submissions.
- `packages/frontend/src/pages/owner/SubscriptionRecoveryPage.test.ts`: behavioral states, pricing, auth, polling, cancellation and repeat-submission coverage.
- `packages/frontend/src/pages/owner/SubscribePage.tsx`, `BillingSuccessPage.tsx`, `BillingCancelPage.tsx`: shared verified recovery wrappers.
- `packages/frontend/src/pages/public/GetStartedPage.tsx` and `.test.ts`: plan-preserving account-first entry and privacy tests.
- `packages/frontend/src/pages/auth/LoginPage.tsx`, `SignupPage.tsx`: allowlisted plan-preserving billing continuation.
- `packages/frontend/src/i18n/en/common.json`, `es/common.json`: recovery copy.
- `packages/frontend/vercel.json`: exclude the Phase 2 draft branch from frontend deployment.
- `docs/subscription-reliability-v1-phase2.md`: this engineering report.
- `docs/subscription-reliability-v1-phase1.md`, `docs/subscription-release-readiness.md`: point to the stacked phase and retain coordinated release gates.

# SCRUB Subscription Reliability V1 — Phase 4A

Stacked draft implementation based on Phase 3 `862d9f8b5933a6011349458e5ea80324546ba4b5` / #349. Earlier phases remain unmerged drafts. No deployment, production email activation, environment or Stripe configuration changes are authorized by this report.

## Communication ownership

Stripe remains responsible for supported payment receipts, collection and provider-managed retry/payment-method communications. SCRUB owns explanations of application access, verified grace deadlines, operation restrictions, entitlement expiration, cancellation scheduling and recovery. SCRUB's confirmation describes subscription terms and access, never proof of payment settlement. These are transactional billing messages; marketing consent, unsubscribe preferences, win-back and optional campaigns are unchanged.

Existing delivery ownership remains required: both `SCRUB_ENABLE_SUBSCRIPTION_NOTICES=true` and `SCRUB_SUBSCRIPTION_EMAIL_OWNER=scrub`. Both remain disabled/unset by default. No new independent delivery/enforcement flag is introduced. The canonical reconciliation and strict reliability gates also remain default off. Restriction/access-ended notices require strict canonical enforcement and actual current restriction. In shadow mode, payment-failure copy explicitly says strict restrictions are not enabled and does not claim access was suspended.

Provider ownership must be separately verified in the actual Stripe Dashboard. Retain supported receipts/collection/retry communications; avoid enabling overlapping Stripe confirmation, trial/entitlement or access-expiration mail for the same SCRUB-owned purpose. Provider payment-failure mail and SCRUB grace/access explanations have different purposes; verify the combined customer journey rather than assume Dashboard defaults. No Dashboard setting was inspected or changed here.

## Implemented notice matrix

All times are server/provider evidence times. A scheduled notice becomes eligible at its deadline; the existing five-minute delivery tick introduces normal dispatch latency, never early permission. The existing four-hour scan refreshes upcoming billing terms and repairs live handoff. No new cron or high-frequency polling is added.

| Notice | Trigger / due time | Catch-up and suppression |
| --- | --- | --- |
| Subscription / Checkout confirmation | Existing signature-verified consent and completed Checkout linkage | Existing one-day window and subscription semantic key; accurate price/interval/trial/promotion, no payment-settlement claim |
| Trial / promotional seven-day warning | Verified entitlement end minus seven days | Existing window closes three days before end; annual baseline unchanged |
| Trial / promotional 24-hour warning | End minus 24 hours | Closes one hour before end; never delivered after expiry |
| Annual renewal reminder | Existing renewal calculation minus 30 days | Existing window closes 25 days before renewal |
| Initial payment failure | First canonical verified delinquency episode | Due immediately; closes after 12 hours; retries cannot reset the episode/key |
| Grace reminder | Verified first failure plus exactly 48 hours | Closes at exactly 72 hours; recovered/superseded episodes suppress |
| Restricted access | Verified first failure plus exactly 72 hours | One-day window; strict enforcement, matching episode/deadline and current canonical restriction required |
| Cancellation scheduled | Verified newly scheduled cancellation | One day from the live transition; clearly scheduled, not immediate termination |
| Three-day cancellation reminder | Scheduled end minus three days | Only when cancellation was observed at least three days before end; closes two days before end |
| Actual access ended | Trustworthy canonical restriction/end boundary | One day from the actual end, not from a late historical observation; strict enforcement required |
| Scheduled cancellation reversed | Verified reversal under current eligible/renewing terms | One day; suppress if re-canceled or entitlement no longer permits access |
| Payment recovery | Durable recovered invoice evidence plus authoritative eligible subscription | One day; no redirect/payment-method-update inference, no claim of settled funds |
| Returning-customer reactivation | Verified canonical replacement of an ended/ineligible subscription with eligible access | One day; stable old/new subscription identity key and current eligibility recheck |

Trial/promotion warnings distinguish automatic paid conversion from an entitlement ending without automatic renewal. A winner's reminder targets the complete approved award, not the initial standard trial boundary; the existing 14-day plus six-calendar-month mechanics remain unchanged. Discount expiration is not presented as a guaranteed first positive charge. Intentionally nonrenewing entitlements can receive expiration warnings, while canceled subscriptions receive no future trial/annual renewal warning. Conversion and nonrenewing-expiration reminders use distinct semantic variants so stale conversion content is suppressed when renewal is canceled.

Complimentary access remains authoritative: failure/restriction/end warnings cannot imply that a complimentary company loses access. Cancellation acknowledgement explains that paid renewal is canceled while complimentary access remains available; an access-expiration reminder is not scheduled for that entitlement.

## Canonical transition and durable handoff

`lib/subscriptionCommunications.ts` composes the existing Phase 1 canonical eligibility with verified before/after billing state. Live platform-signed subscription/invoice events carry an internal `communicationAt`; authenticated Phase 2 provider verification may also establish a real recovery/reactivation transition. Age/future checks prevent an old event from being presented as a new live occurrence. Equal-time conflicts, stale events, customer/subscription identity checks and paid-invoice tombstones remain controlled by the original canonical mutations.

The canonical mutation stores pending live signals in the same company transaction before scheduling the existing notice refresh action. There is at most one pending signal per lifecycle kind (a small fixed enum), not an email queue or parallel delivery system. It carries no recipient email or message body. A provider refresh uses at most three retries after its initial attempt (1m, 5m, 15m); interrupted/exhausted refreshes remain recoverable by the existing four-hour scan. Outbox insertion and consumed-signal removal commit together. Signals temporarily inconsistent with fresh provider status remain available until resolved or their final window expires; stale subscription identities do not transfer to a replacement subscription.

Historical bulk reconciliation omits `communicationAt` and cannot manufacture live signals or founder/customer transitions. A scan can repair only an already durably staged live event; it does not convert historical account classification into a new cancellation/failure/reactivation. Missed reminder windows are recorded or safely expire without delivery. No production classification or replay was executed.

Invoice-paid and subscription-active events may arrive in either order. Recovery uses the durable invoice evidence tombstone, a bounded indexed lookup and current canonical eligibility. A delayed failure cannot reopen a paid episode. Multiple invoice failures in one open episode retain its earliest verified first failure and one initial-warning purpose. Historical repair, duplicate refresh and concurrent dispatch do not create another semantic notice.

## Outbox, suppression and delivery semantics

The existing `subscriptionNoticeAccounts` / `subscriptionNotices` tables, dispatch action, platform Resend transport, claim lease and scheduler remain the delivery architecture. Semantic keys identify company/subscription/episode or cancellation event as appropriate. Cancellation reminder and end keys deduplicate the same deadline across reversal/re-scheduling; only never-attempted suppressed future rows can be reinstated by a new valid live plan. Accepted/attempted records are not blindly reset.

Dispatch retrieves fresh Stripe subscription/customer data before claim, reconciles pending plans, loads the latest subscription again, and performs a final transactional canonical/policy admission before calling the existing transport. Changed plans, deadlines, identity, eligibility, enforcement mode or recipient/content identity prevent stale dispatch. Original role/tenant and Stripe account boundaries are unchanged; no worker/client/partner/public billing endpoint is added.

A provider key remains `scrub-subscription-<noticeId>`. Final admission stores a SHA-256 fingerprint of the exact recipient and message content, not the email address. A retry that would change recipient, language, company context or text is suppressed rather than send a different request under the original key. Actual provider calls already in flight cannot be recalled; this is the same bounded external-system race as the existing outbox, not an exactly-once inbox-delivery guarantee.

Existing ten-minute claims recover through the five-minute tick. At most five send attempts occur inside the existing 23-hour retry window, safely within the provider's documented idempotency lifetime used by the existing system. Rate limits and uncertain outcomes reuse the same key and content. Expired ambiguous outcomes become `unknown` for review. Definite provider rejection is now terminal `rejected`; retryable failure remains `failed`, provider acceptance remains `accepted` with its provider ID, and queued/claimed/superseded/missed remain distinct. No Resend delivery/bounce webhook certification or confirmed-inbox state is invented. A late accepted result retains the original attempt-fencing rules.

## Recipient, localization and content

Recipient resolution continues using the canonical Stripe customer's billing email, bound to the expected customer/subscription and company metadata when provided. There is no new replacement-email input and no fallback to a worker, client, partner, company profile or arbitrary staff address. Cross-customer responses and changed retry recipients are suppressed. Stripe billing-email maintenance/verification in the configured customer/portal remains a separate provider-verification requirement; this change does not claim an application-verified address where the provider supplies no such proof.

The first supported Stripe `preferred_locales` value selects EN/ES; otherwise English is used. Existing platform SCRUB identity, plain-text branded transport and support address are reused. Messages include company context when provisioned, authoritative terms/deadlines, explicit UTC or a validated company IANA timezone (UTC fallback), and authenticated `/billing/recovery` guidance. No secret bearer recovery link or public billing details are added.

Restriction copy matches Phase 3: new work is unavailable while authorized history, eligible existing work and legitimate financial obligations remain supported; microsites are unavailable with saved configuration preserved. Recovery confirms eligibility, reassures that existing records remain associated with the account, and asks owners to review calendars, recurring schedules and missed turnovers. It does not promise permanent storage, settled funds, restoration before verification or automatic backfill of every missed job. Phase 3 calendar restoration policy is unchanged.

## Schema / migration and compatibility

Additive optional fields:

- `companies.pendingSubscriptionNoticeSignals`: bounded-by-kind live transition handoff, no recipient/message body.
- `subscriptionNotices.signal`: semantic lifecycle evidence for dispatch rechecks.
- `subscriptionNotices.deliveryFingerprint`: immutable recipient/content identity after first final admission.
- `billingSnapshot.scheduledEnd`: provider-derived scheduled cancellation end.
- Expanded notice-kind enum and terminal `rejected` status; existing rows/states remain valid.

No new table, index, cron, public endpoint, migration, historical mail backfill, founder notification semantic or operational restriction policy is introduced. New internal arguments are optional for existing callers. Prior notice/annual/winner tests remain, with the nonrenewing reminder expectation intentionally updated to distinguish ending entitlements from paid conversion. There are no in-app banners/centers, stakeholder messaging redesigns, walkthrough exceptions, verification overrides, retention features or marketing changes.

## Production verification and release blockers

Before any separately approved activation:

1. Verify Stripe payment receipts, retry/dunning, payment collection, cancellation/portal and non-overlapping communication settings in an isolated configured environment; verify actual subscription and invoice event delivery/signatures/order.
2. Verify canonical customer billing email ownership/update behavior, supported locales, actual price/discount/trial terms, approved winner entitlement and sender/domain configuration. Do not substitute unverified replacement recipients.
3. Verify Resend idempotency, real rate-limit/network interruption behavior, provider acceptance versus delivery/bounce evidence, sender identity, authenticated recovery links and EN/ES timezone rendering with synthetic recipients in an authorized test environment.
4. Preserve Phase 1 isolated Stripe lifecycle/classification requirements, Phase 2 deployed billing recovery verification, and Phase 3 legacy-work/walkthrough/calendar restoration decisions. Phase 4A does not resolve or bypass those blockers.
5. Deploy additive backend/schema and compatible frontend only after approval; verify the existing cron cadence under realistic volume. Current batches are bounded and timing-sensitive misses remain safe, but throughput/provider behavior is not certified by in-memory tests.
6. Obtain explicit coordinated release/communications approval. Keep both Phase 1 gates and both notice ownership/delivery safeguards default off until that approval. Production activation is not authorized by passing tests or this draft.

Rollback is to disable existing notice delivery/ownership through an authorized release, retain deduplication/provider/claim/handoff records and inspect unknown outcomes before re-enabling. Do not delete rows, reset keys or replay old events to force mail. Do not disable Phase 1/2/3 identity, financial or operational safeguards. Draft branch automatic Vercel deployment is excluded; CI is enabled for the exact Phase 3 base.

## Validation

All provider calls in implementation tests use synthetic fixtures; no real Stripe transaction, event replay, Resend send, production mutation or configuration change occurred.

- Notice suite: 37 passing tests, including 16 added Phase 4A behavioral cases.
- Final focused Phase 1–4A/founder/cron compatibility: 200 tests passed across seven files.
- Final full local regression: **2,898 passed, one existing skip** (273 passing files, one skipped).
- Both TypeScript checks, safe frontend-only build and whitespace validation passed. Existing large-bundle and missing development source-map warnings do not fail validation.
- Full GitHub CI outcome is recorded in the draft PR delivery after completion.
- No root build/deployment script was executed. The frontend-only build uses a process-local synthetic Convex URL, not an environment-file change.

## Exact changed-file inventory

- `.github/workflows/ci.yml`
- `convex/actions/billing.ts`
- `convex/actions/subscriptionNotices.ts`
- `convex/actions/subscriptionRecovery.ts`
- `convex/http.ts`
- `convex/lib/__tests__/subscriptionNotices.test.ts`
- `convex/lib/subscriptionCommunications.ts`
- `convex/lib/subscriptionNoticeModel.ts`
- `convex/lib/subscriptionPolicy.ts`
- `convex/lib/subscriptionSnapshot.ts`
- `convex/mutations/billing.ts`
- `convex/schema.ts`
- `convex/subscriptionNotices.ts`
- `docs/subscription-release-readiness.md`
- `docs/subscription-reliability-v1-phase4a.md`
- `packages/frontend/vercel.json`
